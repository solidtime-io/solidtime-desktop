import { computed, ref, watch, type Ref } from 'vue'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/vue-query'
import { apiClient } from './api.ts'
import { currentMembershipId, useMyMemberships } from './myMemberships.ts'
import { activityTrackingEnabled } from './settings.ts'
import { dayjs } from './dayjs.ts'
import type { RuleSuggestion } from '../../../preload/interface'
import type { CalendarSuggestion } from '@solidtime/ui'

export const RULE_SUGGESTIONS_QUERY_KEY = 'ruleSuggestions'

/**
 * Suggestions can start before or end after the visible range; time entries
 * this far outside it are loaded too so they still hide overlapping time.
 */
const ENTRY_PADDING_HOURS = 6
const REFRESH_INTERVAL_MS = 60 * 1000

export function invalidateRuleSuggestions(queryClient: QueryClient) {
    return queryClient.invalidateQueries({ queryKey: [RULE_SUGGESTIONS_QUERY_KEY] })
}

/**
 * Time entry suggestions from the user's activity rules for a date range.
 * Suggestions are computed locally in the main process; only accepting one
 * sends data (the resulting time entry) to the server.
 */
export function useRuleSuggestions(range: Ref<{ start: string; end: string }>) {
    const queryClient = useQueryClient()
    const { currentOrganizationId } = useMyMemberships()

    const enabled = computed(() => !!currentOrganizationId.value && !!currentMembershipId.value)

    const paddedRange = computed(() => ({
        start: dayjs(range.value.start).subtract(ENTRY_PADDING_HOURS, 'hours').utc().format(),
        end: dayjs(range.value.end).add(ENTRY_PADDING_HOURS, 'hours').utc().format(),
    }))

    // Lives under ['timeEntries', org] so every time entry mutation refreshes it
    const entriesQuery = useQuery({
        queryKey: computed(() => [
            'timeEntries',
            currentOrganizationId.value,
            RULE_SUGGESTIONS_QUERY_KEY,
            paddedRange.value,
        ]),
        enabled,
        queryFn: () =>
            apiClient.value.getTimeEntries({
                params: { organization: currentOrganizationId.value! },
                queries: {
                    start: paddedRange.value.start,
                    end: paddedRange.value.end,
                    member_id: currentMembershipId.value || undefined,
                },
            }),
    })

    const timeEntries = computed(() =>
        (entriesQuery.data.value?.data ?? []).map((entry) => ({
            start: entry.start,
            end: entry.end,
        }))
    )

    const suggestionsQuery = useQuery({
        queryKey: computed(() => [
            RULE_SUGGESTIONS_QUERY_KEY,
            currentOrganizationId.value,
            range.value,
            timeEntries.value,
        ]),
        enabled: computed(() => enabled.value && !!entriesQuery.data.value),
        refetchInterval: computed(() =>
            activityTrackingEnabled.value ? REFRESH_INTERVAL_MS : false
        ),
        placeholderData: (previous) => previous,
        queryFn: async () => {
            const response = await window.electronAPI.getRuleSuggestions({
                start: dayjs(range.value.start).utc().format(),
                end: dayjs(range.value.end).utc().format(),
                organizationId: currentOrganizationId.value!,
                timeEntries: timeEntries.value,
            })
            if (!response.success) throw new Error(response.error)
            return response.data
        },
    })

    // Suggestions being added or dismissed stay hidden until a refetch drops them,
    // so they disappear at once and can't be added twice
    const hiddenIds = ref(new Set<string>())
    watch(
        () => suggestionsQuery.data.value,
        (data) => {
            const present = new Set((data ?? []).map((suggestion) => suggestion.id))
            const stillHidden = [...hiddenIds.value].filter((id) => present.has(id))
            if (stillHidden.length !== hiddenIds.value.size) hiddenIds.value = new Set(stillHidden)
        }
    )

    function hide(id: string): boolean {
        if (hiddenIds.value.has(id)) return false
        hiddenIds.value = new Set(hiddenIds.value).add(id)
        return true
    }

    function unhide(id: string) {
        const next = new Set(hiddenIds.value)
        next.delete(id)
        hiddenIds.value = next
    }

    const suggestions = computed<RuleSuggestion[]>(() =>
        (suggestionsQuery.data.value ?? []).filter(
            (suggestion) => !hiddenIds.value.has(suggestion.id)
        )
    )

    async function accept(
        suggestion: RuleSuggestion,
        overrides: Partial<
            Pick<RuleSuggestion, 'description' | 'projectId' | 'taskId' | 'billable'>
        > & { tags?: string[] } = {}
    ) {
        if (!currentOrganizationId.value || !currentMembershipId.value) {
            throw new Error('No organization or member selected')
        }
        // Already being added or dismissed
        if (!hide(suggestion.id)) return
        const merged = { ...suggestion, ...overrides }
        try {
            const end = suggestion.ongoing ? await ongoingEnd(suggestion) : dayjs(suggestion.end)
            await apiClient.value.createTimeEntry(
                {
                    member_id: currentMembershipId.value,
                    project_id: merged.projectId,
                    task_id: merged.projectId ? merged.taskId : null,
                    // Suggestion times include milliseconds, which the API rejects
                    start: dayjs(suggestion.start).utc().format(),
                    end: end.utc().format(),
                    description: merged.description || null,
                    billable: merged.billable,
                    type: 'work',
                    tags: overrides.tags?.length ? overrides.tags : null,
                },
                { params: { organization: currentOrganizationId.value } }
            )
        } catch (error) {
            unhide(suggestion.id)
            throw error
        }
        await queryClient.invalidateQueries({
            queryKey: ['timeEntries', currentOrganizationId.value],
        })
    }

    // An ongoing block is accepted up to now, not its last snapshot, but stops at any
    // entry started since (like a timer started after the suggestions last refreshed)
    async function ongoingEnd(suggestion: RuleSuggestion) {
        const { data } = await entriesQuery.refetch()
        const start = dayjs(suggestion.start)
        let end = dayjs()
        for (const entry of data?.data ?? []) {
            const entryStart = dayjs(entry.start)
            if (entryStart.isAfter(start) && entryStart.isBefore(end)) end = entryStart
        }
        return end
    }

    async function dismiss(suggestion: RuleSuggestion) {
        if (!hide(suggestion.id)) return
        const response = await window.electronAPI.dismissRuleSuggestion({
            ruleId: suggestion.ruleId,
            start: suggestion.start,
            end: suggestion.end,
        })
        if (!response.success) {
            unhide(suggestion.id)
            throw new Error(response.error)
        }
        await invalidateRuleSuggestions(queryClient)
    }

    return {
        suggestions,
        isLoading: computed(() => suggestionsQuery.isLoading.value),
        accept,
        dismiss,
    }
}

/** A rule suggestion as the calendar and time entry list show it. */
export function toCalendarSuggestion(
    suggestion: RuleSuggestion,
    projects: { id: string; name: string; color: string }[] | undefined
): CalendarSuggestion {
    const project = projects?.find((candidate) => candidate.id === suggestion.projectId)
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
        hint: suggestion.evidence.join(' · ') || null,
    }
}
