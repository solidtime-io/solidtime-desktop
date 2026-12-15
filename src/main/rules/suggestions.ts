/**
 * Pure logic that turns recorded window activity into time entry suggestions
 * for a set of activity rules. No database or Electron access, so it can be
 * unit tested and reused for rule previews.
 *
 * Pipeline per rule (highest priority first):
 * 1. Each activity is claimed by the first rule that matches it.
 * 2. Idle time is cut out of the claimed activities.
 * 3. The remaining segments are merged into blocks when the gap between them
 *    is at most the rule's merge gap, so brief switches to other windows
 *    don't split a block.
 * 4. Time already covered by existing time entries or by a higher-priority
 *    suggestion is cut out of the blocks.
 * 5. Blocks with less active time than the rule's minimum duration, and
 *    blocks overlapping a range the user dismissed, are dropped.
 */
import {
    mergeIntervals,
    overlapWithIntervals,
    subtractIntervals,
    type Interval,
} from '../intervals'
import { compileMatcher, type MatchableActivity, type RuleConditions } from './matcher'

export interface SuggestionRule extends RuleConditions {
    id: number
    name: string
    priority: number
    projectId: string | null
    taskId: string | null
    description: string | null
    billable: boolean
    mergeGapMinutes: number
    minDurationMinutes: number
}

export interface ActivityInterval extends MatchableActivity, Interval {}

export interface RuleSuggestion {
    /** Stable for a given rule and block start */
    id: string
    ruleId: number
    ruleName: string
    start: string // ISO 8601 UTC
    end: string // ISO 8601 UTC
    /** Time the matching windows were actually focused, excluding bridged gaps */
    activeSeconds: number
    /** True while the block can still grow because matching activity is recent */
    ongoing: boolean
    projectId: string | null
    taskId: string | null
    description: string
    billable: boolean
    /** Window titles with the most active time, to explain the suggestion */
    evidence: string[]
}

export interface ComputeSuggestionsInput {
    rules: SuggestionRule[]
    activities: ActivityInterval[]
    /** Idle intervals, sorted and disjoint (see mergeIntervals) */
    idle: Interval[]
    /** Time already tracked as time entries */
    occupied: Interval[]
    /** Dismissed ranges per rule id */
    dismissals: Map<number, Interval[]>
    now: number
    /** Only suggestions overlapping this range are returned */
    range: Interval
}

const MAX_EVIDENCE = 3

/** Idle time up to this long inside a gap doesn't count toward the merge gap, so a
 *  short break doesn't split a block, while a long one (like lunch) still does */
const MAX_BRIDGED_IDLE_MS = 15 * 60_000

interface Segment extends Interval {
    title: string | null
}

/**
 * Merges segments into blocks, bridging gaps of at most mergeGapMs.
 * Returns blocks with the segments they contain.
 */
export function mergeSegments<T extends Interval>(
    segments: T[],
    mergeGapMs: number,
    idle: Interval[] = []
): { start: number; end: number; segments: T[] }[] {
    const sorted = [...segments].sort((a, b) => a.start - b.start || a.end - b.end)
    const blocks: { start: number; end: number; segments: T[] }[] = []
    for (const segment of sorted) {
        const last = blocks[blocks.length - 1]
        if (last && isBridgeable(last.end, segment.start, mergeGapMs, idle)) {
            last.end = Math.max(last.end, segment.end)
            last.segments.push(segment)
        } else {
            blocks.push({ start: segment.start, end: segment.end, segments: [segment] })
        }
    }
    return blocks
}

function isBridgeable(start: number, end: number, mergeGapMs: number, idle: Interval[]): boolean {
    const gapMs = end - start
    if (gapMs <= mergeGapMs) return true
    const idleMs = overlapWithIntervals(idle, start, end)
    return idleMs <= MAX_BRIDGED_IDLE_MS && gapMs - idleMs <= mergeGapMs
}

function overlaps(a: Interval, b: Interval): boolean {
    return a.start < b.end && b.start < a.end
}

function topTitles(segments: Segment[], part: Interval): string[] {
    const byTitle = new Map<string, number>()
    for (const segment of segments) {
        if (!segment.title) continue
        const overlap = Math.min(segment.end, part.end) - Math.max(segment.start, part.start)
        if (overlap <= 0) continue
        byTitle.set(segment.title, (byTitle.get(segment.title) ?? 0) + overlap)
    }
    return [...byTitle.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, MAX_EVIDENCE)
        .map(([title]) => title)
}

/**
 * Assigns each activity to the first matching rule (rules must be sorted by
 * priority). Returns the activities per rule id.
 */
export function assignActivities(
    rules: SuggestionRule[],
    activities: ActivityInterval[]
): Map<number, ActivityInterval[]> {
    const matchers = rules.map((rule) => ({ id: rule.id, matches: compileMatcher(rule) }))
    const assigned = new Map<number, ActivityInterval[]>(rules.map((rule) => [rule.id, []]))
    for (const activity of activities) {
        const matcher = matchers.find((candidate) => candidate.matches(activity))
        if (matcher) assigned.get(matcher.id)?.push(activity)
    }
    return assigned
}

export function sortRulesByPriority<T extends { priority: number; id: number }>(rules: T[]): T[] {
    return [...rules].sort((a, b) => a.priority - b.priority || a.id - b.id)
}

// A block counts as still growing if its last activity ended this recently, even when
// the rule allows no gap: the tracked activity's end lags behind now between snapshots
const ONGOING_GRACE_MS = 2 * 60_000

export function computeRuleSuggestions(input: ComputeSuggestionsInput): RuleSuggestion[] {
    const { activities, idle, dismissals, now, range } = input
    const rules = sortRulesByPriority(input.rules)
    const assigned = assignActivities(rules, activities)

    // Time that later (lower-priority) rules may no longer claim
    let claimed = mergeIntervals(input.occupied)
    const suggestions: RuleSuggestion[] = []

    for (const rule of rules) {
        const mergeGapMs = rule.mergeGapMinutes * 60_000
        const minActiveMs = rule.minDurationMinutes * 60_000
        const ruleDismissals = dismissals.get(rule.id) ?? []

        const segments: Segment[] = []
        for (const activity of assigned.get(rule.id) ?? []) {
            for (const part of subtractIntervals(activity, idle)) {
                segments.push({ ...part, title: activity.windowTitle })
            }
        }

        const accepted: Interval[] = []
        for (const block of mergeSegments(segments, mergeGapMs, idle)) {
            const activeInBlock = mergeIntervals(block.segments)
            // Dismissed ranges are cut out rather than hiding the whole block, so a
            // block that keeps growing after a dismissal still suggests the new time
            const candidates = subtractIntervals(block, claimed).flatMap((part) =>
                subtractIntervals(part, ruleDismissals)
            )
            for (const part of candidates) {
                const activeMs = overlapWithIntervals(activeInBlock, part.start, part.end)
                if (activeMs < minActiveMs) continue

                accepted.push(part)
                if (!overlaps(part, range)) continue

                suggestions.push({
                    id: `${rule.id}:${part.start}`,
                    ruleId: rule.id,
                    ruleName: rule.name,
                    start: new Date(part.start).toISOString(),
                    end: new Date(part.end).toISOString(),
                    activeSeconds: Math.round(activeMs / 1000),
                    ongoing:
                        part.end === block.end &&
                        block.end > now - Math.max(mergeGapMs, ONGOING_GRACE_MS),
                    projectId: rule.projectId,
                    taskId: rule.taskId,
                    // No description is fine: the entry is created without one
                    description: rule.description ?? '',
                    billable: rule.billable,
                    evidence: topTitles(block.segments, part),
                })
            }
        }
        claimed = mergeIntervals([...claimed, ...accepted])
    }

    return suggestions.sort((a, b) => a.start.localeCompare(b.start))
}
