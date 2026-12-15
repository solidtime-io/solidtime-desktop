/** How long recorded activity is kept, in days; 0 keeps it forever. */
export const ACTIVITY_RETENTION_DAYS = [30, 90, 180, 365, 0] as const
export type ActivityRetentionDays = (typeof ACTIVITY_RETENTION_DAYS)[number]
export const DEFAULT_ACTIVITY_RETENTION_DAYS: ActivityRetentionDays = 365

export function isActivityRetentionDays(value: unknown): value is ActivityRetentionDays {
    return ACTIVITY_RETENTION_DAYS.includes(value as ActivityRetentionDays)
}

export function parseActivityRetentionDays(stored: string | null): ActivityRetentionDays {
    // Number('') is 0, which would mean forever
    const days = stored === null || stored.trim() === '' ? NaN : Number(stored)
    return isActivityRetentionDays(days) ? days : DEFAULT_ACTIVITY_RETENTION_DAYS
}

/** ISO timestamp before which activity is deleted, or null when it's kept forever. */
export function retentionCutoff(days: number, now: Date): string | null {
    if (!isActivityRetentionDays(days) || days === 0) return null
    return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString()
}
