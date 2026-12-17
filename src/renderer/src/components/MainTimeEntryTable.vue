<script setup lang="ts">
import { useInfiniteQuery, useQueryClient } from '@tanstack/vue-query'
import { type Component, computed, onActivated, onMounted, ref, watch, watchEffect } from 'vue'

import {
    TimeEntryGroupedTable,
    TimeTrackerControls,
    TimeTrackerRunningInDifferentOrganizationOverlay,
    TimeEntryMassActionRow,
    TimeEntryCreateModal,
    TimeTrackerMoreOptionsDropdown,
} from '@solidtime/ui'
import {
    emptyTimeEntry,
    getLastWorkTimeEntry,
    queryKeys,
    useClientsQuery,
    useCurrentTimeEntrySync,
    useCurrentTimeEntryUpdateMutation,
    useProjectsQuery,
    useTagsQuery,
    useTasksQuery,
    useTimer,
    useTimeEntriesDeleteMutation,
    useTimeEntriesUpdateMutation,
    useTimeEntryDeleteMutation,
    useTimeEntryUpdateMutation,
} from '@solidtime/composables'
import { getTimeEntriesPage } from '../utils/timeEntries.ts'
import { useProjectCreateMutation } from '../utils/projects.ts'
import type {
    CreateClientBody,
    CreateProjectBody,
    CreateTimeEntryBody,
    Project,
    Tag,
    TimeEntry,
    UpdateMultipleTimeEntriesChangeset,
} from '@solidtime/api'
import { useTagCreateMutation } from '../utils/tags.ts'
import { LoadingSpinner } from '@solidtime/ui'

import { useLiveTimer } from '../utils/liveTimer.ts'
import { ClockIcon } from '@heroicons/vue/20/solid'
import { CardTitle } from '@solidtime/ui'
import { useElementVisibility } from '@vueuse/core'
import {
    currentMembershipId,
    selectOrganization,
    useMyMemberships,
} from '../utils/myMemberships.ts'
import { useClientCreateMutation } from '../utils/clients.ts'
import { dayjs } from '../utils/dayjs.ts'
import { fromError } from 'zod-validation-error'
import { apiClient } from '../utils/api'
import { updateTrayState } from '../utils/tray'
import { isTrayTimerActivated } from '../utils/settings'
import { groupSimilarTimeEntriesSetting } from '../utils/timeEntryGrouping.ts'
import { useBreaksEnabled } from '../utils/organization.ts'
import { useRouter } from 'vue-router'
import { useStorage } from '@vueuse/core'
import type { CalendarSuggestion } from '@solidtime/ui'
import { useActivityPeriods, type ActivityPeriodRange } from '../utils/activityPeriods.ts'
import type { Dayjs } from 'dayjs'
import {
    invalidateRuleSuggestions,
    toCalendarSuggestion,
    useRuleSuggestions,
} from '../utils/ruleSuggestions.ts'

// Same as the ui package's TimeTrackerMode, which is not exported from its index
type TimeTrackerMode = 'project' | 'simple'

const { currentOrganizationId, currentMembership } = useMyMemberships()
const currentOrganizationLoaded = computed(() => !!currentOrganizationId.value)

const { liveTimer, startLiveTimer, stopLiveTimer } = useLiveTimer()

// Use the timer composable for shared timer logic
const {
    currentTimeEntry,
    lastTimeEntry,
    isActive,
    isOnBreak,
    stopTimer,
    startTimer,
    startBreak,
    resumeWorkAfterBreak,
    timeEntryCreate,
} = useTimer()

const breaksEnabled = useBreaksEnabled()

const lastWorkTimeEntry = computed(() => getLastWorkTimeEntry(timeEntries.value ?? []))
const canResumeAfterBreak = computed(() => lastWorkTimeEntry.value !== null)

async function resumePreviousWorkAfterBreak() {
    const timeEntry = lastWorkTimeEntry.value
    if (!timeEntry) {
        return
    }
    await resumeWorkAfterBreak(timeEntry)
}

const timeTrackerMode = useStorage<TimeTrackerMode>('solidtime/time-tracker-mode', 'project')

function toggleTimeTrackerMode() {
    timeTrackerMode.value = timeTrackerMode.value === 'simple' ? 'project' : 'simple'
}

const selectedTimeEntries = ref([] as TimeEntry[])

watch(currentOrganizationId, () => {
    selectedTimeEntries.value = []
})

const {
    data: timeEntriesInfiniteData,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
} = useInfiniteQuery({
    // The shared list key, the only list a stopped timer is inserted into
    queryKey: computed(() => queryKeys.timeEntryList(currentOrganizationId.value)),
    queryFn: ({ pageParam }) =>
        getTimeEntriesPage(currentOrganizationId.value, currentMembershipId.value, pageParam),
    getNextPageParam: (lastPage) => {
        if (lastPage?.data && lastPage.data.length > 0) {
            const lastTimeEntry = lastPage.data[lastPage.data.length - 1]
            return lastTimeEntry.start
        }
        return undefined
    },
    enabled: currentOrganizationLoaded,
    initialPageParam: undefined as string | undefined,
})

const timeEntries = computed(() => {
    if (!timeEntriesInfiniteData.value) return undefined
    return timeEntriesInfiniteData.value.pages.flatMap((page) => page.data)
})

// Keeps the running timer in sync with the server, e.g. when it was started or
// stopped in another app
useCurrentTimeEntrySync()

// Only work entries qualify — continuing or resuming from the widget/tray must never restart a break
watch(timeEntries, () => {
    const lastWork = getLastWorkTimeEntry(timeEntries.value ?? [])
    if (lastWork) {
        lastTimeEntry.value = { ...lastWork }
    }
})

// All pages, so organizations with many projects or tasks see all of them. The
// lists stay undefined until loaded, so the table waits for project names.
const { data: projectsResponse } = useProjectsQuery()
const projects = computed(() => projectsResponse.value?.data)
const { data: clientsResponse } = useClientsQuery()
const clients = computed(() => clientsResponse.value?.data ?? [])
const { data: tasksResponse } = useTasksQuery()
const tasks = computed(() => tasksResponse.value?.data)
const { data: tagsResponse } = useTagsQuery()
const tags = computed(() => tagsResponse.value?.data)

// Activity rule suggestions of the last week, shown at the top of their day
const SUGGESTION_DAYS = 7
const suggestionRange = computed(() => ({
    start: dayjs()
        .subtract(SUGGESTION_DAYS - 1, 'days')
        .startOf('day')
        .utc()
        .format(),
    end: dayjs().endOf('day').utc().format(),
}))
const {
    suggestions: ruleSuggestions,
    accept: acceptRuleSuggestion,
    dismiss: dismissRuleSuggestion,
} = useRuleSuggestions(suggestionRange)
const listSuggestions = computed(() =>
    ruleSuggestions.value.map((suggestion) => toCalendarSuggestion(suggestion, projects.value))
)

// The time view stays mounted in the background; catch up on new activity and rule changes
const suggestionQueryClient = useQueryClient()
onActivated(() => invalidateRuleSuggestions(suggestionQueryClient))

// Recorded activity for the day calendar in the suggestions modal
const suggestionCalendarRange = ref<ActivityPeriodRange | null>(null)
const suggestionActivityPeriods = useActivityPeriods(suggestionCalendarRange)
function onSuggestionDatesChange(payload: { start: Dayjs; end: Dayjs; slotMinutes: number }) {
    suggestionCalendarRange.value = {
        start: payload.start.toISOString(),
        end: payload.end.toISOString(),
        slotMinutes: payload.slotMinutes,
    }
}

const suggestionError = ref<string | null>(null)
async function onSuggestion(action: 'add' | 'dismiss', listSuggestion: CalendarSuggestion) {
    const suggestion = ruleSuggestions.value.find((candidate) => candidate.id === listSuggestion.id)
    if (!suggestion) return
    suggestionError.value = null
    try {
        await (action === 'add'
            ? // The list's modal lets description, project, tags and billable be edited before adding
              acceptRuleSuggestion(suggestion, {
                  description: listSuggestion.description,
                  projectId: listSuggestion.projectId ?? null,
                  taskId: listSuggestion.taskId ?? null,
                  billable: listSuggestion.billable,
                  tags: listSuggestion.tags,
              })
            : dismissRuleSuggestion(suggestion))
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        suggestionError.value = `Couldn't ${action} the suggestion: ${reason}`
    }
}

const currentTimeEntryUpdateMutation = useCurrentTimeEntryUpdateMutation()
const timeEntriesUpdate = useTimeEntriesUpdateMutation()
const timeEntriesDelete = useTimeEntriesDeleteMutation()
const timeEntryUpdate = useTimeEntryUpdateMutation()
const timeEntryDelete = useTimeEntryDeleteMutation()
const tagCreate = useTagCreateMutation()

function createTimeEntry(timeEntry: Omit<CreateTimeEntryBody, 'member_id'>) {
    const updatedTimeEntry = {
        ...timeEntry,
        member_id: currentMembershipId.value,
    } as CreateTimeEntryBody
    timeEntryCreate.mutate(updatedTimeEntry)
}

async function createManualTimeEntry(timeEntry: Omit<CreateTimeEntryBody, 'member_id'>) {
    const updatedTimeEntry = {
        ...timeEntry,
        member_id: currentMembershipId.value,
    } as CreateTimeEntryBody
    await timeEntryCreate.mutateAsync(updatedTimeEntry)
}

// Emitted by the range selector when a finished start-end range is entered with no timer running
async function createTimeEntryFromCurrentEntry() {
    const { start, end, description, project_id, task_id, billable, tags } = currentTimeEntry.value
    await createManualTimeEntry({ start, end, description, project_id, task_id, billable, tags })
    currentTimeEntry.value = { ...emptyTimeEntry }
}

const router = useRouter()

// Navigate the calendar to a break's day so its placement can be fixed there.
function goToCalendarDay(date: string) {
    router.push({ path: '/calendar', query: { date } })
}

async function createTag(newTagName: string): Promise<Tag | undefined> {
    const { data, mutateAsync } = tagCreate
    await mutateAsync({ name: newTagName })
    if (data.value !== undefined) {
        return data.value.data
    }
    return undefined
}

// Deep: TimeTrackerControls edits fields (e.g. the start time) in place,
// and the tray must pick those up too
watch(
    currentTimeEntry,
    () => {
        updateTrayState({ ...currentTimeEntry.value })
    },
    { deep: true }
)

watch(isTrayTimerActivated, () => {
    updateTrayState({ ...currentTimeEntry.value })
})

// Watch for active state changes and manage live timer
watchEffect(() => {
    if (isActive.value) {
        startLiveTimer()
    } else {
        stopLiveTimer()
    }
})

onMounted(async () => {
    liveTimer.value = dayjs().utc()
})

function updateCurrentTimeEntry() {
    if (currentTimeEntry.value?.id) {
        currentTimeEntryUpdateMutation.mutate(currentTimeEntry.value)
    }
}

function discardTimer() {
    // If there's an active timer with an ID, delete it from the backend
    if (currentTimeEntry.value?.id && currentTimeEntry.value.id !== '') {
        timeEntryDelete.mutate(currentTimeEntry.value)
    }
    currentTimeEntry.value = { ...emptyTimeEntry }
    stopLiveTimer()
}

const projectCreateMutation = useProjectCreateMutation()

async function createProject(project: CreateProjectBody): Promise<Project | undefined> {
    // validate createProjectBody
    try {
        const currentMethod = apiClient.value.api.find(
            (endpoint) => endpoint.alias === 'createProject'
        )
        const currentSchema = currentMethod?.parameters.find(
            (parameter) => parameter.type === 'Body'
        )?.schema
        if (currentSchema) {
            currentSchema.parse(project)
        }
    } catch (err) {
        const validationError = fromError(err)
        // the error is now readable by the user
        // you may print it to console
        console.log(validationError.toString())
    }
    const response = await projectCreateMutation.mutateAsync(project)
    return response['data']
}

const clientCreateMutation = useClientCreateMutation()

async function createClient(client: CreateClientBody) {
    const response = await clientCreateMutation.mutateAsync(client)
    return response['data']
}

function switchOrganization() {
    selectOrganization(currentTimeEntry.value.organization_id)
}

function deleteSelected() {
    timeEntriesDelete.mutate(selectedTimeEntries.value)
    selectedTimeEntries.value = []
}

async function clearSelectionAndState() {
    selectedTimeEntries.value = []
}

// TODO: Fix me
const currency = 'EUR'
const organizationBillableRate = computed(
    () => (currentMembership.value?.organization?.billable_rate as number | null) ?? null
)

const canCreateProjects = computed(() => {
    if (currentMembership.value) {
        return (
            currentMembership.value?.role === 'admin' ||
            currentMembership.value?.role === 'owner' ||
            currentMembership.value?.role === 'manager'
        )
    }
    return false
})

const showManualTimeEntryModal = ref(false)

// Infinite scroll
const loadMoreContainer = ref<HTMLDivElement | null>(null)
const isLoadMoreVisible = useElementVisibility(loadMoreContainer)

watch(isLoadMoreVisible, async (isVisible) => {
    if (isVisible && hasNextPage.value && !isFetchingNextPage.value) {
        await fetchNextPage()
    }
})
</script>

<template>
    <div class="h-[calc(100vh-44px)]">
        <div
            v-if="timeEntries && projects && tasks && tags && clients"
            class="flex flex-col h-full">
            <div class="flex bg-primary border-b border-border-primary">
                <div class="pl-4 pb-4 pt-4 z-10 w-full top-0 left-0">
                    <CardTitle title="Time Tracker" :icon="ClockIcon as Component"></CardTitle>
                    <div class="relative pt-1.5">
                        <TimeTrackerRunningInDifferentOrganizationOverlay
                            v-if="
                                currentTimeEntry.organization_id &&
                                currentTimeEntry.organization_id !== currentOrganizationId
                            "
                            @switch-organization="
                                switchOrganization
                            "></TimeTrackerRunningInDifferentOrganizationOverlay>
                        <TimeTrackerControls
                            v-model:currentTimeEntry="currentTimeEntry"
                            v-model:liveTimer="liveTimer"
                            :tags
                            :enableEstimatedTime="false"
                            :canCreateProject="canCreateProjects"
                            :createProject
                            :createClient
                            :tasks
                            :clients
                            :projects
                            :createTag
                            :isActive
                            :isOnBreak
                            :breaksEnabled
                            :canResumeAfterBreak
                            :resumeDescription="lastWorkTimeEntry?.description ?? null"
                            :timeTrackerMode
                            :currency
                            :organizationBillableRate
                            :timeEntries="timeEntries"
                            @start-live-timer="startLiveTimer"
                            @stop-live-timer="stopLiveTimer"
                            @start-timer="startTimer"
                            @stop-timer="stopTimer"
                            @start-break="startBreak"
                            @resume-after-break="resumePreviousWorkAfterBreak"
                            @create-time-entry="createTimeEntryFromCurrentEntry"
                            @update-time-entry="updateCurrentTimeEntry"></TimeTrackerControls>
                    </div>
                </div>
                <div class="flex justify-center items-center pt-9 group pr-4">
                    <TimeTrackerMoreOptionsDropdown
                        :hasActiveTimer="isActive"
                        :timeTrackerMode
                        :breaksEnabled
                        :isOnBreak
                        @manual-entry="showManualTimeEntryModal = true"
                        @start-break="startBreak"
                        @toggle-time-tracker-mode="toggleTimeTrackerMode"
                        @discard="discardTimer" />
                    <TimeEntryCreateModal
                        v-model:show="showManualTimeEntryModal"
                        :enableEstimatedTime="false"
                        :currency
                        :organizationBillableRate
                        :canCreateProject="canCreateProjects"
                        :createProject="createProject"
                        :createClient="createClient"
                        :createTag="createTag"
                        :createTimeEntry="createManualTimeEntry"
                        :projects
                        :tasks
                        :tags
                        :clients></TimeEntryCreateModal>
                </div>
            </div>
            <div class="overflow-y-scroll w-full flex-1">
                <TimeEntryMassActionRow
                    :selectedTimeEntries
                    :deleteSelected
                    :allSelected="selectedTimeEntries.length === timeEntries.length"
                    :tasks
                    :tags
                    :currency
                    :organizationBillableRate
                    :enableEstimatedTime="false"
                    :canCreateProject="canCreateProjects"
                    :projects
                    :clients
                    :updateTimeEntries="
                        async (args: UpdateMultipleTimeEntriesChangeset) => {
                            await timeEntriesUpdate.mutateAsync({
                                ids: selectedTimeEntries.map((timeEntry) => timeEntry.id),
                                changes: args,
                            })
                        }
                    "
                    :createProject
                    :createClient
                    :createTag
                    @submit="clearSelectionAndState"
                    @select-all="selectedTimeEntries = [...timeEntries]"
                    @unselect-all="selectedTimeEntries = []"></TimeEntryMassActionRow>
                <div
                    v-if="suggestionError"
                    role="alert"
                    class="px-4 py-1.5 text-xs text-red-600 dark:text-red-400">
                    {{ suggestionError }}
                </div>
                <TimeEntryGroupedTable
                    v-if="timeEntries && projects && tasks && tags && clients"
                    v-model:selected="selectedTimeEntries"
                    :projects
                    :tasks
                    :tags
                    :clients
                    :createProject
                    :createClient
                    :currency="currency"
                    :organizationBillableRate
                    :enableEstimatedTime="false"
                    :canCreateProject="canCreateProjects"
                    :updateTimeEntry="
                        (arg: TimeEntry) => {
                            timeEntryUpdate.mutate(arg)
                        }
                    "
                    :updateTimeEntries="
                        (ids: string[], changes: Partial<TimeEntry>) =>
                            timeEntriesUpdate.mutate({ ids: ids, changes: changes })
                    "
                    :deleteTimeEntries="
                        (args: TimeEntry[]) =>
                            args.forEach((timeEntry: TimeEntry) =>
                                timeEntryDelete.mutate(timeEntry)
                            )
                    "
                    :createTimeEntry="createTimeEntry"
                    :createTag
                    :fixInCalendar="goToCalendarDay"
                    :groupSimilarTimeEntries="groupSimilarTimeEntriesSetting"
                    :timeEntries="timeEntries"
                    :suggestions="listSuggestions"
                    :suggestionActivityPeriods="suggestionActivityPeriods"
                    @suggestion-dates-change="onSuggestionDatesChange"
                    @accept-suggestion="onSuggestion('add', $event)"
                    @dismiss-suggestion="onSuggestion('dismiss', $event)">
                </TimeEntryGroupedTable>
                <div v-if="timeEntries && timeEntries.length === 0" class="text-center pt-12">
                    <ClockIcon class="w-8 text-icon-default inline pb-2"></ClockIcon>
                    <h3 class="text-text-primary font-semibold">No time entries found</h3>
                    <p class="pb-5 text-muted-foreground">Create your first time entry now!</p>
                </div>
                <div ref="loadMoreContainer">
                    <div
                        v-if="isFetchingNextPage"
                        class="flex justify-center items-center py-5 text-text-primary font-medium">
                        <LoadingSpinner class="ml-0 mr-0"></LoadingSpinner>
                        <span class="ml-2"> Loading more time entries... </span>
                    </div>
                    <div
                        v-else-if="!hasNextPage && timeEntries && timeEntries.length > 0"
                        class="flex justify-center items-center py-5 text-muted-foreground font-medium">
                        All time entries are loaded!
                    </div>
                </div>
            </div>
        </div>
        <div v-else class="flex items-center justify-center h-full">
            <div class="flex flex-col items-center">
                <LoadingSpinner class="ml-0 mr-0"></LoadingSpinner>
                <span class="py-3 font-medium text-sm text-muted-foreground text-center"
                    >Fetching data</span
                >
            </div>
        </div>
    </div>
</template>

<style scoped></style>
