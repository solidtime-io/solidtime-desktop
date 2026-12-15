import { ipcMain } from 'electron'
import { clipPeriodsToRange } from './activityPeriodRange'
import { db } from './db/client'
import {
    activityPeriods,
    validateNewActivityPeriod,
    windowActivities,
    type NewActivityPeriod,
} from './db/schema'
import { and, gte, lte, ne } from 'drizzle-orm'
import * as Sentry from '@sentry/electron/main'
import { getCurrentActivityPeriod } from './idleMonitor'
import { getCurrentActivity } from './activityTracker'
import { isE2ETesting } from './env'
import {
    bucketizeActivityPeriods,
    DEFAULT_BUCKET_INTERVAL_MS,
    type ActivityPeriodResponse,
    type RawPeriod,
    type RawWindowActivity,
} from './activityPeriodBuckets'

/** Normalizes timestamps for lexicographical comparison with stored UTC values. */
function toUtcIso(dateString: string): string {
    return new Date(dateString).toISOString()
}

/**
 * Deletes all activity periods from the database
 */
async function deleteAllActivityPeriods(): Promise<{ success: boolean; error?: string }> {
    try {
        await db.delete(activityPeriods)
        return { success: true }
    } catch (error) {
        console.error('Failed to delete activity periods:', error)
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error occurred',
        }
    }
}

/**
 * Deletes activity periods within a specific date range
 */
async function deleteActivityPeriodsInRange(
    startDate: string,
    endDate: string
): Promise<{ success: boolean; error?: string }> {
    try {
        await db
            .delete(activityPeriods)
            .where(
                and(
                    gte(activityPeriods.end, toUtcIso(startDate)),
                    lte(activityPeriods.start, toUtcIso(endDate))
                )
            )
        return { success: true }
    } catch (error) {
        console.error('Failed to delete activity periods in range:', error)
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error occurred',
        }
    }
}

/**
 * Fetches all window activities in the given date range in a single query.
 * Rows without an identified app ("Unknown", e.g. the macOS lock screen)
 * are excluded, matching the statistics aggregation.
 */
async function fetchAllWindowActivitiesInRange(
    startDate: string,
    endDate: string
): Promise<RawWindowActivity[]> {
    try {
        const activities = await db
            .select({
                timestamp: windowActivities.timestamp,
                durationSeconds: windowActivities.durationSeconds,
                appName: windowActivities.appName,
                url: windowActivities.url,
                windowTitle: windowActivities.windowTitle,
            })
            .from(windowActivities)
            .where(
                and(
                    gte(windowActivities.end, toUtcIso(startDate)),
                    lte(windowActivities.timestamp, toUtcIso(endDate)),
                    ne(windowActivities.appName, 'Unknown')
                )
            )

        const rows: RawWindowActivity[] = activities.map((a) => ({
            timestamp: a.timestamp,
            durationSeconds: a.durationSeconds,
            appName: a.appName,
            url: a.url,
            windowTitle: a.windowTitle,
        }))

        // The focused window is only written on the next switch; include it so the
        // newest buckets aren't empty
        const current = getCurrentActivity()
        if (current && current.timestamp <= toUtcIso(endDate)) {
            rows.push({
                timestamp: current.timestamp,
                durationSeconds: current.durationSeconds,
                appName: current.appName,
                url: current.url,
                windowTitle: current.windowTitle,
            })
        }
        return rows
    } catch (error) {
        console.error('Failed to fetch window activities in range:', error)
        return []
    }
}

interface ActivityPeriodsResult {
    success: boolean
    data?: ActivityPeriodResponse[] | string
    error?: string
}

// Helper function to validate ISO date strings with strict UTC format
function isValidISODate(dateString: unknown): dateString is string {
    if (typeof dateString !== 'string' || dateString.length === 0) {
        return false
    }

    // Check for ISO 8601 format with 'T' separator
    if (!dateString.includes('T')) {
        return false
    }

    const date = new Date(dateString)
    if (!(date instanceof Date) || isNaN(date.getTime())) {
        return false
    }

    // Verify the string can be parsed back to the same value
    return date.toISOString() !== 'Invalid Date'
}

/**
 * Fetches activity periods from the database for a given date range
 */
async function getActivityPeriods(
    startDate: unknown,
    endDate: unknown,
    bucketIntervalMinutes?: number
): Promise<ActivityPeriodsResult> {
    try {
        // Validate input types and formats
        if (!isValidISODate(startDate)) {
            const error =
                'Invalid startDate format. Expected ISO 8601 format with timezone (e.g., 2024-01-01T00:00:00.000Z)'
            console.error(error, { startDate })
            return { success: false, error }
        }

        if (!isValidISODate(endDate)) {
            const error =
                'Invalid endDate format. Expected ISO 8601 format with timezone (e.g., 2024-01-01T23:59:59.999Z)'
            console.error(error, { endDate })
            return { success: false, error }
        }

        // Ensure start is before or equal to end
        const startDateTime = new Date(startDate).getTime()
        const endDateTime = new Date(endDate).getTime()

        if (startDateTime > endDateTime) {
            const error = 'Start date must be before or equal to end date'
            console.error(error, { startDate, endDate })
            return { success: false, error }
        }

        // Fetch raw periods from database
        // Every period overlapping the range, so work across midnight or the
        // edge of the week isn't dropped; they're clipped to the range below
        const rangeStartIso = toUtcIso(startDate)
        const rangeEndIso = toUtcIso(endDate)
        const periods = await db
            .select()
            .from(activityPeriods)
            .where(
                and(
                    gte(activityPeriods.end, rangeStartIso),
                    lte(activityPeriods.start, rangeEndIso)
                )
            )
            .orderBy(activityPeriods.start)

        // Validate and collect raw periods
        for (const period of periods) {
            if (!isValidISODate(period.start) || !isValidISODate(period.end)) {
                throw new Error(`Invalid date format in database record: ${JSON.stringify(period)}`)
            }
        }
        const rawPeriods: RawPeriod[] = clipPeriodsToRange(
            periods.map((period) => ({ ...period, isIdle: Boolean(period.isIdle) })),
            rangeStartIso,
            rangeEndIso
        )

        // Include the current ongoing activity period if it overlaps with the requested range
        const currentPeriod = getCurrentActivityPeriod()
        if (currentPeriod) {
            rawPeriods.push(
                ...clipPeriodsToRange(
                    [
                        {
                            start: toUtcIso(currentPeriod.start),
                            end: toUtcIso(currentPeriod.end),
                            isIdle: currentPeriod.isIdle,
                        },
                    ],
                    rangeStartIso,
                    rangeEndIso
                )
            )
        }

        // Fetch all window activities in the date range in a single query
        const allWindowActivities = await fetchAllWindowActivitiesInRange(startDate, endDate)

        // Transform into clock-aligned buckets matching the calendar grid interval
        const intervalMs =
            bucketIntervalMinutes && bucketIntervalMinutes > 0
                ? bucketIntervalMinutes * 60 * 1000
                : DEFAULT_BUCKET_INTERVAL_MS
        const bucketedPeriods = bucketizeActivityPeriods(
            rawPeriods,
            allWindowActivities,
            new Date(),
            intervalMs
        )

        // Serialize as JSON string to avoid Electron's slow structured clone on nested objects
        const jsonString = JSON.stringify(bucketedPeriods)

        return { success: true, data: jsonString }
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred'
        console.error('Failed to fetch activity periods:', errorMessage, error)
        Sentry.captureException(error, {
            tags: { context: 'getActivityPeriods' },
            extra: { startDate, endDate },
        })
        return { success: false, error: errorMessage }
    }
}

/**
 * Registers IPC handlers for activity periods
 */
export function registerActivityPeriodListeners(): void {
    if (isE2ETesting()) {
        // Lets Playwright tests seed active/idle periods without waiting for real input
        ipcMain.handle('e2eInsertActivityPeriods', async (_event, rows: NewActivityPeriod[]) => {
            rows.forEach(validateNewActivityPeriod)
            await db.insert(activityPeriods).values(rows)
            return true
        })
    }

    // IPC handler to fetch activity periods for a date range
    ipcMain.handle(
        'getActivityPeriods',
        async (
            _event,
            startDate: unknown,
            endDate: unknown,
            bucketIntervalMinutes?: number
        ): Promise<ActivityPeriodsResult> => {
            return getActivityPeriods(startDate, endDate, bucketIntervalMinutes)
        }
    )

    // Delete all activity periods
    ipcMain.handle('deleteAllActivityPeriods', async () => {
        return deleteAllActivityPeriods()
    })

    // Delete activity periods in a date range
    ipcMain.handle(
        'deleteActivityPeriodsInRange',
        async (_event, startDate: string, endDate: string) => {
            return deleteActivityPeriodsInRange(startDate, endDate)
        }
    )
}
