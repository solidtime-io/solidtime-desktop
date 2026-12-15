import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, ipcMain: { handle: vi.fn() } }))
vi.mock('../db/client', () => ({ client: {}, db: {} }))
vi.mock('@sentry/electron/main', () => ({}))

const { isValidIdleThreshold, parseIdleThreshold } = await import('../settings')

describe('idle threshold setting', () => {
    it('accepts whole minutes from 1 to 60', () => {
        expect(isValidIdleThreshold(1)).toBe(true)
        expect(isValidIdleThreshold(60)).toBe(true)
        expect(isValidIdleThreshold(0)).toBe(false)
        expect(isValidIdleThreshold(61)).toBe(false)
        expect(isValidIdleThreshold(2.5)).toBe(false)
        expect(isValidIdleThreshold(NaN)).toBe(false)
        expect(isValidIdleThreshold('5')).toBe(false)
    })

    it('falls back to the default for values older versions could store', () => {
        expect(parseIdleThreshold('12')).toBe(12)
        expect(parseIdleThreshold(null)).toBe(5)
        expect(parseIdleThreshold('')).toBe(5)
        expect(parseIdleThreshold('0')).toBe(5)
        expect(parseIdleThreshold('120')).toBe(5)
        expect(parseIdleThreshold('abc')).toBe(5)
    })
})
