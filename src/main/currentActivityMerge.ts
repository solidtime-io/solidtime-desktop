import type { RawActivityRow } from './windowActivityStats'

/** Matches the tracker's merge window for sub-second focus flickers. */
const MERGE_GAP_MS = 1000

/**
 * Appends the in-progress activity to the saved rows. When it continues the
 * latest saved row (same window, starting within a second of its end), the
 * tracker will extend that row once it closes, so show it as one entry now.
 */
export function appendCurrentActivity(
    rows: RawActivityRow[],
    current: Omit<RawActivityRow, 'isCurrent'>
): RawActivityRow[] {
    const endOf = (row: RawActivityRow) => Date.parse(row.timestamp) + row.durationSeconds * 1000

    let latestIndex = -1
    for (let i = 0; i < rows.length; i++) {
        if (latestIndex === -1 || endOf(rows[i]) > endOf(rows[latestIndex])) latestIndex = i
    }

    const currentStartMs = Date.parse(current.timestamp)
    const previous = latestIndex === -1 ? null : rows[latestIndex]
    if (
        previous &&
        previous.appName === current.appName &&
        previous.windowTitle === current.windowTitle &&
        previous.url === current.url &&
        currentStartMs >= endOf(previous) &&
        currentStartMs - endOf(previous) <= MERGE_GAP_MS
    ) {
        const previousStartMs = Date.parse(previous.timestamp)
        const currentEndMs = currentStartMs + current.durationSeconds * 1000
        const merged: RawActivityRow = {
            ...previous,
            durationSeconds: Math.floor((currentEndMs - previousStartMs) / 1000),
            isCurrent: true,
        }
        return rows.map((row, i) => (i === latestIndex ? merged : row))
    }

    return [...rows, { ...current, isCurrent: true }]
}
