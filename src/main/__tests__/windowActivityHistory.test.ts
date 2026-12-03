import { describe, expect, it } from 'vitest'
import { aggregateActivityHistory } from '../windowActivityHistory'
import type { RawActivityRow } from '../windowActivityStats'
import type { Interval } from '../intervals'

// Local-time constructors keep the day-bucketing expectations correct in any
// timezone, since the aggregation buckets by local calendar day.
function at(dayOfMonth: number, hour: number, minute = 0): number {
    return new Date(2026, 6, dayOfMonth, hour, minute, 0, 0).getTime()
}

function dayKey(ms: number): string {
    const date = new Date(ms)
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${month}-${day}`
}

function row(timestampMs: number, durationSeconds: number, appName = 'Chrome'): RawActivityRow {
    return {
        timestamp: new Date(timestampMs).toISOString(),
        durationSeconds,
        appName,
        url: null,
        windowTitle: null,
    }
}

const RANGE_START = at(23, 0)
const RANGE_END = at(25, 0)

describe('aggregateActivityHistory', () => {
    it('buckets durations per local day with per-app breakdown sorted descending', () => {
        const history = aggregateActivityHistory(
            [
                row(at(24, 9), 600),
                row(at(23, 10), 600),
                row(at(23, 11), 300),
                row(at(23, 12), 1200, 'VS Code'),
            ],
            [],
            RANGE_START,
            RANGE_END
        )
        expect(history).toEqual([
            {
                date: dayKey(at(23, 0)),
                seconds: 2100,
                apps: [
                    { appName: 'VS Code', seconds: 1200 },
                    { appName: 'Chrome', seconds: 900 },
                ],
            },
            {
                date: dayKey(at(24, 0)),
                seconds: 600,
                apps: [{ appName: 'Chrome', seconds: 600 }],
            },
        ])
    })

    it('splits an activity spanning local midnight across both days', () => {
        const history = aggregateActivityHistory(
            [row(at(23, 23, 50), 1200)],
            [],
            RANGE_START,
            RANGE_END
        )
        expect(history).toEqual([
            {
                date: dayKey(at(23, 0)),
                seconds: 600,
                apps: [{ appName: 'Chrome', seconds: 600 }],
            },
            {
                date: dayKey(at(24, 0)),
                seconds: 600,
                apps: [{ appName: 'Chrome', seconds: 600 }],
            },
        ])
    })

    it('clips activities to the range on both ends', () => {
        const history = aggregateActivityHistory(
            [
                // Starts the day before the range, spills into it
                row(at(22, 23), 7200),
                // Ends after the range
                row(at(24, 23), 7200),
            ],
            [],
            RANGE_START,
            RANGE_END
        )
        expect(history).toEqual([
            {
                date: dayKey(at(23, 0)),
                seconds: 3600,
                apps: [{ appName: 'Chrome', seconds: 3600 }],
            },
            {
                date: dayKey(at(24, 0)),
                seconds: 3600,
                apps: [{ appName: 'Chrome', seconds: 3600 }],
            },
        ])
    })

    it('subtracts idle time overlapping an activity', () => {
        const idle: Interval[] = [{ start: at(23, 10, 15), end: at(23, 10, 45) }]
        const history = aggregateActivityHistory(
            [row(at(23, 10), 3600)],
            idle,
            RANGE_START,
            RANGE_END
        )
        expect(history).toEqual([
            {
                date: dayKey(at(23, 0)),
                seconds: 1800,
                apps: [{ appName: 'Chrome', seconds: 1800 }],
            },
        ])
    })

    it('subtracts idle time spanning a midnight boundary', () => {
        const idle: Interval[] = [{ start: at(23, 23, 55), end: at(24, 0, 5) }]
        const history = aggregateActivityHistory(
            [row(at(23, 23, 50), 1200)],
            idle,
            RANGE_START,
            RANGE_END
        )
        expect(history).toEqual([
            {
                date: dayKey(at(23, 0)),
                seconds: 300,
                apps: [{ appName: 'Chrome', seconds: 300 }],
            },
            {
                date: dayKey(at(24, 0)),
                seconds: 300,
                apps: [{ appName: 'Chrome', seconds: 300 }],
            },
        ])
    })

    it('omits days whose activity is fully idle', () => {
        const idle: Interval[] = [{ start: at(23, 10), end: at(23, 10, 10) }]
        const history = aggregateActivityHistory(
            [row(at(23, 10), 600), row(at(24, 10), 600)],
            idle,
            RANGE_START,
            RANGE_END
        )
        expect(history).toEqual([
            {
                date: dayKey(at(24, 0)),
                seconds: 600,
                apps: [{ appName: 'Chrome', seconds: 600 }],
            },
        ])
    })

    it('ignores rows with invalid timestamps', () => {
        const history = aggregateActivityHistory(
            [{ ...row(at(23, 10), 600), timestamp: 'not-a-date' }],
            [],
            RANGE_START,
            RANGE_END
        )
        expect(history).toEqual([])
    })

    it('rounds once per app and day so fractional seconds of short activities add up', () => {
        // Half-second offsets from idle leave 1.5s of activity per row
        const rows = [0, 1, 2, 3].map((i) => row(at(23, 10, i), 2))
        const idle = [0, 1, 2, 3].map((i) => ({
            start: at(23, 10, i),
            end: at(23, 10, i) + 500,
        }))
        const history = aggregateActivityHistory(rows, idle, RANGE_START, RANGE_END)
        expect(history).toEqual([
            { date: dayKey(at(23, 0)), seconds: 6, apps: [{ appName: 'Chrome', seconds: 6 }] },
        ])
    })
})
