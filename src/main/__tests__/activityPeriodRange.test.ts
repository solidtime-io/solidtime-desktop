import { describe, expect, it } from 'vitest'
import { clipPeriodsToRange } from '../activityPeriodRange'

const DAY_START = '2026-12-15T00:00:00.000Z'
const DAY_END = '2026-12-15T23:59:59.999Z'

describe('clipPeriodsToRange', () => {
    it('clips work across midnight to the requested day', () => {
        const clipped = clipPeriodsToRange(
            [
                {
                    start: '2026-12-14T22:30:00.000Z',
                    end: '2026-12-15T01:15:00.000Z',
                    isIdle: false,
                },
                {
                    start: '2026-12-15T23:00:00.000Z',
                    end: '2026-12-16T02:00:00.000Z',
                    isIdle: true,
                },
            ],
            DAY_START,
            DAY_END
        )
        expect(clipped).toEqual([
            { start: DAY_START, end: '2026-12-15T01:15:00.000Z', isIdle: false },
            { start: '2026-12-15T23:00:00.000Z', end: DAY_END, isIdle: true },
        ])
    })

    it('keeps periods inside the range as they are and drops ones outside it', () => {
        const inside = {
            start: '2026-12-15T09:00:00.000Z',
            end: '2026-12-15T10:00:00.000Z',
            isIdle: false,
        }
        const clipped = clipPeriodsToRange(
            [
                { start: '2026-12-14T08:00:00.000Z', end: DAY_START, isIdle: false },
                inside,
                {
                    start: '2026-12-16T08:00:00.000Z',
                    end: '2026-12-16T09:00:00.000Z',
                    isIdle: false,
                },
            ],
            DAY_START,
            DAY_END
        )
        expect(clipped).toEqual([inside])
    })
})
