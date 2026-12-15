<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import { computed, onActivated, ref, watch } from 'vue'
import {
    Button,
    LoadingSpinner,
    Accordion,
    DateRangePicker,
    Modal,
    PrimaryButton,
    SecondaryButton,
    DropdownMenu,
    DropdownMenuTrigger,
    DropdownMenuContent,
    DropdownMenuItem,
    Pagination,
} from '@solidtime/ui'
import { useMyMemberships } from '../utils/myMemberships.ts'
import {
    getWindowActivityStats,
    getWindowActivityHistory,
    getWindowActivityTimeline,
    useDeleteWindowActivitiesInRangeMutation,
} from '../utils/windowActivities.ts'
import { activityTrackingEnabled } from '../utils/settings.ts'
import type {
    WindowActivityStats,
    WindowActivityHistoryDay,
    WindowActivityTimelineEntry,
} from '../../../preload/interface'
import StatisticsCard from '../components/StatisticsCard.vue'
import ActivityHistoryChart from '../components/ActivityHistoryChart.vue'
import ActivityHistoryTimeline from '../components/ActivityHistoryTimeline.vue'
import { dayjs } from '../utils/dayjs.ts'
import { formatSeconds } from '../utils/formatSeconds.ts'
import { useAppIcons } from '../utils/appIcons.ts'
import { useAppIconColors } from '../utils/appIconColors.ts'
import { EllipsisVerticalIcon, ArrowPathIcon, TrashIcon } from '@heroicons/vue/24/outline'

const { currentOrganizationId } = useMyMemberships()
const currentOrganizationLoaded = computed(() => !!currentOrganizationId.value)

// Three-dot dropdown state
const showActionsDropdown = ref(false)

// Delete confirmation modal state
const showDeleteRangeModal = ref(false)

const { mutate: deleteWindowActivitiesInRange, isPending: isDeletingRange } =
    useDeleteWindowActivitiesInRangeMutation()

function handleRefresh() {
    refetch()
    refetchHistory()
    refetchTimeline()
}

function openDeleteRangeModal() {
    showDeleteRangeModal.value = true
}

function confirmDeleteRange() {
    deleteWindowActivitiesInRange(
        { start: dateRange.value.start, end: dateRange.value.end },
        { onSettled: () => (showDeleteRangeModal.value = false) }
    )
}

// Date range for statistics (default to last 7 days)
const start = ref(dayjs().subtract(7, 'days').startOf('day').format())
const end = ref(dayjs().endOf('day').format())

const dateRange = computed(() => ({
    start: dayjs(start.value).utc().format(),
    end: dayjs(end.value).utc().format(),
}))

// Fetch window activity stats
const {
    data: windowActivityStatsData,
    isLoading,
    refetch,
} = useQuery<WindowActivityStats[]>({
    queryKey: computed(() => [
        'windowActivityStats',
        {
            start: dateRange.value.start,
            end: dateRange.value.end,
        },
    ]),
    staleTime: 0,
    enabled: computed(() => currentOrganizationLoaded.value && activityTrackingEnabled.value),
    placeholderData: (previousData) => previousData,
    queryFn: async () => {
        try {
            return await getWindowActivityStats(dateRange.value.start, dateRange.value.end)
        } catch (error) {
            console.error('Failed to fetch window activity stats:', error)
            return []
        }
    },
})

// Fetch chronological per-day activity history for the same range
const { data: windowActivityHistoryData, refetch: refetchHistory } = useQuery<
    WindowActivityHistoryDay[]
>({
    queryKey: computed(() => [
        'windowActivityHistory',
        {
            start: dateRange.value.start,
            end: dateRange.value.end,
        },
    ]),
    staleTime: 0,
    enabled: computed(() => currentOrganizationLoaded.value && activityTrackingEnabled.value),
    placeholderData: (previousData) => previousData,
    queryFn: async () => {
        try {
            return await getWindowActivityHistory(dateRange.value.start, dateRange.value.end)
        } catch (error) {
            console.error('Failed to fetch window activity history:', error)
            return []
        }
    },
})

// Fetch all window activities (timeline) for the same range
const { data: windowActivityTimelineData, refetch: refetchTimeline } = useQuery<
    WindowActivityTimelineEntry[]
>({
    queryKey: computed(() => [
        'windowActivityTimeline',
        {
            start: dateRange.value.start,
            end: dateRange.value.end,
        },
    ]),
    staleTime: 0,
    // Keeps the in-progress entry's duration current while the page is open; a range
    // that ended in the past can't change, so it isn't reloaded
    refetchInterval: () => (dayjs(dateRange.value.end).isAfter(dayjs()) ? 30_000 : false),
    enabled: computed(() => currentOrganizationLoaded.value && activityTrackingEnabled.value),
    placeholderData: (previousData) => previousData,
    queryFn: async () => {
        try {
            return await getWindowActivityTimeline(dateRange.value.start, dateRange.value.end)
        } catch (error) {
            console.error('Failed to fetch window activity timeline:', error)
            return []
        }
    },
})

onActivated(() => {
    refetch()
    refetchHistory()
    refetchTimeline()
})

const windowActivityStats = computed(() => {
    return windowActivityStatsData.value || []
})

// Get unique app names for icon loading
const uniqueAppNames = computed(() => {
    const stats = windowActivityStats.value as WindowActivityStats[]
    return [...new Set(stats.map((stat: WindowActivityStats) => stat.appName))]
})

// Load app icons efficiently using the composable
const { icons: appIcons } = useAppIcons(uniqueAppNames)

// Group activities by application
const groupedByApp = computed(() => {
    const stats = windowActivityStats.value as WindowActivityStats[]
    const totalSeconds = stats.reduce(
        (sum: number, stat: WindowActivityStats) => sum + stat.count,
        0
    )

    // Group by app name
    const appGroups = new Map<
        string,
        {
            appName: string
            items: Map<string, { label: string | null; count: number }>
            totalCount: number
        }
    >()

    for (const stat of stats) {
        if (!appGroups.has(stat.appName)) {
            appGroups.set(stat.appName, {
                appName: stat.appName,
                items: new Map(),
                totalCount: 0,
            })
        }
        const group = appGroups.get(stat.appName)!

        // Extract domain from URL or use window title
        const label = extractDomainOrTitle(stat.url, stat.windowTitle)
        const labelKey = label || 'Unknown'

        // Group by domain/title within the app
        if (!group.items.has(labelKey)) {
            group.items.set(labelKey, {
                label: label,
                count: 0,
            })
        }

        const labelGroup = group.items.get(labelKey)!
        labelGroup.count += stat.count
        group.totalCount += stat.count
    }

    // Convert to array and sort by total count
    const result = Array.from(appGroups.values())
        .map((group) => ({
            appName: group.appName,
            totalSeconds: group.totalCount,
            formattedTime: formatSeconds(group.totalCount),
            percentage: totalSeconds > 0 ? (group.totalCount / totalSeconds) * 100 : 0,
            items: Array.from(group.items.values())
                .map((item) => ({
                    label: item.label,
                    count: item.count,
                    formattedTime: formatSeconds(item.count),
                    percentage: group.totalCount > 0 ? (item.count / group.totalCount) * 100 : 0,
                }))
                .sort((a, b) => b.count - a.count),
        }))
        .sort((a, b) => b.totalSeconds - a.totalSeconds)

    return result
})

// Bars use the same app colors as the activity chart above
const { colors: appColors } = useAppIconColors(
    computed(() => groupedByApp.value.map((app) => app.appName))
)

// Bars are relative to the app with the most time, which fills its bar; the percentage
// next to each bar is still the share of the total
function appBarValue(seconds: number): number {
    const top = groupedByApp.value[0]?.totalSeconds ?? 0
    return top > 0 ? (seconds / top) * 100 : 0
}

// Applications are paged like the history timeline, top apps first
const APPS_PAGE_SIZE = 15
const appsPage = ref(1)
const visibleApps = computed(() =>
    groupedByApp.value.slice((appsPage.value - 1) * APPS_PAGE_SIZE, appsPage.value * APPS_PAGE_SIZE)
)
// Back to the top apps when the date range changes
watch(
    () => `${dateRange.value.start}|${dateRange.value.end}`,
    () => (appsPage.value = 1)
)
// Stay on the last page that still exists when the list shrinks, e.g. after a delete.
// Pagination can't do this itself: it unmounts once a single page is left.
watch(
    () => groupedByApp.value.length,
    (total) => {
        appsPage.value = Math.min(appsPage.value, Math.max(1, Math.ceil(total / APPS_PAGE_SIZE)))
    }
)

// Extract domain from URL or use window title as fallback
function extractDomainOrTitle(url: string | null, windowTitle: string | null): string | null {
    // Try to extract domain from URL first
    if (url) {
        try {
            const urlObj = new URL(url)
            return urlObj.hostname
        } catch {
            // If URL parsing fails, fall through to use window title
        }
    }

    // Use window title if no valid URL
    return windowTitle || null
}

// Zero-filled contiguous local-day sequence for the chart, merging fetched data
const historyDays = computed<WindowActivityHistoryDay[]>(() => {
    const fetchedByDate = new Map(
        (windowActivityHistoryData.value ?? []).map((day) => [day.date, day])
    )

    const days: WindowActivityHistoryDay[] = []
    let cursor = dayjs(start.value).startOf('day')
    const last = dayjs(end.value).startOf('day')
    while (cursor.isBefore(last) || cursor.isSame(last, 'day')) {
        const date = cursor.format('YYYY-MM-DD')
        const fetched = fetchedByDate.get(date)
        days.push({
            date,
            seconds: fetched?.seconds ?? 0,
            apps: fetched?.apps ?? [],
        })
        cursor = cursor.add(1, 'day')
    }
    return days
})

const historyHasActivity = computed(() => historyDays.value.some((day) => day.seconds > 0))

const timelineActivities = computed(
    () => (windowActivityTimelineData.value ?? []) as WindowActivityTimelineEntry[]
)

// History on the left, compact per-app breakdown on the right when both have data
const showHistoryWithApps = computed(
    () => timelineActivities.value.length > 0 && groupedByApp.value.length > 0
)

// Calculate total time
const totalTime = computed(() => {
    const stats = windowActivityStats.value as WindowActivityStats[]
    const total = stats.reduce((sum: number, stat: WindowActivityStats) => sum + stat.count, 0)
    return formatSeconds(total)
})
</script>

<template>
    <div class="flex-1 h-full flex flex-col overflow-hidden">
        <div v-if="!currentOrganizationLoaded" class="flex items-center justify-center h-full">
            <LoadingSpinner />
        </div>
        <div v-else-if="!activityTrackingEnabled" class="flex items-center justify-center h-full">
            <div class="text-center text-text-tertiary">
                <p class="text-lg mb-2">Activity tracking is disabled</p>
                <p class="text-sm">Enable activity tracking in Settings to see statistics</p>
            </div>
        </div>
        <template v-else>
            <div class="flex-1 overflow-y-scroll">
                <div class="max-w-7xl mx-auto px-4 py-4">
                    <!-- Header -->
                    <div class="mb-4">
                        <div class="flex justify-between items-start mb-4">
                            <div class="flex flex-col gap-0.5">
                                <h1 class="text-sm lg:text-base font-medium text-text-primary">
                                    Window Activity Statistics
                                </h1>
                                <p class="text-xs lg:text-sm text-text-tertiary">
                                    Total time: {{ totalTime }}
                                </p>
                            </div>
                            <div class="flex items-center gap-2">
                                <DateRangePicker
                                    :start="start"
                                    :end="end"
                                    @update:start="start = $event"
                                    @update:end="end = $event" />
                                <DropdownMenu v-model:open="showActionsDropdown">
                                    <DropdownMenuTrigger asChild>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            data-testid="statistics-actions-button"
                                            title="More actions">
                                            <EllipsisVerticalIcon class="w-5 h-5" />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" class="min-w-[200px]">
                                        <DropdownMenuItem
                                            data-testid="refresh-button"
                                            :disabled="isLoading"
                                            class="cursor-pointer"
                                            @click="handleRefresh">
                                            <ArrowPathIcon class="w-4 h-4" />
                                            Refresh statistics
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                            data-testid="delete-range-button"
                                            class="cursor-pointer text-red-500 focus:text-red-500"
                                            @click="openDeleteRangeModal">
                                            <TrashIcon class="w-4 h-4 text-red-500" />
                                            Delete activity in range
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>
                        </div>
                    </div>

                    <!-- Loading State -->
                    <div v-if="isLoading" class="flex items-center justify-center py-12">
                        <LoadingSpinner />
                    </div>

                    <!-- Empty State -->
                    <div
                        v-else-if="
                            groupedByApp.length === 0 &&
                            !historyHasActivity &&
                            timelineActivities.length === 0
                        "
                        class="flex items-center justify-center py-12">
                        <div class="text-center text-text-tertiary">
                            <p class="text-lg">No activity data available</p>
                            <p class="text-sm mt-2">Check back in a few minutes</p>
                        </div>
                    </div>

                    <template v-else>
                        <!-- Chronological Activity Overview -->
                        <ActivityHistoryChart
                            v-if="historyHasActivity"
                            class="mb-6"
                            :days="historyDays" />

                        <!-- History timeline and per-app breakdown side by side, half width each -->
                        <div
                            :class="showHistoryWithApps ? 'md:grid md:grid-cols-2 md:gap-2.5' : ''">
                            <ActivityHistoryTimeline
                                v-if="timelineActivities.length > 0"
                                class="mb-2.5 md:mb-0 min-w-0"
                                :activities="timelineActivities"
                                :rangeKey="`${dateRange.start}|${dateRange.end}`" />

                            <!-- Activity Distribution by Application -->
                            <div
                                v-if="groupedByApp.length > 0"
                                class="flex flex-col rounded-lg border border-card-border min-w-0"
                                data-testid="statistics-apps">
                                <h3 class="font-semibold text-text-primary text-sm px-3 pt-3 pb-2">
                                    Applications
                                </h3>
                                <!-- Transparent borders keep the rows on the same 49px grid as the History rows -->
                                <Accordion type="multiple" class="border-t border-transparent">
                                    <StatisticsCard
                                        v-for="app in visibleApps"
                                        :key="app.appName"
                                        :app="app"
                                        :icon="appIcons[app.appName] || null"
                                        :barValue="appBarValue(app.totalSeconds)"
                                        :barColor="appColors[app.appName]"
                                        compact />
                                </Accordion>
                                <Pagination
                                    v-model:page="appsPage"
                                    :total="groupedByApp.length"
                                    :itemsPerPage="APPS_PAGE_SIZE"
                                    class="mt-auto"
                                    data-testid="statistics-apps-pagination" />
                            </div>
                        </div>
                    </template>
                </div>
            </div>
        </template>
    </div>

    <!-- Delete Window Activities in Range Confirmation Modal -->
    <Modal
        :show="showDeleteRangeModal"
        :maxWidth="'2xl'"
        :closeable="!isDeletingRange"
        @close="showDeleteRangeModal = false">
        <div class="px-6 py-4">
            <div class="text-lg font-medium text-text-primary mb-4" role="heading">
                Delete Window Activities
            </div>

            <div class="text-sm text-muted-foreground space-y-3">
                <p>
                    Are you sure you want to delete all window activities in the selected date
                    range? This will permanently remove activity data from
                    <strong>{{ dayjs(start).format('MMM D, YYYY') }}</strong> to
                    <strong>{{ dayjs(end).format('MMM D, YYYY') }}</strong
                    >.
                </p>
                <p class="text-red-500 font-medium">This action cannot be undone.</p>
            </div>
        </div>

        <div
            class="flex flex-row justify-end px-6 py-4 border-t space-x-2 border-card-background-separator bg-default-background rounded-b-2xl text-end">
            <SecondaryButton :disabled="isDeletingRange" @click="showDeleteRangeModal = false"
                >Cancel</SecondaryButton
            >
            <PrimaryButton
                :disabled="isDeletingRange"
                class="bg-red-600 hover:bg-red-700"
                @click="confirmDeleteRange">
                <div class="flex items-center">
                    <LoadingSpinner v-if="isDeletingRange"></LoadingSpinner>
                    <span>{{ isDeletingRange ? 'Deleting...' : 'Delete' }}</span>
                </div>
            </PrimaryButton>
        </div>
    </Modal>
</template>
