import { describe, expect, it } from 'vitest'
import { appendCurrentActivity } from '../currentActivityMerge'

const saved = {
    timestamp: '2026-12-03T10:00:00.000Z',
    durationSeconds: 5,
    appName: 'App',
    windowTitle: 'Doc',
    url: null,
}

describe('appendCurrentActivity', () => {
    it('folds the current activity into the latest row after a sub-second flicker', () => {
        const result = appendCurrentActivity([saved], {
            ...saved,
            timestamp: '2026-12-03T10:00:05.500Z',
            durationSeconds: 4,
        })
        expect(result).toEqual([{ ...saved, durationSeconds: 9, isCurrent: true }])
    })

    it('keeps them separate when the gap is larger than a second', () => {
        const result = appendCurrentActivity([saved], {
            ...saved,
            timestamp: '2026-12-03T10:00:08.000Z',
            durationSeconds: 4,
        })
        expect(result).toHaveLength(2)
        expect(result[1].isCurrent).toBe(true)
    })

    it('keeps them separate when another window was saved in between', () => {
        const other = {
            ...saved,
            timestamp: '2026-12-03T10:00:05.000Z',
            durationSeconds: 3,
            windowTitle: 'Other',
        }
        const result = appendCurrentActivity([saved, other], {
            ...saved,
            timestamp: '2026-12-03T10:00:08.200Z',
            durationSeconds: 2,
        })
        expect(result).toHaveLength(3)
    })

    it('appends when there are no saved rows', () => {
        expect(appendCurrentActivity([], saved)).toEqual([{ ...saved, isCurrent: true }])
    })
})
