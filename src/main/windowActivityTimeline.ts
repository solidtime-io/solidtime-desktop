/** Maps window activity and idle time into a flat chronological list. */

import { mergeIntervals, overlapWithIntervals, type Interval } from './intervals'
import type { RawActivityRow } from './windowActivityStats'

export interface ActivityTimelineEntry {
    /** UTC ISO start of the entry. */
    start: string
    /** UTC ISO wall-clock end of the entry. */
    end: string
    /** Active seconds for activities, idle seconds for idle entries. */
    seconds: number
    isIdle: boolean
    /** True for the still-running activity; its end is the time of the query. */
    isCurrent: boolean
    appName: string | null
    windowTitle: string | null
    url: string | null
}

/**
 * Clips each activity to the range, subtracts idle time, and returns one
 * entry per activity with its active time. Merged idle periods are included
 * as idle entries. Entries are sorted ascending by start (activities before
 * idle on ties). Idle periods may overlap each other and are merged before
 * subtraction.
 */
export function aggregateActivityTimeline(
    activities: RawActivityRow[],
    idlePeriods: Interval[],
    rangeStartMs: number,
    rangeEndMs: number
): ActivityTimelineEntry[] {
    const mergedIdlePeriods = mergeIntervals(idlePeriods)
    const entries: ActivityTimelineEntry[] = []

    for (const activity of activities) {
        const start = Date.parse(activity.timestamp)
        if (Number.isNaN(start)) continue
        const end = start + activity.durationSeconds * 1000

        const clippedStart = Math.max(start, rangeStartMs)
        const clippedEnd = Math.min(end, rangeEndMs)
        if (clippedEnd <= clippedStart) continue

        const idleMs = overlapWithIntervals(mergedIdlePeriods, clippedStart, clippedEnd)
        const activeMs = clippedEnd - clippedStart - idleMs
        const seconds = Math.floor(activeMs / 1000)
        if (seconds <= 0) continue

        entries.push({
            start: new Date(clippedStart).toISOString(),
            end: new Date(clippedEnd).toISOString(),
            seconds,
            isIdle: false,
            isCurrent: activity.isCurrent === true,
            appName: activity.appName,
            windowTitle: activity.windowTitle,
            url: activity.url,
        })
    }

    for (const idle of mergedIdlePeriods) {
        const start = Math.max(idle.start, rangeStartMs)
        const end = Math.min(idle.end, rangeEndMs)
        if (end <= start) continue
        const seconds = Math.floor((end - start) / 1000)
        if (seconds <= 0) continue

        entries.push({
            start: new Date(start).toISOString(),
            end: new Date(end).toISOString(),
            seconds,
            isIdle: true,
            isCurrent: false,
            appName: null,
            windowTitle: null,
            url: null,
        })
    }

    return entries.sort(
        (a, b) => a.start.localeCompare(b.start) || Number(a.isIdle) - Number(b.isIdle)
    )
}
