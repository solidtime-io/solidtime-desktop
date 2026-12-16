import type { RuleMatchType } from '../db/schema'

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

export const RULE_MATCH_TYPES: readonly RuleMatchType[] = ['contains', 'equals']

function compileField(pattern: string | null, matchType: RuleMatchType): FieldTest | null {
    if (pattern === null || pattern === '') {
        return null
    }
    switch (matchType) {
        case 'equals': {
            const expected = pattern.toLowerCase()
            return (value) => value !== null && value.toLowerCase() === expected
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
