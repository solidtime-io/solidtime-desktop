import type {
    WindowActivityStats,
    WindowActivityHistoryDay,
    WindowActivityTimelineEntry,
} from '../../../preload/interface'
import { useMutation, useQueryClient } from '@tanstack/vue-query'

/**
 * Get window activity statistics (aggregated by app/url) for a date range
 */
export async function getWindowActivityStats(
    startDate: string,
    endDate: string
): Promise<WindowActivityStats[]> {
    try {
        const stats = await window.electronAPI.getWindowActivityStats(startDate, endDate)
        return stats || []
    } catch (error) {
        console.error('Failed to get window activity stats:', error)
        return []
    }
}

/**
 * Get window activity history (aggregated by local calendar day) for a date range
 */
export async function getWindowActivityHistory(
    startDate: string,
    endDate: string
): Promise<WindowActivityHistoryDay[]> {
    try {
        const history = await window.electronAPI.getWindowActivityHistory(startDate, endDate)
        return history || []
    } catch (error) {
        console.error('Failed to get window activity history:', error)
        return []
    }
}

/**
 * Get all window activities (one entry per activity) for a date range
 */
export async function getWindowActivityTimeline(
    startDate: string,
    endDate: string
): Promise<WindowActivityTimelineEntry[]> {
    try {
        const activities = await window.electronAPI.getWindowActivityTimeline(startDate, endDate)
        return activities || []
    } catch (error) {
        console.error('Failed to get window activity timeline:', error)
        return []
    }
}

export function useDeleteAllWindowActivitiesMutation() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: () => window.electronAPI.deleteAllWindowActivities(),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['windowActivityStats'] })
            queryClient.invalidateQueries({ queryKey: ['windowActivityHistory'] })
            queryClient.invalidateQueries({ queryKey: ['windowActivityTimeline'] })
        },
    })
}

export function useDeleteWindowActivitiesInRangeMutation() {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: ({ start, end }: { start: string; end: string }) =>
            window.electronAPI.deleteWindowActivitiesInRange(start, end),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['windowActivityStats'] })
            queryClient.invalidateQueries({ queryKey: ['windowActivityHistory'] })
            queryClient.invalidateQueries({ queryKey: ['windowActivityTimeline'] })
        },
    })
}

export function useDeleteAllActivityPeriodsMutation() {
    return useMutation({
        mutationFn: () => window.electronAPI.deleteAllActivityPeriods(),
    })
}

export function useDeleteActivityPeriodsInRangeMutation() {
    return useMutation({
        mutationFn: ({ start, end }: { start: string; end: string }) =>
            window.electronAPI.deleteActivityPeriodsInRange(start, end),
    })
}

export function useClearIconCacheMutation() {
    return useMutation({
        mutationFn: () => window.electronAPI.clearIconCache(),
    })
}
