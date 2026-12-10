import { describe, expect, it, vi } from 'vitest'

vi.mock('../db/client', () => ({ db: {} }))
vi.mock('../db/schema', () => ({ activityPeriods: {} }))

import { mergePeriods } from '../activityPeriodWriter'

describe('mergePeriods', () => {
    it('inserts as-is when nothing overlaps', () => {
        const result = mergePeriods(
            { start: '2026-12-02T18:00:00.000Z', end: '2026-12-02T18:10:00.000Z' },
            []
        )
        expect(result).toEqual({
            start: '2026-12-02T18:00:00.000Z',
            end: '2026-12-02T18:10:00.000Z',
            keepId: null,
            deleteIds: [],
        })
    })

    it('extends the stored row when the same idle start is saved again', () => {
        const result = mergePeriods(
            { start: '2026-12-02T18:18:18.775Z', end: '2026-12-02T18:30:19.928Z' },
            [{ id: 10001, start: '2026-12-02T18:18:18.705Z', end: '2026-12-02T18:29:59.284Z' }]
        )
        expect(result.keepId).toBe(10001)
        expect(result.start).toBe('2026-12-02T18:18:18.705Z')
        expect(result.end).toBe('2026-12-02T18:30:19.928Z')
        expect(result.deleteIds).toEqual([])
    })

    it('collapses several stored rows into the earliest one', () => {
        const result = mergePeriods(
            { start: '2026-12-01T20:05:00.000Z', end: '2026-12-01T20:10:00.000Z' },
            [
                { id: 2, start: '2026-12-01T20:08:00.000Z', end: '2026-12-01T20:18:00.000Z' },
                { id: 1, start: '2026-12-01T20:01:00.000Z', end: '2026-12-01T20:06:00.000Z' },
            ]
        )
        expect(result).toEqual({
            start: '2026-12-01T20:01:00.000Z',
            end: '2026-12-01T20:18:00.000Z',
            keepId: 1,
            deleteIds: [2],
        })
    })
})
