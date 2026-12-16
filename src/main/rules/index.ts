import { ipcMain } from 'electron'
import { and, asc, eq, gte, lte, ne } from 'drizzle-orm'
import { db } from '../db/client'
import {
    activityRules,
    ruleSuggestionDismissals,
    windowActivities,
    type ActivityRule,
    type RuleMatchType,
} from '../db/schema'
import { getCurrentActivity } from '../activityTracker'
import { getIdleIntervals } from '../idlePeriods'
import { logger } from '../logger'
import { mergeIntervals, subtractIntervals, type Interval } from '../intervals'
import { compileMatcher, RULE_MATCH_TYPES } from './matcher'
import {
    computeRuleSuggestions,
    type ActivityInterval,
    type RuleSuggestion,
    type SuggestionRule,
} from './suggestions'

/**
 * Blocks can start before or end after the requested range. Activity this
 * far outside the range is loaded too, so blocks crossing the range
 * boundary aren't cut off.
 */
const RANGE_PADDING_MS = 6 * 60 * 60 * 1000
const MAX_THRESHOLD_MINUTES = 8 * 60

export interface ActivityRuleInput {
    name: string
    enabled: boolean
    priority: number
    appPattern: string | null
    appMatch: RuleMatchType
    titlePattern: string | null
    titleMatch: RuleMatchType
    urlPattern: string | null
    urlMatch: RuleMatchType
    organizationId: string
    projectId: string | null
    taskId: string | null
    description: string | null
    billable: boolean
    mergeGapMinutes: number
    minDurationMinutes: number
}

export interface RuleSuggestionsRequest {
    start: string
    end: string
    organizationId: string
    /** Existing time entries; a running entry has end null */
    timeEntries: { start: string; end: string | null }[]
}

export interface RulePreview {
    matchedSeconds: number
    suggestionCount: number
    suggestedSeconds: number
    topApps: string[]
}

type Result<T = undefined> = { success: true; data: T } | { success: false; error: string }

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Unknown error occurred'
}

function emptyToNull(value: string | null | undefined): string | null {
    const trimmed = value?.trim()
    return trimmed ? trimmed : null
}

export function sanitizeRuleInput(input: ActivityRuleInput) {
    return {
        name: input.name.trim(),
        enabled: Boolean(input.enabled),
        priority: Math.floor(Number(input.priority) || 0),
        appPattern: emptyToNull(input.appPattern),
        appMatch: input.appMatch,
        titlePattern: emptyToNull(input.titlePattern),
        titleMatch: input.titleMatch,
        urlPattern: emptyToNull(input.urlPattern),
        urlMatch: input.urlMatch,
        organizationId: input.organizationId,
        projectId: input.projectId || null,
        taskId: input.projectId ? input.taskId || null : null,
        description: emptyToNull(input.description),
        billable: Boolean(input.billable),
        mergeGapMinutes: Math.floor(input.mergeGapMinutes),
        minDurationMinutes: Math.floor(input.minDurationMinutes),
    }
}

export function validateRuleInput(input: ActivityRuleInput): string | null {
    if (!input.name || input.name.trim().length === 0) {
        return 'Rule name is required'
    }
    if (!input.organizationId) {
        return 'Organization is required'
    }
    const conditions = [
        { label: 'Application', pattern: input.appPattern, match: input.appMatch },
        { label: 'Window title', pattern: input.titlePattern, match: input.titleMatch },
        { label: 'URL', pattern: input.urlPattern, match: input.urlMatch },
    ]
    const setConditions = conditions.filter((condition) => emptyToNull(condition.pattern))
    if (setConditions.length === 0) {
        return 'Add at least one condition (application, window title or URL)'
    }
    for (const condition of setConditions) {
        if (!RULE_MATCH_TYPES.includes(condition.match)) {
            return `${condition.label}: Unknown match type: ${condition.match}`
        }
    }
    for (const [label, value, min] of [
        ['Merge gap', input.mergeGapMinutes, 0],
        ['Minimum duration', input.minDurationMinutes, 1],
    ] as const) {
        if (!Number.isFinite(value) || value < min || value > MAX_THRESHOLD_MINUTES) {
            return `${label} must be between ${min} and ${MAX_THRESHOLD_MINUTES} minutes`
        }
    }
    return null
}

function toSuggestionRule(rule: ActivityRule): SuggestionRule {
    return {
        id: rule.id,
        name: rule.name,
        priority: rule.priority,
        appPattern: rule.appPattern,
        appMatch: rule.appMatch,
        titlePattern: rule.titlePattern,
        titleMatch: rule.titleMatch,
        urlPattern: rule.urlPattern,
        urlMatch: rule.urlMatch,
        projectId: rule.projectId,
        taskId: rule.taskId,
        description: rule.description,
        billable: rule.billable,
        mergeGapMinutes: rule.mergeGapMinutes,
        minDurationMinutes: rule.minDurationMinutes,
    }
}

/**
 * Loads window activity overlapping [startMs, endMs] as intervals, including
 * the in-progress activity that is only written on focus change.
 */
async function loadActivities(startMs: number, endMs: number): Promise<ActivityInterval[]> {
    const rows = await db
        .select({
            timestamp: windowActivities.timestamp,
            end: windowActivities.end,
            appName: windowActivities.appName,
            windowTitle: windowActivities.windowTitle,
            url: windowActivities.url,
        })
        .from(windowActivities)
        .where(
            and(
                gte(windowActivities.end, new Date(startMs).toISOString()),
                lte(windowActivities.timestamp, new Date(endMs).toISOString()),
                ne(windowActivities.appName, 'Unknown')
            )
        )

    const activities: ActivityInterval[] = []
    for (const row of rows) {
        const start = Date.parse(row.timestamp)
        const end = Date.parse(row.end)
        if (Number.isNaN(start) || Number.isNaN(end) || end <= start) continue
        activities.push({
            start,
            end,
            appName: row.appName,
            windowTitle: row.windowTitle,
            url: row.url,
        })
    }

    const current = getCurrentActivity()
    if (current) {
        const start = Date.parse(current.timestamp)
        const end = start + current.durationSeconds * 1000
        if (end > startMs && start < endMs) {
            activities.push({
                start,
                end,
                appName: current.appName,
                windowTitle: current.windowTitle,
                url: current.url,
            })
        }
    }

    return activities
}

async function loadDismissals(startMs: number): Promise<Map<number, Interval[]>> {
    const rows = await db
        .select()
        .from(ruleSuggestionDismissals)
        .where(gte(ruleSuggestionDismissals.end, new Date(startMs).toISOString()))
    const byRule = new Map<number, Interval[]>()
    for (const row of rows) {
        const list = byRule.get(row.ruleId) ?? []
        list.push({ start: Date.parse(row.start), end: Date.parse(row.end) })
        byRule.set(row.ruleId, list)
    }
    return byRule
}

function parseRange(start: string, end: string): Interval {
    const range = { start: Date.parse(start), end: Date.parse(end) }
    if (Number.isNaN(range.start) || Number.isNaN(range.end) || range.end <= range.start) {
        throw new Error('Invalid date range')
    }
    return range
}

export async function getRuleSuggestions(
    request: RuleSuggestionsRequest
): Promise<RuleSuggestion[]> {
    const range = parseRange(request.start, request.end)
    const rules = await db
        .select()
        .from(activityRules)
        .where(
            and(
                eq(activityRules.enabled, true),
                eq(activityRules.organizationId, request.organizationId)
            )
        )
    if (rules.length === 0) return []

    const now = Date.now()
    const loadStart = range.start - RANGE_PADDING_MS
    const loadEnd = Math.min(range.end + RANGE_PADDING_MS, now)
    const [activities, idle, dismissals] = await Promise.all([
        loadActivities(loadStart, loadEnd),
        getIdleIntervals(loadStart, loadEnd),
        loadDismissals(loadStart),
    ])

    const occupied: Interval[] = []
    for (const entry of request.timeEntries) {
        const start = Date.parse(entry.start)
        const end = entry.end ? Date.parse(entry.end) : now
        if (!Number.isNaN(start) && !Number.isNaN(end) && end > start) {
            occupied.push({ start, end })
        }
    }

    return computeRuleSuggestions({
        rules: rules.map(toSuggestionRule),
        activities,
        idle,
        occupied,
        dismissals,
        now,
        range,
    })
}

/**
 * Shows what a (possibly unsaved) rule would match in the given range, on
 * its own, ignoring other rules, time entries and dismissals.
 */
export async function previewRule(
    input: ActivityRuleInput,
    start: string,
    end: string
): Promise<RulePreview> {
    const range = parseRange(start, end)
    const now = Date.now()
    const rule: SuggestionRule = { id: 0, ...sanitizeRuleInput(input) }
    const loadEnd = Math.min(range.end, now)
    const [activities, idle] = await Promise.all([
        loadActivities(range.start, loadEnd),
        getIdleIntervals(range.start, loadEnd),
    ])

    const suggestions = computeRuleSuggestions({
        rules: [rule],
        activities,
        idle,
        occupied: [],
        dismissals: new Map(),
        now,
        range,
    })

    // Idle time is left out, as in the suggestions, so the two totals agree
    const matches = compileMatcher(rule)
    const mergedIdle = mergeIntervals(idle)
    const byApp = new Map<string, number>()
    let matchedMs = 0
    for (const activity of activities) {
        if (!matches(activity)) continue
        const clipped = {
            start: Math.max(activity.start, range.start),
            end: Math.min(activity.end, range.end),
        }
        if (clipped.end <= clipped.start) continue
        const ms = subtractIntervals(clipped, mergedIdle).reduce(
            (sum, part) => sum + part.end - part.start,
            0
        )
        if (ms <= 0) continue
        matchedMs += ms
        byApp.set(activity.appName, (byApp.get(activity.appName) ?? 0) + ms)
    }

    return {
        matchedSeconds: Math.round(matchedMs / 1000),
        suggestionCount: suggestions.length,
        suggestedSeconds: suggestions.reduce(
            (sum, suggestion) =>
                sum + (Date.parse(suggestion.end) - Date.parse(suggestion.start)) / 1000,
            0
        ),
        topApps: [...byApp.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([app]) => app),
    }
}

async function handle<T>(label: string, fn: () => Promise<T>): Promise<Result<T>> {
    try {
        return { success: true, data: await fn() }
    } catch (error) {
        logger.error(`Failed to ${label}:`, error)
        return { success: false, error: errorMessage(error) }
    }
}

export function registerActivityRuleHandlers(): void {
    ipcMain.handle('getActivityRules', () =>
        handle('get activity rules', () =>
            db
                .select()
                .from(activityRules)
                .orderBy(asc(activityRules.priority), asc(activityRules.id))
        )
    )

    ipcMain.handle('createActivityRule', (_event, input: ActivityRuleInput) =>
        handle('create activity rule', async () => {
            const error = validateRuleInput(input)
            if (error) throw new Error(error)
            const inserted = await db
                .insert(activityRules)
                .values(sanitizeRuleInput(input))
                .returning()
            return inserted[0]
        })
    )

    ipcMain.handle('updateActivityRule', (_event, id: number, input: ActivityRuleInput) =>
        handle('update activity rule', async () => {
            const error = validateRuleInput(input)
            if (error) throw new Error(error)
            const updated = await db
                .update(activityRules)
                .set({ ...sanitizeRuleInput(input), updatedAt: new Date().toISOString() })
                .where(eq(activityRules.id, id))
                .returning()
            if (updated.length === 0) throw new Error('Rule not found')
            return updated[0]
        })
    )

    ipcMain.handle('deleteActivityRule', (_event, id: number) =>
        handle('delete activity rule', async () => {
            // Explicit delete: the FK cascade depends on a pragma we don't rely on
            await db.delete(ruleSuggestionDismissals).where(eq(ruleSuggestionDismissals.ruleId, id))
            await db.delete(activityRules).where(eq(activityRules.id, id))
            return null
        })
    )

    ipcMain.handle('previewActivityRule', (_event, input: ActivityRuleInput, start, end) =>
        handle('preview activity rule', () => previewRule(input, start, end))
    )

    ipcMain.handle('getRuleSuggestions', (_event, request: RuleSuggestionsRequest) =>
        handle('get rule suggestions', () => getRuleSuggestions(request))
    )

    ipcMain.handle(
        'dismissRuleSuggestion',
        (_event, suggestion: { ruleId: number; start: string; end: string }) =>
            handle('dismiss rule suggestion', async () => {
                parseRange(suggestion.start, suggestion.end)
                await db.insert(ruleSuggestionDismissals).values({
                    ruleId: suggestion.ruleId,
                    start: new Date(suggestion.start).toISOString(),
                    end: new Date(suggestion.end).toISOString(),
                })
                return null
            })
    )
}
