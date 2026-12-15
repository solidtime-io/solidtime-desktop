import { describe, expect, it } from 'vitest'
import {
    DEFAULT_ACTIVITY_RETENTION_DAYS,
    parseActivityRetentionDays,
    retentionCutoff,
} from '../activityRetention'

const now = new Date('2026-12-15T12:00:00.000Z')

describe('activity retention', () => {
    it('keeps a year by default and for anything stored that is not an option', () => {
        expect(DEFAULT_ACTIVITY_RETENTION_DAYS).toBe(365)
        expect(parseActivityRetentionDays(null)).toBe(365)
        expect(parseActivityRetentionDays('')).toBe(365)
        expect(parseActivityRetentionDays('7')).toBe(365)
        expect(parseActivityRetentionDays('abc')).toBe(365)
    })

    it('reads the stored options, including forever', () => {
        expect(parseActivityRetentionDays('30')).toBe(30)
        expect(parseActivityRetentionDays('0')).toBe(0)
    })

    it('deletes before the cutoff that many days ago, and nothing when kept forever', () => {
        expect(retentionCutoff(30, now)).toBe('2026-11-15T12:00:00.000Z')
        expect(retentionCutoff(365, now)).toBe('2025-12-15T12:00:00.000Z')
        expect(retentionCutoff(0, now)).toBeNull()
        expect(retentionCutoff(7, now)).toBeNull()
    })
})
