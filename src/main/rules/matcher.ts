import { setFlagsFromString } from 'v8'
import type { RuleMatchType } from '../db/schema'

// Rule regexes run synchronously in the main process over every activity, so they use V8's
// linear-time engine (the `l` flag): a pattern like `(.*\s)*invoice` can't backtrack for
// seconds and freeze tracking. The engine has no case-insensitive mode, so patterns are
// lowercased (outside escapes) and tested against lowercased text instead.
setFlagsFromString('--enable-experimental-regexp-engine')

export interface RuleConditions {
    appPattern: string | null
    appMatch: RuleMatchType
    titlePattern: string | null
    titleMatch: RuleMatchType
    urlPattern: string | null
    urlMatch: RuleMatchType
}

export interface MatchableActivity {
    appName: string
    windowTitle: string | null
    url: string | null
}

type FieldTest = (value: string | null) => boolean

// Long patterns and texts are still capped, to bound the work per activity
const MAX_REGEX_PATTERN_LENGTH = 200
const MAX_REGEX_INPUT_LENGTH = 500

/** Lowercases a pattern's literals, leaving escapes like `\S` or `\W` as they are. */
function lowercasePattern(pattern: string): string {
    let result = ''
    for (let i = 0; i < pattern.length; i++) {
        if (pattern[i] === '\\' && i + 1 < pattern.length) {
            result += pattern[i] + pattern[i + 1]
            i++
        } else {
            result += pattern[i].toLowerCase()
        }
    }
    return result
}

/** Compiles a rule regex for the linear-time engine; throws on invalid or unsupported patterns. */
function compileRegex(pattern: string): RegExp {
    // Throws the engine's own message for invalid syntax
    new RegExp(pattern)
    try {
        // `l` is V8's linear-time flag, enabled above; eslint doesn't know it
        // eslint-disable-next-line no-invalid-regexp
        return new RegExp(lowercasePattern(pattern), 'l')
    } catch {
        throw new Error('Lookarounds and backreferences are not supported in rule patterns')
    }
}

export const RULE_MATCH_TYPES: readonly RuleMatchType[] = ['contains', 'equals', 'regex']

/**
 * Returns an error message if the pattern can't be used with the match type,
 * or null if it is valid.
 */
export function validatePattern(pattern: string, matchType: RuleMatchType): string | null {
    if (!RULE_MATCH_TYPES.includes(matchType)) {
        return `Unknown match type: ${matchType}`
    }
    if (matchType === 'regex') {
        if (pattern.length > MAX_REGEX_PATTERN_LENGTH) {
            return `Regular expressions can be at most ${MAX_REGEX_PATTERN_LENGTH} characters`
        }
        try {
            compileRegex(pattern)
        } catch (error) {
            return error instanceof Error ? error.message : 'Invalid regular expression'
        }
    }
    return null
}

function compileField(pattern: string | null, matchType: RuleMatchType): FieldTest | null {
    if (pattern === null || pattern === '') {
        return null
    }
    switch (matchType) {
        case 'equals': {
            const expected = pattern.toLowerCase()
            return (value) => value !== null && value.toLowerCase() === expected
        }
        case 'regex': {
            if (pattern.length > MAX_REGEX_PATTERN_LENGTH) return () => false
            let regex: RegExp
            try {
                regex = compileRegex(pattern)
            } catch {
                // An invalid pattern never matches rather than matching everything
                return () => false
            }
            return (value) =>
                value !== null && regex.test(value.slice(0, MAX_REGEX_INPUT_LENGTH).toLowerCase())
        }
        case 'contains':
        default: {
            const needle = pattern.toLowerCase()
            return (value) => value !== null && value.toLowerCase().includes(needle)
        }
    }
}

/**
 * Compiles a rule's conditions into a single predicate. Every set condition
 * must match; a rule without any condition matches nothing.
 */
export function compileMatcher(
    conditions: RuleConditions
): (activity: MatchableActivity) => boolean {
    const app = compileField(conditions.appPattern, conditions.appMatch)
    const title = compileField(conditions.titlePattern, conditions.titleMatch)
    const url = compileField(conditions.urlPattern, conditions.urlMatch)

    if (!app && !title && !url) {
        return () => false
    }

    return (activity) =>
        (!app || app(activity.appName)) &&
        (!title || title(activity.windowTitle)) &&
        (!url || url(activity.url))
}
