import { describe, expect, it } from 'vitest'
import { aggregateActivityTimeline } from '../windowActivityTimeline'
import type { RawActivityRow } from '../windowActivityStats'
import type { Interval } from '../intervals'

// Local-time constructors keep expectations correct in any timezone.
function at(dayOfMonth: number, hour: number, minute = 0, second = 0): number {
    return new Date(2026, 6, dayOfMonth, hour, minute, second, 0).getTime()
}

function row(
    timestampMs: number,
    durationSeconds: number,
    overrides: Partial<RawActivityRow> = {}
): RawActivityRow {
    return {
        timestamp: new Date(timestampMs).toISOString(),
        durationSeconds,
        appName: 'Chrome',
        url: null,
        windowTitle: 'Inbox',
        ...overrides,
    }
}

const RANGE_START = at(23, 0)
const RANGE_END = at(25, 0)

describe('aggregateActivityTimeline', () => {
    it('returns one entry per activity with start, end and app details', () => {
        const entries = aggregateActivityTimeline(
            [
                row(at(23, 10), 600),
                row(at(23, 12), 300, { appName: 'VS Code', windowTitle: 'editor.ts' }),
            ],
            [],
            RANGE_START,
            RANGE_END
        )
        expect(entries).toEqual([
            {
                start: new Date(at(23, 10)).toISOString(),
                end: new Date(at(23, 10, 10)).toISOString(),
                seconds: 600,
                isIdle: false,
                isCurrent: false,
                appName: 'Chrome',
                windowTitle: 'Inbox',
                url: null,
            },
            {
                start: new Date(at(23, 12)).toISOString(),
                end: new Date(at(23, 12, 5)).toISOString(),
                seconds: 300,
                isIdle: false,
                isCurrent: false,
                appName: 'VS Code',
                windowTitle: 'editor.ts',
                url: null,
            },
        ])
    })

    it('sorts entries ascending by start regardless of input order', () => {
        const entries = aggregateActivityTimeline(
            [row(at(23, 14), 60), row(at(23, 10), 60)],
            [],
            RANGE_START,
            RANGE_END
        )
        expect(entries.map((entry) => entry.start)).toEqual([
            new Date(at(23, 10)).toISOString(),
            new Date(at(23, 14)).toISOString(),
        ])
    })

    it('clips activities to the range', () => {
        const entries = aggregateActivityTimeline(
            [row(at(22, 23, 55), 600)],
            [],
            RANGE_START,
            RANGE_END
        )
        expect(entries).toEqual([
            {
                start: new Date(RANGE_START).toISOString(),
                end: new Date(at(23, 0, 5)).toISOString(),
                seconds: 300,
                isIdle: false,
                isCurrent: false,
                appName: 'Chrome',
                windowTitle: 'Inbox',
                url: null,
            },
        ])
    })

    it('subtracts idle time from activities, drops fully idle activities, and emits idle entries', () => {
        const idle: Interval[] = [
            { start: at(23, 10, 8), end: at(23, 10, 10) },
            { start: at(23, 12), end: at(23, 12, 5) },
        ]
        const entries = aggregateActivityTimeline(
            [
                row(at(23, 10), 600), // 8 active + 2 idle minutes
                row(at(23, 12), 300), // fully idle
            ],
            idle,
            RANGE_START,
            RANGE_END
        )
        expect(entries).toEqual([
            {
                start: new Date(at(23, 10)).toISOString(),
                end: new Date(at(23, 10, 10)).toISOString(),
                seconds: 480,
                isIdle: false,
                isCurrent: false,
                appName: 'Chrome',
                windowTitle: 'Inbox',
                url: null,
            },
            {
                start: new Date(at(23, 10, 8)).toISOString(),
                end: new Date(at(23, 10, 10)).toISOString(),
                seconds: 120,
                isIdle: true,
                isCurrent: false,
                appName: null,
                windowTitle: null,
                url: null,
            },
            {
                start: new Date(at(23, 12)).toISOString(),
                end: new Date(at(23, 12, 5)).toISOString(),
                seconds: 300,
                isIdle: true,
                isCurrent: false,
                appName: null,
                windowTitle: null,
                url: null,
            },
        ])
    })

    it('includes merged idle periods as idle entries', () => {
        const idle: Interval[] = [
            { start: at(23, 11), end: at(23, 11, 20) },
            { start: at(23, 11, 15), end: at(23, 11, 30) },
            { start: at(24, 9), end: at(24, 9, 5) },
        ]
        const entries = aggregateActivityTimeline(
            [row(at(23, 10), 600)],
            idle,
            RANGE_START,
            RANGE_END
        )
        expect(entries.filter((entry) => entry.isIdle)).toEqual([
            {
                start: new Date(at(23, 11)).toISOString(),
                end: new Date(at(23, 11, 30)).toISOString(),
                seconds: 1800,
                isIdle: true,
                isCurrent: false,
                appName: null,
                windowTitle: null,
                url: null,
            },
            {
                start: new Date(at(24, 9)).toISOString(),
                end: new Date(at(24, 9, 5)).toISOString(),
                seconds: 300,
                isIdle: true,
                isCurrent: false,
                appName: null,
                windowTitle: null,
                url: null,
            },
        ])
    })

    it('clips idle periods to the range and drops those outside', () => {
        const idle: Interval[] = [
            { start: at(22, 23, 55), end: at(23, 0, 5) },
            { start: at(25, 8), end: at(25, 9) },
        ]
        const entries = aggregateActivityTimeline([], idle, RANGE_START, RANGE_END)
        expect(entries).toEqual([
            {
                start: new Date(RANGE_START).toISOString(),
                end: new Date(at(23, 0, 5)).toISOString(),
                seconds: 300,
                isIdle: true,
                isCurrent: false,
                appName: null,
                windowTitle: null,
                url: null,
            },
        ])
    })

    it('interleaves activities and idle entries chronologically', () => {
        const idle: Interval[] = [{ start: at(23, 10, 5), end: at(23, 10, 9) }]
        const entries = aggregateActivityTimeline(
            [row(at(23, 10, 10), 60)],
            idle,
            RANGE_START,
            RANGE_END
        )
        expect(entries.map((entry) => [entry.start, entry.isIdle])).toEqual([
            [new Date(at(23, 10, 5)).toISOString(), true],
            [new Date(at(23, 10, 10)).toISOString(), false],
        ])
    })

    it('drops activities with less than a second of active time', () => {
        const entries = aggregateActivityTimeline([row(at(23, 10), 0)], [], RANGE_START, RANGE_END)
        expect(entries).toEqual([])
    })

    it('ignores rows with invalid timestamps', () => {
        const entries = aggregateActivityTimeline(
            [{ ...row(at(23, 10), 600), timestamp: 'not-a-date' }],
            [],
            RANGE_START,
            RANGE_END
        )
        expect(entries).toEqual([])
    })

    it('flags the in-progress activity as current', () => {
        const entries = aggregateActivityTimeline(
            [row(at(23, 10), 600), row(at(23, 20), 120, { isCurrent: true })],
            [],
            RANGE_START,
            RANGE_END
        )
        expect(entries.map((entry) => entry.isCurrent)).toEqual([false, true])
    })
})
