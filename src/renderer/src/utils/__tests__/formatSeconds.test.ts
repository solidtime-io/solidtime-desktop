import { describe, expect, it } from 'vitest'
import { formatSeconds } from '../formatSeconds'

describe('formatSeconds', () => {
    it('shows hours, minutes and seconds by default', () => {
        expect(formatSeconds(4477)).toBe('1h 14m 37s')
        expect(formatSeconds(249)).toBe('4m 9s')
        expect(formatSeconds(7)).toBe('7s')
    })

    it('drops seconds from durations of an hour or more in compact mode', () => {
        expect(formatSeconds(4477, { compact: true })).toBe('1h 14m')
        expect(formatSeconds(3600, { compact: true })).toBe('1h 0m')
        expect(formatSeconds(249, { compact: true })).toBe('4m 9s')
    })
})
