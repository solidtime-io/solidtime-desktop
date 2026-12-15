import { ipcMain } from 'electron'
import { db } from './db/client'
import { windowActivities, validateNewWindowActivity, type NewWindowActivity } from './db/schema'
import { and, gte, lte, ne } from 'drizzle-orm'
import { resetActivityStartTime, getCurrentActivity } from './activityTracker'
import { getIdleIntervals } from './idlePeriods'
import { appendCurrentActivity } from './currentActivityMerge'
import { aggregateActivityStats, type RawActivityRow } from './windowActivityStats'
import { aggregateActivityHistory } from './windowActivityHistory'
import { aggregateActivityTimeline } from './windowActivityTimeline'
import { isE2ETesting } from './env'

/** Normalizes timestamps for lexicographical comparison with stored UTC values. */
function toUtcIso(dateString: string): string {
    return new Date(dateString).toISOString()
}

/**
 * Loads all activity rows overlapping the epoch-ms range (clipping happens in
 * the aggregation), excluding Unknown apps, plus the current in-progress one.
 */
async function fetchActivityRows(
    rangeStartMs: number,
    rangeEndMs: number
): Promise<RawActivityRow[]> {
    const rows: RawActivityRow[] = await db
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
                gte(windowActivities.end, new Date(rangeStartMs).toISOString()),
                lte(windowActivities.timestamp, new Date(rangeEndMs).toISOString()),
                ne(windowActivities.appName, 'Unknown')
            )
        )

    // Include the current in-progress activity.
    const current = getCurrentActivity()
    return current ? appendCurrentActivity(rows, current) : rows
}

/**
 * Deletes all window activities from the database
 */
async function deleteAllWindowActivities(): Promise<{ success: boolean; error?: string }> {
    try {
        await db.delete(windowActivities)
        console.log('All window activities deleted successfully')
        return { success: true }
    } catch (error) {
        console.error('Failed to delete window activities:', error)
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error occurred',
        }
    }
}

/**
 * Deletes window activities within a specific date range
 */
async function deleteWindowActivitiesInRange(
    startDate: string,
    endDate: string
): Promise<{ success: boolean; error?: string }> {
    try {
        // Overlap predicate: rows straddling a range boundary are deleted in
        // full — over-deleting beats leaving partial data after a privacy wipe.
        await db
            .delete(windowActivities)
            .where(
                and(
                    gte(windowActivities.end, toUtcIso(startDate)),
                    lte(windowActivities.timestamp, toUtcIso(endDate))
                )
            )
        console.log(`Window activities deleted for range ${startDate} - ${endDate}`)
        return { success: true }
    } catch (error) {
        console.error('Failed to delete window activities in range:', error)
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error occurred',
        }
    }
}

/**
 * Registers IPC handlers for window activities
 */
export function registerWindowActivitiesHandlers() {
    if (isE2ETesting()) {
        // Lets Playwright tests seed recorded activity without a real window backend
        ipcMain.handle('e2eInsertWindowActivities', async (_event, rows: NewWindowActivity[]) => {
            rows.forEach(validateNewWindowActivity)
            await db.insert(windowActivities).values(rows)
            return true
        })
    }

    // Get activity statistics with range clipping and idle time removed.
    ipcMain.handle('getWindowActivityStats', async (_event, startDate: string, endDate: string) => {
        try {
            const rangeStartMs = new Date(startDate).getTime()
            const rangeEndMs = new Date(endDate).getTime()

            const rows = await fetchActivityRows(rangeStartMs, rangeEndMs)
            const idleIntervals = await getIdleIntervals(rangeStartMs, rangeEndMs)

            return aggregateActivityStats(rows, idleIntervals, rangeStartMs, rangeEndMs)
        } catch (error) {
            console.error('Failed to get window activity stats:', error)
            return []
        }
    })

    // Get chronological per-day activity history with range clipping and idle time removed.
    ipcMain.handle(
        'getWindowActivityHistory',
        async (_event, startDate: string, endDate: string) => {
            try {
                const rangeStartMs = new Date(startDate).getTime()
                const rangeEndMs = new Date(endDate).getTime()

                const rows = await fetchActivityRows(rangeStartMs, rangeEndMs)
                const idleIntervals = await getIdleIntervals(rangeStartMs, rangeEndMs)

                return aggregateActivityHistory(rows, idleIntervals, rangeStartMs, rangeEndMs)
            } catch (error) {
                console.error('Failed to get window activity history:', error)
                return []
            }
        }
    )

    // Get chronological activity blocks for the history timeline.
    ipcMain.handle(
        'getWindowActivityTimeline',
        async (_event, startDate: string, endDate: string) => {
            try {
                const rangeStartMs = new Date(startDate).getTime()
                const rangeEndMs = new Date(endDate).getTime()

                const rows = await fetchActivityRows(rangeStartMs, rangeEndMs)
                const idleIntervals = await getIdleIntervals(rangeStartMs, rangeEndMs)

                return aggregateActivityTimeline(rows, idleIntervals, rangeStartMs, rangeEndMs)
            } catch (error) {
                console.error('Failed to get window activity timeline:', error)
                return []
            }
        }
    )

    // Delete all window activities
    ipcMain.handle('deleteAllWindowActivities', async () => {
        const result = await deleteAllWindowActivities()
        if (result.success) resetActivityStartTime()
        return result
    })

    // Delete window activities in a date range
    ipcMain.handle(
        'deleteWindowActivitiesInRange',
        async (_event, startDate: string, endDate: string) => {
            const result = await deleteWindowActivitiesInRange(startDate, endDate)
            if (result.success) resetActivityStartTime()
            return result
        }
    )
}
