/** Shared summary metrics and axis labels for the activity history chart variants. */

import { computed, type Ref } from 'vue'
import type { WindowActivityHistoryDay } from '../../../preload/interface'
import { dayjs } from './dayjs.ts'

export function useActivityHistoryMetrics(days: Ref<WindowActivityHistoryDay[]>) {
    const totalSeconds = computed(() => days.value.reduce((sum, day) => sum + day.seconds, 0))

    const dailyAverageSeconds = computed(() => {
        const activeDays = days.value.filter((day) => day.seconds > 0)
        if (activeDays.length === 0) return 0
        return Math.round(totalSeconds.value / activeDays.length)
    })

    const peakDay = computed(() => {
        let peak: WindowActivityHistoryDay | null = null
        for (const day of days.value) {
            if (!peak || day.seconds > peak.seconds) peak = day
        }
        return peak && peak.seconds > 0 ? peak : null
    })

    const peakDayLabel = computed(() =>
        peakDay.value ? dayjs(peakDay.value.date).format('MMM D') : null
    )

    const showWeekdayLabels = computed(() => days.value.length <= 14)

    /** One entry per day; null means no label for that column. */
    const axisLabels = computed(() =>
        days.value.map((day) => {
            const date = dayjs(day.date)
            if (showWeekdayLabels.value) {
                return date.format('ddd')
            }
            const dayOfMonth = date.date()
            return dayOfMonth === 1 || dayOfMonth === 15 ? date.format('MMM D') : null
        })
    )

    return { totalSeconds, dailyAverageSeconds, peakDay, peakDayLabel, axisLabels }
}

export function formatActivityDateLabel(date: string): string {
    return dayjs(date).format('dddd, MMM D')
}
