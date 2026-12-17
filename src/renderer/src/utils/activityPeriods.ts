import { computed, type Ref } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import type { ActivityPeriod } from '@solidtime/ui'
import { dayjs } from './dayjs.ts'
import { useAppIcons } from './appIcons.ts'
import { activityTrackingEnabled } from './settings.ts'

export interface ActivityPeriodRange {
    start: string
    end: string
    // Grid scale of the calendar showing them; activity is grouped to match it
    slotMinutes: number
}

/**
 * Recorded activity for a calendar's visible range, with app icons, as the calendar's
 * activity layer expects it. Loads nothing while the range is null.
 */
export function useActivityPeriods(range: Ref<ActivityPeriodRange | null>) {
    const { data } = useQuery<ActivityPeriod[]>({
        queryKey: computed(() => ['activityPeriods', range.value]),
        staleTime: 0,
        enabled: computed(() => !!range.value),
        // Keep the stripe in step with suggestions, which also refresh every minute
        refetchInterval: computed(() => (activityTrackingEnabled.value ? 60_000 : false)),
        placeholderData: (previousData) => previousData,
        queryFn: async () => {
            if (!range.value) return []
            try {
                const result = await window.electron.ipcRenderer.invoke(
                    'getActivityPeriods',
                    dayjs(range.value.start).utc().format(),
                    dayjs(range.value.end).utc().format(),
                    range.value.slotMinutes
                )
                // Data is sent as a JSON string to avoid Electron's slow structured clone
                if (result && result.success && result.data) {
                    return typeof result.data === 'string' ? JSON.parse(result.data) : result.data
                }
                if (result && result.error) {
                    console.error('Error fetching activity periods:', result.error)
                }
                return []
            } catch (error) {
                console.error('Failed to fetch activity periods:', error)
                return []
            }
        },
    })

    const appNames = computed(() => {
        const names = new Set<string>()
        for (const period of data.value ?? []) {
            for (const activity of period.windowActivities ?? []) names.add(activity.appName)
        }
        return Array.from(names)
    })
    const { icons } = useAppIcons(appNames)

    // Shallow merge to avoid deep nesting in the query cache
    return computed<ActivityPeriod[]>(() =>
        (data.value ?? []).map((period) => ({
            ...period,
            windowActivities: period.windowActivities?.map((activity) => ({
                ...activity,
                icon: icons.value[activity.appName] || null,
            })),
        }))
    )
}
