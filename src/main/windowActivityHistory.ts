/** Aggregates window activity into a chronological per-day history, excluding recorded idle time. */

import { mergeIntervals, overlapWithIntervals, type Interval } from './intervals'
import type { RawActivityRow } from './windowActivityStats'

export interface ActivityHistoryAppUsage {
    appName: string
    seconds: number
}

export interface ActivityHistoryDay {
    /** Local calendar day in YYYY-MM-DD format. */
    date: string
    seconds: number
    apps: ActivityHistoryAppUsage[]
}

/** Local calendar day key (YYYY-MM-DD) of the given epoch ms. */
function localDayKey(ms: number): string {
    const date = new Date(ms)
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${month}-${day}`
}

/** Epoch ms of the start of the local day following the local day containing ms. */
function nextLocalDayStart(ms: number): number {
    const date = new Date(ms)
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime()
}

/**
 * Aggregates clipped, non-idle time per local calendar day. Activities
 * spanning midnight are split across days; idle periods may overlap each
 * other and are merged before subtraction.
 */
export function aggregateActivityHistory(
    activities: RawActivityRow[],
    idlePeriods: Interval[],
    rangeStartMs: number,
    rangeEndMs: number
): ActivityHistoryDay[] {
    const mergedIdlePeriods = mergeIntervals(idlePeriods)
    const dayTotals = new Map<string, { seconds: number; apps: Map<string, number> }>()

    for (const activity of activities) {
        const start = Date.parse(activity.timestamp)
        if (Number.isNaN(start)) continue
        const end = start + activity.durationSeconds * 1000

        const clippedStart = Math.max(start, rangeStartMs)
        const clippedEnd = Math.min(end, rangeEndMs)

        let cursor = clippedStart
        while (cursor < clippedEnd) {
            const chunkEnd = Math.min(clippedEnd, nextLocalDayStart(cursor))
            const idleMs = overlapWithIntervals(mergedIdlePeriods, cursor, chunkEnd)
            const activeMs = chunkEnd - cursor - idleMs
            if (activeMs > 0) {
                const date = localDayKey(cursor)
                let day = dayTotals.get(date)
                if (!day) {
                    day = { seconds: 0, apps: new Map() }
                    dayTotals.set(date, day)
                }
                const seconds = Math.floor(activeMs / 1000)
                day.seconds += seconds
                day.apps.set(activity.appName, (day.apps.get(activity.appName) ?? 0) + seconds)
            }
            cursor = chunkEnd
        }
    }

    return Array.from(dayTotals.entries())
        .map(([date, { seconds, apps }]) => ({
            date,
            seconds,
            apps: Array.from(apps.entries())
                .map(([appName, appSeconds]) => ({ appName, seconds: appSeconds }))
                .sort((a, b) => b.seconds - a.seconds),
        }))
        .filter((day) => day.seconds > 0)
        .sort((a, b) => a.date.localeCompare(b.date))
}
