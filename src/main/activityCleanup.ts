import { ipcMain } from 'electron'
import { and, eq, lt, ne, or } from 'drizzle-orm'
import * as Sentry from '@sentry/electron/main'
import { client, db } from './db/client'
import { activityPeriods, ruleSuggestionDismissals, windowActivities } from './db/schema'
import { getAppSettings } from './settings'
import { retentionCutoff } from './activityRetention'

// The first cleanup waits so it doesn't slow down startup, then it runs once a day
const FIRST_CLEANUP_DELAY_MS = 60 * 1000
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000
// Deleting rows leaves the file its old size; after a large cleanup it's compacted
const VACUUM_AFTER_DELETED_ROWS = 10_000

export interface ActivityCleanupResult {
    deletedRows: number
}

/**
 * Deletes window activity, active/idle periods and suggestion dismissals that ended before
 * the retention cutoff. Rows reaching into the kept range stay whole.
 */
export async function cleanupOldActivity(now = new Date()): Promise<ActivityCleanupResult> {
    const { activityRetentionDays } = await getAppSettings()
    const cutoff = retentionCutoff(activityRetentionDays, now)
    if (!cutoff) return { deletedRows: 0 }

    const deletedRows = client.transaction(() => {
        const activities = db
            .delete(windowActivities)
            .where(
                or(
                    and(ne(windowActivities.end, ''), lt(windowActivities.end, cutoff)),
                    // Rows recorded before the end column existed have an empty end
                    and(eq(windowActivities.end, ''), lt(windowActivities.timestamp, cutoff))
                )
            )
            .run().changes
        const periods = db
            .delete(activityPeriods)
            .where(lt(activityPeriods.end, cutoff))
            .run().changes
        const dismissals = db
            .delete(ruleSuggestionDismissals)
            .where(lt(ruleSuggestionDismissals.end, cutoff))
            .run().changes
        return activities + periods + dismissals
    })()

    if (deletedRows >= VACUUM_AFTER_DELETED_ROWS) client.exec('VACUUM')
    if (deletedRows > 0)
        console.log(`Activity cleanup deleted ${deletedRows} rows before ${cutoff}`)
    return { deletedRows }
}

async function runCleanup(): Promise<void> {
    try {
        await cleanupOldActivity()
    } catch (error) {
        console.error('Activity cleanup failed:', error)
        Sentry.captureException(error, { tags: { context: 'activityCleanup' } })
    }
}

export function registerActivityCleanup(): void {
    setTimeout(() => {
        void runCleanup()
        setInterval(() => void runCleanup(), CLEANUP_INTERVAL_MS)
    }, FIRST_CLEANUP_DELAY_MS)

    // Runs right away when the setting changes
    ipcMain.handle('cleanupOldActivity', async () => {
        try {
            return { success: true, data: await cleanupOldActivity() }
        } catch (error) {
            Sentry.captureException(error, { tags: { context: 'activityCleanup' } })
            return {
                success: false,
                error: error instanceof Error ? error.message : 'Unknown error occurred',
            }
        }
    })
}
