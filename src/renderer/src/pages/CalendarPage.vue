<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { computed, onActivated, ref } from 'vue'
import { TimeEntryCalendar, LoadingSpinner } from '@solidtime/ui'
import { getAllProjects, useProjectCreateMutation } from '../utils/projects.ts'
import { getAllTasks } from '../utils/tasks.ts'
import { getAllTags, useTagCreateMutation } from '../utils/tags.ts'
import { getAllClients, useClientCreateMutation } from '../utils/clients.ts'
import { currentMembershipId, useMyMemberships } from '../utils/myMemberships.ts'
import { dayjs } from '../utils/dayjs.ts'
import { useRoute } from 'vue-router'
import type { Dayjs } from 'dayjs'
import { apiClient } from '../utils/api'
import type {
    CreateClientBody,
    CreateProjectBody,
    CreateTagBody,
    Project,
    Client,
    Tag,
    TimeEntry,
    TimeEntryResponse,
} from '@solidtime/api'
import type { ActivityPeriod, CalendarSuggestion } from '@solidtime/ui'
import { useAppIcons } from '../utils/appIcons.ts'
import { useRuleSuggestions } from '../utils/ruleSuggestions.ts'
import { activityTrackingEnabled } from '../utils/settings.ts'
import ActivityRulesSection from '../components/ActivityRulesSection.vue'
import { prefillFromActivity } from '../utils/activityRuleEditor.ts'

const { currentOrganizationId, currentMembership } = useMyMemberships()
const currentOrganizationLoaded = computed(() => !!currentOrganizationId.value)

// Deep link (e.g. "Fix in calendar") opening a specific day. The page is
// kept alive, so :key re-mounts the calendar when the date changes.
const route = useRoute()
const initialDate = computed(() => (route.query.date as string | undefined) ?? null)

const calendarStart = ref<Dayjs | undefined>(undefined)
const calendarEnd = ref<Dayjs | undefined>(undefined)

const enableCalendarQuery = computed(() => {
    return !!currentOrganizationId.value && !!calendarStart.value && !!calendarEnd.value
})

// Activity rule suggestions for the visible range (today until the calendar reports it)
const suggestionRange = computed(() => ({
    start: (calendarStart.value ?? dayjs().startOf('day')).utc().format(),
    end: (calendarEnd.value ?? dayjs().endOf('day')).utc().format(),
}))
const {
    suggestions: ruleSuggestions,
    accept: acceptRuleSuggestion,
    dismiss: dismissRuleSuggestion,
} = useRuleSuggestions(suggestionRange)

const calendarSuggestions = computed<CalendarSuggestion[]>(() =>
    ruleSuggestions.value.map((suggestion) => {
        const project = projects.value.find((candidate) => candidate.id === suggestion.projectId)
        return {
            id: suggestion.id,
            start: suggestion.start,
            end: suggestion.end,
            description: suggestion.description,
            projectName: project?.name ?? null,
            projectColor: project?.color ?? null,
            projectId: suggestion.projectId,
            taskId: suggestion.taskId,
            billable: suggestion.billable,
            hint: suggestion.evidence.length
                ? `${suggestion.ruleName}: ${suggestion.evidence.join(' · ')}`
                : suggestion.ruleName,
        }
    })
)

function findRuleSuggestion(calendarSuggestion: CalendarSuggestion) {
    return ruleSuggestions.value.find((suggestion) => suggestion.id === calendarSuggestion.id)
}

// Shown above the calendar when adding or dismissing a suggestion fails
const suggestionError = ref<string | null>(null)
let suggestionErrorTimer: ReturnType<typeof setTimeout> | undefined
function showSuggestionError(action: string, error: unknown) {
    const reason = error instanceof Error ? error.message : String(error)
    suggestionError.value = `Couldn't ${action} the suggestion: ${reason}`
    clearTimeout(suggestionErrorTimer)
    suggestionErrorTimer = setTimeout(() => (suggestionError.value = null), 8000)
}

async function onAcceptSuggestion(calendarSuggestion: CalendarSuggestion) {
    const suggestion = findRuleSuggestion(calendarSuggestion)
    if (!suggestion) return
    try {
        await acceptRuleSuggestion(suggestion)
    } catch (error) {
        showSuggestionError('add', error)
    }
}

async function onDismissSuggestion(calendarSuggestion: CalendarSuggestion) {
    const suggestion = findRuleSuggestion(calendarSuggestion)
    if (!suggestion) return
    try {
        await dismissRuleSuggestion(suggestion)
    } catch (error) {
        showSuggestionError('dismiss', error)
    }
}

// Right-click on activity → "Create rule for ...": opens the rule editor prefilled
const ruleEditor = ref<InstanceType<typeof ActivityRulesSection> | null>(null)
function onCreateActivityRule(activity: { appName: string }) {
    ruleEditor.value?.openEditor(null, prefillFromActivity(activity))
}

// Calculate expanded date range to include previous and next periods
const expandedDateRange = computed(() => {
    if (!calendarStart.value || !calendarEnd.value) {
        return { start: null, end: null }
    }

    const duration = dayjs(calendarEnd.value).diff(dayjs(calendarStart.value), 'milliseconds')

    // Calculate previous period
    const previousStart = dayjs(calendarStart.value).subtract(duration, 'milliseconds')
    // Calculate next period
    const nextEnd = dayjs(calendarEnd.value).add(duration, 'milliseconds')

    // Format as UTC
    const formattedStart = previousStart.utc().format()
    const formattedEnd = nextEnd.utc().format()

    return {
        start: formattedStart,
        end: formattedEnd,
    }
})

const { data: timeEntryResponse, isLoading: timeEntriesLoading } = useQuery<TimeEntryResponse>({
    queryKey: computed(() => [
        'timeEntries',
        currentOrganizationId.value,
        'calendar',
        {
            start: expandedDateRange.value.start,
            end: expandedDateRange.value.end,
        },
    ]),
    enabled: enableCalendarQuery,
    placeholderData: (previousData) => previousData,
    queryFn: async () => {
        if (!currentOrganizationId.value) {
            throw new Error('No organization selected')
        }
        const result = await apiClient.value.getTimeEntries({
            params: {
                organization: currentOrganizationId.value,
            },
            queries: {
                start: expandedDateRange.value.start!,
                end: expandedDateRange.value.end!,
                member_id: currentMembershipId.value || undefined,
            },
        })
        return result
    },
})

const currentTimeEntries = computed(() => {
    return timeEntryResponse?.value?.data || []
})

const { data: projectsResponse } = useQuery({
    queryKey: ['projects', currentOrganizationId],
    queryFn: () => getAllProjects(currentOrganizationId.value),
    enabled: currentOrganizationLoaded,
})
const projects = computed(() => projectsResponse.value?.data ?? [])

const { data: tasksResponse } = useQuery({
    queryKey: ['tasks', currentOrganizationId],
    queryFn: () => getAllTasks(currentOrganizationId.value),
    enabled: currentOrganizationLoaded,
})
const tasks = computed(() => tasksResponse.value?.data ?? [])

const { data: tagsResponse } = useQuery({
    queryKey: ['tags', currentOrganizationId],
    queryFn: () => getAllTags(currentOrganizationId.value),
    enabled: currentOrganizationLoaded,
})
const tags = computed(() => tagsResponse.value?.data ?? [])

const { data: clientsResponse } = useQuery({
    queryKey: ['clients', currentOrganizationId],
    queryFn: () => getAllClients(currentOrganizationId.value),
    enabled: currentOrganizationLoaded,
})
const clients = computed(() => clientsResponse.value?.data ?? [])

const queryClient = useQueryClient()

onActivated(() => {
    queryClient.invalidateQueries({
        queryKey: ['timeEntries', currentOrganizationId.value, 'calendar'],
    })
})

async function createTimeEntry(entry: Omit<TimeEntry, 'id' | 'organization_id' | 'user_id'>) {
    if (!currentOrganizationId.value || !currentMembershipId.value) {
        throw new Error('No organization or member selected')
    }
    await apiClient.value.createTimeEntry(
        {
            member_id: currentMembershipId.value,
            project_id: (entry.project_id as string | null) ?? null,
            task_id: (entry.task_id as string | null) ?? null,
            start: entry.start as string,
            end: (entry.end as string | null) ?? null,
            description: (entry.description as string | null) ?? null,
            billable: entry.billable as boolean,
            type: (entry.type as 'work' | 'break' | undefined) ?? 'work',
            tags: (entry.tags as string[] | null) ?? null,
        },
        {
            params: { organization: currentOrganizationId.value },
        }
    )
    queryClient.invalidateQueries({ queryKey: ['timeEntries', currentOrganizationId.value] })
    queryClient.invalidateQueries({ queryKey: ['currentTimeEntry'] })
}

async function updateTimeEntry(entry: TimeEntry) {
    if (!currentOrganizationId.value) {
        throw new Error('No organization selected')
    }
    await apiClient.value.updateTimeEntry(
        {
            member_id: (entry.member_id as string) ?? undefined,
            project_id: (entry.project_id as string | null) ?? null,
            task_id: (entry.task_id as string | null) ?? null,
            start: entry.start as string,
            end: (entry.end as string | null) ?? null,
            description: (entry.description as string | null) ?? null,
            billable: entry.billable as boolean,
            type: (entry.type as 'work' | 'break' | undefined) ?? 'work',
            tags: (entry.tags as string[] | null) ?? null,
        },
        {
            params: {
                organization: currentOrganizationId.value,
                timeEntry: entry.id as string,
            },
        }
    )
    queryClient.invalidateQueries({ queryKey: ['timeEntries', currentOrganizationId.value] })
    queryClient.invalidateQueries({ queryKey: ['currentTimeEntry'] })
}

async function deleteTimeEntry(timeEntryId: string) {
    if (!currentOrganizationId.value) {
        throw new Error('No organization selected')
    }
    await apiClient.value.deleteTimeEntry(undefined, {
        params: {
            organization: currentOrganizationId.value,
            timeEntry: timeEntryId,
        },
    })
    queryClient.invalidateQueries({ queryKey: ['timeEntries', currentOrganizationId.value] })
    queryClient.invalidateQueries({ queryKey: ['currentTimeEntry'] })
}

const projectCreateMutation = useProjectCreateMutation()
async function createProject(project: CreateProjectBody): Promise<Project | undefined> {
    const result = await projectCreateMutation.mutateAsync(project)
    return result.data
}

const clientCreateMutation = useClientCreateMutation()
async function createClient(body: CreateClientBody): Promise<Client | undefined> {
    const result = await clientCreateMutation.mutateAsync(body)
    return result.data
}

const tagCreateMutation = useTagCreateMutation()
async function createTag(name: string): Promise<Tag | undefined> {
    const result = await tagCreateMutation.mutateAsync({ name } as CreateTagBody)
    return result.data
}

// Grid scale from the calendar settings; activity is grouped to match it
const slotMinutes = ref(readStoredSlotMinutes())

function readStoredSlotMinutes(): number {
    try {
        const settings = JSON.parse(localStorage.getItem('solidtime:calendar-settings') || '{}')
        if (settings.slotMinutes && settings.slotMinutes > 0) return settings.slotMinutes
    } catch {
        /* use default */
    }
    return 15
}

function onDatesChange({
    start,
    end,
    slotMinutes: newSlotMinutes,
}: {
    start: Dayjs
    end: Dayjs
    slotMinutes?: number
}) {
    calendarStart.value = start
    calendarEnd.value = end
    // Older UI packages don't send the grid scale; fall back to their stored settings
    slotMinutes.value = newSlotMinutes ?? readStoredSlotMinutes()
}

function onRefresh() {
    queryClient.invalidateQueries({
        queryKey: ['timeEntries', currentOrganizationId.value, 'calendar'],
    })
}

// Fetch activity periods from the database (using actual view range, not expanded)
const { data: activityPeriodsData } = useQuery<ActivityPeriod[]>({
    queryKey: computed(() => [
        'activityPeriods',
        {
            start: calendarStart.value?.toISOString(),
            end: calendarEnd.value?.toISOString(),
            slotMinutes: slotMinutes.value,
        },
    ]),
    staleTime: 0,
    enabled: enableCalendarQuery,
    // Keep the stripe in step with suggestions, which also refresh every minute
    refetchInterval: computed(() => (activityTrackingEnabled.value ? 60_000 : false)),
    placeholderData: (previousData) => previousData,
    queryFn: async () => {
        try {
            if (!calendarStart.value || !calendarEnd.value) {
                return []
            }

            const start = dayjs(calendarStart.value).utc().format()
            const end = dayjs(calendarEnd.value).utc().format()

            // Call the IPC handler to get activity periods from the database
            const result = await window.electron.ipcRenderer.invoke(
                'getActivityPeriods',
                start,
                end,
                slotMinutes.value
            )

            // Handle the new response format with success/data/error
            // Data is sent as JSON string to avoid Electron's slow structured clone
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

const activityPeriods = computed<ActivityPeriod[]>(() => {
    return activityPeriodsData.value || []
})

// Get unique app names from all activity periods for icon loading
const uniqueAppNamesInPeriods = computed(() => {
    const periods = activityPeriodsData.value || []
    const appNames = new Set<string>()

    periods.forEach((period) => {
        if (period.windowActivities) {
            period.windowActivities.forEach((activity) => {
                appNames.add(activity.appName)
            })
        }
    })

    return Array.from(appNames)
})

// Load app icons efficiently - icons will be used by TimeEntryCalendar
const { icons: activityIcons } = useAppIcons(uniqueAppNamesInPeriods)

// Enrich activity periods with icons (shallow merge to avoid deep nesting in cache)
const activityPeriodsWithIcons = computed<ActivityPeriod[]>(() => {
    const periods = activityPeriods.value
    const icons = activityIcons.value

    return periods.map((period) => ({
        ...period,
        windowActivities: period.windowActivities?.map((activity) => ({
            ...activity,
            icon: icons[activity.appName] || null,
        })),
    }))
})
</script>

<template>
    <div class="flex-1 h-full flex flex-col">
        <div v-if="!currentOrganizationLoaded" class="flex items-center justify-center h-full">
            <LoadingSpinner />
        </div>
        <template v-else>
            <div
                v-if="suggestionError"
                role="alert"
                class="mx-4 mt-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-200">
                {{ suggestionError }}
            </div>
            <TimeEntryCalendar
                :key="initialDate ?? 'calendar'"
                class="flex-1"
                :initialDate="initialDate"
                :timeEntries="currentTimeEntries"
                :projects="projects"
                :tasks="tasks"
                :clients="clients"
                :tags="tags"
                :activityPeriods="activityPeriodsWithIcons"
                :suggestions="calendarSuggestions"
                :enableActivityRules="true"
                :loading="timeEntriesLoading"
                :enableEstimatedTime="false"
                :currency="currentMembership?.organization?.currency || 'USD'"
                :organizationBillableRate="
                    (currentMembership?.organization?.billable_rate as number | null) ?? null
                "
                :canCreateProject="true"
                :createTimeEntry="createTimeEntry"
                :updateTimeEntry="updateTimeEntry"
                :deleteTimeEntry="deleteTimeEntry"
                :createClient="createClient"
                :createProject="createProject"
                :createTag="createTag"
                @dates-change="onDatesChange"
                @refresh="onRefresh"
                @accept-suggestion="onAcceptSuggestion"
                @dismiss-suggestion="onDismissSuggestion"
                @create-activity-rule="onCreateActivityRule" />
            <ActivityRulesSection ref="ruleEditor" editorOnly />
        </template>
    </div>
</template>
