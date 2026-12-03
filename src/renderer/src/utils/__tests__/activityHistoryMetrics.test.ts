import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import type { WindowActivityHistoryDay } from '../../../../preload/interface'
import { formatActivityDateLabel, useActivityHistoryMetrics } from '../activityHistoryMetrics'

function day(date: string, seconds: number): WindowActivityHistoryDay {
    return { date, seconds, apps: seconds > 0 ? [{ appName: 'Code', seconds }] : [] }
}

describe('useActivityHistoryMetrics', () => {
    it('sums total time and averages over active days only', () => {
        const days = ref([day('2026-09-07', 3600), day('2026-09-08', 0), day('2026-09-09', 1800)])
        const { totalSeconds, dailyAverageSeconds } = useActivityHistoryMetrics(days)

        expect(totalSeconds.value).toBe(5400)
        expect(dailyAverageSeconds.value).toBe(2700)
    })

    it('reports the busiest day with a short label', () => {
        const days = ref([day('2026-09-07', 600), day('2026-09-08', 7200), day('2026-09-09', 60)])
        const { peakDay, peakDayLabel } = useActivityHistoryMetrics(days)

        expect(peakDay.value?.date).toBe('2026-09-08')
        expect(peakDayLabel.value).toBe('Sep 8')
    })

    it('has no average or peak when every day is empty', () => {
        const days = ref([day('2026-09-07', 0), day('2026-09-08', 0)])
        const { dailyAverageSeconds, peakDay, peakDayLabel } = useActivityHistoryMetrics(days)

        expect(dailyAverageSeconds.value).toBe(0)
        expect(peakDay.value).toBeNull()
        expect(peakDayLabel.value).toBeNull()
    })

    it('labels every column with a weekday for ranges up to two weeks', () => {
        const days = ref([day('2026-09-07', 0), day('2026-09-08', 0)])
        const { axisLabels } = useActivityHistoryMetrics(days)

        expect(axisLabels.value).toEqual(['Mon', 'Tue'])
    })

    it('labels only the 1st and 15th of each month for longer ranges', () => {
        const dates = Array.from({ length: 31 }, (_, i) =>
            day(`2026-08-${String(i + 1).padStart(2, '0')}`, 0)
        )
        const { axisLabels } = useActivityHistoryMetrics(ref(dates))

        const labelled = axisLabels.value
            .map((label, i) => (label ? [i, label] : null))
            .filter(Boolean)
        expect(labelled).toEqual([
            [0, 'Aug 1'],
            [14, 'Aug 15'],
        ])
    })

    it('recomputes when the days change', () => {
        const days = ref([day('2026-09-07', 60)])
        const { totalSeconds } = useActivityHistoryMetrics(days)
        expect(totalSeconds.value).toBe(60)

        days.value = [day('2026-09-07', 60), day('2026-09-08', 120)]
        expect(totalSeconds.value).toBe(180)
    })
})

describe('formatActivityDateLabel', () => {
    it('formats a day as weekday and short date', () => {
        expect(formatActivityDateLabel('2026-09-08')).toBe('Tuesday, Sep 8')
    })
})
