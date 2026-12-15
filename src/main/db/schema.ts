import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core'

/**
 * Validates that a string is a proper UTC ISO 8601 timestamp
 * Expected format: YYYY-MM-DDTHH:mm:ss.sssZ
 */
export function isValidUTCTimestamp(timestamp: string): boolean {
    if (typeof timestamp !== 'string' || timestamp.length === 0) {
        return false
    }

    // Must contain 'T' separator and end with 'Z' for UTC
    if (!timestamp.includes('T') || !timestamp.endsWith('Z')) {
        return false
    }

    // Parse and validate the date
    const date = new Date(timestamp)
    if (isNaN(date.getTime())) {
        return false
    }

    // Verify it round-trips correctly (prevents partial dates)
    const isoString = date.toISOString()
    return (
        isoString === timestamp || Math.abs(new Date(isoString).getTime() - date.getTime()) < 1000
    )
}

export const activityPeriods = sqliteTable(
    'activity_periods',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        start: text('start').notNull(), // ISO 8601 UTC timestamp (YYYY-MM-DDTHH:mm:ss.sssZ)
        end: text('end').notNull(), // ISO 8601 UTC timestamp (YYYY-MM-DDTHH:mm:ss.sssZ)
        isIdle: integer('is_idle', { mode: 'boolean' }).notNull(), // true for idle, false for active
        createdAt: text('created_at')
            .notNull()
            .$defaultFn(() => new Date().toISOString()),
    },
    (table) => [index('idx_activity_periods_start_end').on(table.start, table.end)]
)

export type ActivityPeriod = typeof activityPeriods.$inferSelect
export type NewActivityPeriod = typeof activityPeriods.$inferInsert

/**
 * Validates a NewActivityPeriod object before insertion
 * Ensures all timestamps are in proper UTC format
 */
export function validateNewActivityPeriod(period: NewActivityPeriod): void {
    if (!isValidUTCTimestamp(period.start)) {
        throw new Error(`Invalid start timestamp format. Expected UTC ISO 8601: ${period.start}`)
    }

    if (!isValidUTCTimestamp(period.end)) {
        throw new Error(`Invalid end timestamp format. Expected UTC ISO 8601: ${period.end}`)
    }

    // Validate that start is before end
    const startTime = new Date(period.start).getTime()
    const endTime = new Date(period.end).getTime()

    if (startTime >= endTime) {
        throw new Error(
            `Start time must be before end time. Start: ${period.start}, End: ${period.end}`
        )
    }
}

/**
 * Settings table for storing application configuration
 */
export const settings = sqliteTable('settings', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    key: text('key').notNull().unique(),
    value: text('value').notNull(),
    updatedAt: text('updated_at')
        .notNull()
        .$defaultFn(() => new Date().toISOString()),
})

export type Setting = typeof settings.$inferSelect
export type NewSetting = typeof settings.$inferInsert

/**
 * Window activities table for tracking active application windows
 */
export const windowActivities = sqliteTable(
    'window_activities',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        timestamp: text('timestamp').notNull(), // ISO 8601 UTC timestamp (start time of activity)
        end: text('end').notNull(), // ISO 8601 UTC timestamp (timestamp + duration), kept queryable for range overlap
        durationSeconds: integer('duration_seconds').notNull(), // Duration in seconds
        appName: text('app_name').notNull(), // Application name (e.g., "Google Chrome", "Visual Studio Code")
        windowTitle: text('window_title').notNull(), // Window title
        url: text('url'), // URL if available (for browsers)
        processId: integer('process_id'), // Process ID
        createdAt: text('created_at')
            .notNull()
            .$defaultFn(() => new Date().toISOString()),
    },
    (table) => [
        index('idx_window_activities_timestamp').on(table.timestamp),
        index('idx_window_activities_end').on(table.end),
    ]
)

export type WindowActivity = typeof windowActivities.$inferSelect
export type NewWindowActivity = typeof windowActivities.$inferInsert

/**
 * Validates a NewWindowActivity object before insertion
 */
export function validateNewWindowActivity(activity: NewWindowActivity): void {
    if (!isValidUTCTimestamp(activity.timestamp)) {
        throw new Error(`Invalid timestamp format. Expected UTC ISO 8601: ${activity.timestamp}`)
    }

    if (!isValidUTCTimestamp(activity.end)) {
        throw new Error(`Invalid end timestamp format. Expected UTC ISO 8601: ${activity.end}`)
    }

    if (new Date(activity.end).getTime() <= new Date(activity.timestamp).getTime()) {
        throw new Error(
            `End must be after start. Start: ${activity.timestamp}, End: ${activity.end}`
        )
    }

    if (typeof activity.durationSeconds !== 'number' || activity.durationSeconds < 0) {
        throw new Error('Duration must be a non-negative number')
    }

    if (!activity.appName || activity.appName.trim().length === 0) {
        throw new Error('Application name is required')
    }

    if (!activity.windowTitle || activity.windowTitle.trim().length === 0) {
        throw new Error('Window title is required')
    }
}

/**
 * How a rule condition compares against an activity field (case-insensitive).
 */
export type RuleMatchType = 'contains' | 'equals' | 'regex'

/**
 * Activity rules: turn recorded window activity that matches an application
 * name, window title and/or URL into time entry suggestions. Suggestions are
 * computed on demand from the activity data and never leave the device.
 */
export const activityRules = sqliteTable('activity_rules', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    // Lower value wins when several rules match the same activity
    priority: integer('priority').notNull().default(0),
    // Conditions: every non-null pattern must match
    appPattern: text('app_pattern'),
    appMatch: text('app_match').$type<RuleMatchType>().notNull().default('equals'),
    titlePattern: text('title_pattern'),
    titleMatch: text('title_match').$type<RuleMatchType>().notNull().default('contains'),
    urlPattern: text('url_pattern'),
    urlMatch: text('url_match').$type<RuleMatchType>().notNull().default('contains'),
    // Suggested time entry
    organizationId: text('organization_id').notNull(),
    projectId: text('project_id'),
    taskId: text('task_id'),
    description: text('description'),
    billable: integer('billable', { mode: 'boolean' }).notNull().default(false),
    // Thresholds
    mergeGapMinutes: integer('merge_gap_minutes').notNull().default(5),
    minDurationMinutes: integer('min_duration_minutes').notNull().default(5),
    createdAt: text('created_at')
        .notNull()
        .$defaultFn(() => new Date().toISOString()),
    updatedAt: text('updated_at')
        .notNull()
        .$defaultFn(() => new Date().toISOString()),
})

export type ActivityRule = typeof activityRules.$inferSelect
export type NewActivityRule = typeof activityRules.$inferInsert

/**
 * Suggestions the user dismissed. Any suggestion of the same rule that
 * overlaps a dismissed range stays hidden.
 */
export const ruleSuggestionDismissals = sqliteTable(
    'rule_suggestion_dismissals',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        ruleId: integer('rule_id')
            .notNull()
            .references(() => activityRules.id, { onDelete: 'cascade' }),
        start: text('start').notNull(), // ISO 8601 UTC timestamp
        end: text('end').notNull(), // ISO 8601 UTC timestamp
        createdAt: text('created_at')
            .notNull()
            .$defaultFn(() => new Date().toISOString()),
    },
    (table) => [index('idx_rule_suggestion_dismissals_rule_end').on(table.ruleId, table.end)]
)

export type RuleSuggestionDismissal = typeof ruleSuggestionDismissals.$inferSelect
