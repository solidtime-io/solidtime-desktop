import { and, eq, gte, inArray, lte } from 'drizzle-orm'
import { db } from './db/client'
import { activityPeriods } from './db/schema'

interface PeriodRange {
    id?: number
    start: string
    end: string
}

/**
 * Unions a new period with the stored periods of the same state it overlaps or
 * touches. The earliest stored row is kept (its id is returned), the rest are
 * to be deleted.
 */
export function mergePeriods(
    next: { start: string; end: string },
    overlapping: Required<PeriodRange>[]
): { start: string; end: string; keepId: number | null; deleteIds: number[] } {
    const sorted = [...overlapping].sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id)
    let start = next.start
    let end = next.end
    for (const row of sorted) {
        if (row.start < start) start = row.start
        if (row.end > end) end = row.end
    }
    return {
        start,
        end,
        keepId: sorted[0]?.id ?? null,
        deleteIds: sorted.slice(1).map((row) => row.id),
    }
}

/**
 * Saves a period without ever leaving two rows of the same state overlapping:
 * restarts and duplicate power events re-derive the same idle start, so the
 * writer extends the existing row instead of inserting a second one.
 */
export function saveMergedActivityPeriod(period: {
    start: string
    end: string
    isIdle: boolean
}): void {
    db.transaction((tx) => {
        const overlapping = tx
            .select()
            .from(activityPeriods)
            .where(
                and(
                    eq(activityPeriods.isIdle, period.isIdle),
                    lte(activityPeriods.start, period.end),
                    gte(activityPeriods.end, period.start)
                )
            )
            .all()

        const merged = mergePeriods(period, overlapping)
        if (merged.keepId === null) {
            tx.insert(activityPeriods).values(period).run()
            return
        }

        tx.update(activityPeriods)
            .set({ start: merged.start, end: merged.end })
            .where(eq(activityPeriods.id, merged.keepId))
            .run()
        if (merged.deleteIds.length > 0) {
            tx.delete(activityPeriods).where(inArray(activityPeriods.id, merged.deleteIds)).run()
        }
    })
}
