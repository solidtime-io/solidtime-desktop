<script setup lang="ts">
import { AdjustmentsHorizontalIcon } from '@heroicons/vue/24/outline'
import {
    Accordion,
    AccordionContent,
    AccordionItem,
    AccordionTrigger,
    BillableIcon,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    PrimaryButton,
    SecondaryButton,
    Switch,
    LoadingSpinner,
    Modal,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    TextInput,
    TimeTrackerProjectTaskDropdown,
    useBillableRatesLock,
} from '@solidtime/ui'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { refDebounced } from '@vueuse/core'
import {
    ChevronDownIcon,
    ChevronRightIcon,
    ChevronUpIcon,
    ComputerDesktopIcon,
    DocumentTextIcon,
    EllipsisVerticalIcon,
    GlobeAltIcon,
    PencilSquareIcon,
    TrashIcon,
    XMarkIcon,
} from '@heroicons/vue/24/outline'
import { getAllProjects, useProjectCreateMutation } from '../utils/projects.ts'
import { getAllClients, useClientCreateMutation } from '../utils/clients.ts'
import { getAllTasks } from '../utils/tasks.ts'
import { useMyMemberships } from '../utils/myMemberships.ts'
import { activityTrackingEnabled } from '../utils/settings.ts'
import { dayjs } from '../utils/dayjs.ts'
import { invalidateRuleSuggestions } from '../utils/ruleSuggestions.ts'
import type { ActivityRule, ActivityRuleInput, RuleMatchType } from '../../../preload/interface'
import type { RuleEditorPrefill } from '../utils/activityRuleEditor.ts'
import type { CreateClientBody, CreateProjectBody, Project } from '@solidtime/api'

// editorOnly renders just the rule editor, for opening it from elsewhere (the calendar)
const props = defineProps<{ editorOnly?: boolean }>()

const NONE = 'none'
const PREVIEW_DAYS = 7
const RULES_QUERY_KEY = ['activityRules']

const MATCH_TYPE_LABELS: Record<RuleMatchType, string> = {
    contains: 'contains',
    equals: 'is',
    regex: 'matches regex',
}

const queryClient = useQueryClient()
const { currentOrganizationId, currentMembership } = useMyMemberships()

const rulesQuery = useQuery({
    queryKey: RULES_QUERY_KEY,
    queryFn: async () => {
        const response = await window.electronAPI.getActivityRules()
        if (!response.success) throw new Error(response.error)
        return response.data
    },
})

const { data: projectsResponse } = useQuery({
    queryKey: ['projects', currentOrganizationId],
    queryFn: () => getAllProjects(currentOrganizationId.value),
    enabled: computed(() => !!currentOrganizationId.value),
})

const { data: tasksResponse } = useQuery({
    queryKey: ['tasks', currentOrganizationId],
    queryFn: () => getAllTasks(currentOrganizationId.value),
    enabled: computed(() => !!currentOrganizationId.value),
})

const showEditor = ref(false)

// App names seen in the last 4 weeks, offered as suggestions in the editor
const { data: knownAppNames } = useQuery({
    queryKey: ['activityRuleKnownApps'],
    queryFn: async () => {
        const stats = await window.electronAPI.getWindowActivityStats(
            dayjs().subtract(28, 'days').utc().format(),
            dayjs().utc().format()
        )
        return [...new Set(stats.map((stat) => stat.appName))].sort((a, b) => a.localeCompare(b))
    },
    // A 4-week aggregation, so only while the editor is open
    enabled: computed(() => showEditor.value),
    staleTime: 5 * 60_000,
})

// Rules belong to an organization because they point to its projects
const rules = computed(() =>
    (rulesQuery.data.value ?? []).filter(
        (rule) => rule.organizationId === currentOrganizationId.value
    )
)
const projects = computed(() => projectsResponse.value?.data ?? [])

function projectName(projectId: string | null): string {
    if (!projectId) return 'No project'
    return projects.value.find((project) => project.id === projectId)?.name ?? 'Unknown project'
}

// Rules have no name of their own in the UI: they are known by what they suggest
function ruleTitle(rule: ActivityRule): string {
    return rule.description || conditionLabel(rule)
}

function taskName(taskId: string | null): string | null {
    if (!taskId) return null
    return tasks.value.find((task) => task.id === taskId)?.name ?? null
}

function projectColor(projectId: string | null): string | null {
    if (!projectId) return null
    return projects.value.find((project) => project.id === projectId)?.color ?? null
}

function conditionLabel(rule: ActivityRule): string {
    const parts: string[] = []
    if (rule.appPattern) parts.push(`App ${MATCH_TYPE_LABELS[rule.appMatch]} “${rule.appPattern}”`)
    if (rule.titlePattern)
        parts.push(`Title ${MATCH_TYPE_LABELS[rule.titleMatch]} “${rule.titlePattern}”`)
    if (rule.urlPattern) parts.push(`URL ${MATCH_TYPE_LABELS[rule.urlMatch]} “${rule.urlPattern}”`)
    return parts.join(' and ')
}

function formatDuration(seconds: number): string {
    const minutes = Math.round(seconds / 60)
    if (minutes < 60) return `${minutes}m`
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

async function refreshRules() {
    await queryClient.invalidateQueries({ queryKey: RULES_QUERY_KEY })
    await invalidateRuleSuggestions(queryClient)
}

function toInput(rule: ActivityRule): ActivityRuleInput {
    return {
        name: rule.name,
        enabled: rule.enabled,
        priority: rule.priority,
        appPattern: rule.appPattern,
        appMatch: rule.appMatch,
        titlePattern: rule.titlePattern,
        titleMatch: rule.titleMatch,
        urlPattern: rule.urlPattern,
        urlMatch: rule.urlMatch,
        organizationId: rule.organizationId,
        projectId: rule.projectId,
        taskId: rule.taskId,
        description: rule.description,
        billable: rule.billable,
        mergeGapMinutes: rule.mergeGapMinutes,
        minDurationMinutes: rule.minDurationMinutes,
    }
}

// ---- editor ----

const editingRule = ref<ActivityRule | null>(null)
const editorError = ref<string | null>(null)
const saving = ref(false)

const emptyForm = () => ({
    name: '',
    appPattern: '',
    appMatch: 'equals' as RuleMatchType,
    titlePattern: '',
    titleMatch: 'contains' as RuleMatchType,
    urlPattern: '',
    urlMatch: 'contains' as RuleMatchType,
    projectId: NONE,
    taskId: NONE,
    description: '',
    billable: false,
    mergeGapMinutes: 5,
    minDurationMinutes: 10,
    enabled: true,
})

const form = reactive(emptyForm())

// Open accordion sections (advanced conditions, timing)
const openSections = ref<string[]>([])

// ---- project and task picker, as in the time entry modals ----

const { locked: billableRatesLocked } = useBillableRatesLock()

const { data: clientsResponse } = useQuery({
    queryKey: ['clients', currentOrganizationId],
    queryFn: () => getAllClients(currentOrganizationId.value),
    enabled: computed(() => !!currentOrganizationId.value),
})
const clients = computed(() => clientsResponse.value?.data ?? [])
const tasks = computed(() => tasksResponse.value?.data ?? [])
const currency = computed(() => currentMembership.value?.organization?.currency || 'USD')
const organizationBillableRate = computed(
    () => (currentMembership.value?.organization?.billable_rate as number | null) ?? null
)
const canCreateProjects = computed(() =>
    ['admin', 'owner', 'manager'].includes(currentMembership.value?.role ?? '')
)

const projectCreateMutation = useProjectCreateMutation()
async function createProject(project: CreateProjectBody): Promise<Project | undefined> {
    return (await projectCreateMutation.mutateAsync(project))['data']
}
const clientCreateMutation = useClientCreateMutation()
async function createClient(client: CreateClientBody) {
    return (await clientCreateMutation.mutateAsync(client))['data']
}

// The dropdown works with null for "no project/task"
const projectModel = computed<string | null>({
    get: () => (form.projectId === NONE ? null : form.projectId),
    set: (value) => (form.projectId = value ?? NONE),
})
const taskModel = computed<string | null>({
    get: () => (form.taskId === NONE ? null : form.taskId),
    set: (value) => (form.taskId = value ?? NONE),
})
const billableModel = computed({
    get: () => (form.billable ? 'true' : 'false'),
    set: (value: string) => (form.billable = value === 'true'),
})

// Shown as the rule's name in places that still need one (stored, suggestion hints)
const derivedName = computed(
    () =>
        form.description.trim() ||
        [form.appPattern, form.urlPattern, form.titlePattern]
            .map((pattern) => pattern.trim())
            .filter(Boolean)
            .join(' · ')
)

// Set while openEditor fills the form, so loading a rule doesn't count as a change
let fillingForm = false

watch(
    () => form.projectId,
    (projectId) => {
        if (fillingForm) return
        const project = projects.value.find((candidate) => candidate.id === projectId)
        // Keep a picked task only if it belongs to the new project
        const task = tasks.value.find((candidate) => candidate.id === form.taskId)
        if (form.taskId !== NONE && task?.project_id !== projectId) {
            form.taskId = NONE
        }
        // Default billable to the project's setting for new rules
        if (!editingRule.value && project) form.billable = project.is_billable
    }
)

function openEditor(rule: ActivityRule | null, prefill: RuleEditorPrefill = {}) {
    editingRule.value = rule
    fillingForm = true
    Object.assign(
        form,
        rule
            ? {
                  name: rule.name,
                  appPattern: rule.appPattern ?? '',
                  appMatch: rule.appMatch,
                  titlePattern: rule.titlePattern ?? '',
                  titleMatch: rule.titleMatch,
                  urlPattern: rule.urlPattern ?? '',
                  urlMatch: rule.urlMatch,
                  projectId: rule.projectId ?? NONE,
                  taskId: rule.taskId ?? NONE,
                  description: rule.description ?? '',
                  billable: rule.billable,
                  mergeGapMinutes: rule.mergeGapMinutes,
                  minDurationMinutes: rule.minDurationMinutes,
                  enabled: rule.enabled,
              }
            : {
                  ...emptyForm(),
                  ...Object.fromEntries(
                      Object.entries(prefill).map(([key, value]) => [key, value ?? ''])
                  ),
              }
    )
    // The project watcher runs on the next flush; let it skip this fill
    void nextTick(() => (fillingForm = false))
    editorError.value = null
    openSections.value = []
    chipInput.value = ''
    showEditor.value = true
}

const formInput = computed<ActivityRuleInput | null>(() => {
    const organizationId = editingRule.value?.organizationId ?? currentOrganizationId.value
    if (!organizationId) return null
    const nextPriority = Math.max(-1, ...rules.value.map((rule) => rule.priority)) + 1
    return {
        name: derivedName.value,
        enabled: form.enabled,
        priority: editingRule.value?.priority ?? nextPriority,
        appPattern: form.appPattern || null,
        appMatch: form.appMatch,
        titlePattern: form.titlePattern || null,
        titleMatch: form.titleMatch,
        urlPattern: form.urlPattern || null,
        urlMatch: form.urlMatch,
        organizationId,
        projectId: form.projectId === NONE ? null : form.projectId,
        taskId: form.taskId === NONE ? null : form.taskId,
        description: form.description || null,
        billable: form.billable,
        mergeGapMinutes: Number(form.mergeGapMinutes),
        minDurationMinutes: Number(form.minDurationMinutes),
    }
})

const hasCondition = computed(() => !!(form.appPattern || form.titlePattern || form.urlPattern))

// Live preview of what the rule would match over the last week
const debouncedInput = refDebounced(formInput, 400)
const previewQuery = useQuery({
    queryKey: computed(() => ['activityRulePreview', debouncedInput.value]),
    enabled: computed(() => showEditor.value && hasCondition.value && !!debouncedInput.value),
    placeholderData: (previous) => previous,
    queryFn: async () => {
        const response = await window.electronAPI.previewActivityRule(
            { ...debouncedInput.value!, name: debouncedInput.value!.name || 'Preview' },
            dayjs().subtract(PREVIEW_DAYS, 'days').utc().format(),
            dayjs().utc().format()
        )
        if (!response.success) throw new Error(response.error)
        return response.data
    },
})
const preview = computed(() => (hasCondition.value ? previewQuery.data.value : undefined))
const previewError = computed(() =>
    hasCondition.value ? (previewQuery.error.value?.message ?? null) : null
)

async function saveRule() {
    const input = formInput.value
    if (!input) {
        editorError.value = 'No organization selected'
        return
    }
    if (!hasCondition.value) {
        editorError.value = 'Add at least one condition'
        return
    }
    saving.value = true
    editorError.value = null
    try {
        const response = editingRule.value
            ? await window.electronAPI.updateActivityRule(editingRule.value.id, input)
            : await window.electronAPI.createActivityRule(input)
        if (!response.success) {
            editorError.value = response.error
            return
        }
        showEditor.value = false
        await refreshRules()
    } finally {
        saving.value = false
    }
}

// ---- list actions ----

// Shown above the list when enabling, moving or deleting a rule fails
const listError = ref<string | null>(null)

function reportFailures(responses: ({ success: boolean; error?: string } | null)[]) {
    const failed = responses.find((response) => response && !response.success)
    listError.value = failed ? (failed.error ?? 'Something went wrong') : null
}

// Toggles and moves each save whole rules, so they run one after another, each on the
// rules as the previous action left them; otherwise a toggle sent while a move is saving
// would write the old priority back
let listQueue: Promise<unknown> = Promise.resolve()
function queueListAction(action: () => Promise<void>): Promise<void> {
    const next = listQueue.then(action, action)
    listQueue = next.catch(() => undefined)
    return next
}

function latest(rule: ActivityRule): ActivityRule {
    return rules.value.find((candidate) => candidate.id === rule.id) ?? rule
}

function toggleEnabled(rule: ActivityRule, enabled: boolean) {
    return queueListAction(async () => {
        reportFailures([
            await window.electronAPI.updateActivityRule(rule.id, {
                ...toInput(latest(rule)),
                enabled,
            }),
        ])
        await refreshRules()
    })
}

function move(rule: ActivityRule, direction: -1 | 1) {
    return queueListAction(() => moveNow(rule, direction))
}

async function moveNow(rule: ActivityRule, direction: -1 | 1) {
    const ordered = rules.value
    const index = ordered.findIndex((candidate) => candidate.id === rule.id)
    const other = ordered[index + direction]
    if (!other) return
    // Re-number all rules so equal priorities can't make the swap a no-op
    const reordered = [...ordered]
    reordered[index] = other
    reordered[index + direction] = rule
    const responses = await Promise.all(
        reordered.map((candidate, priority) =>
            candidate.priority === priority
                ? null
                : window.electronAPI.updateActivityRule(candidate.id, {
                      ...toInput(candidate),
                      priority,
                  })
        )
    )
    reportFailures(responses)
    await refreshRules()
}

const ruleToDelete = ref<ActivityRule | null>(null)
const deleting = ref(false)

async function confirmDelete() {
    if (!ruleToDelete.value) return
    deleting.value = true
    try {
        reportFailures([await window.electronAPI.deleteActivityRule(ruleToDelete.value.id)])
        ruleToDelete.value = null
        await refreshRules()
    } finally {
        deleting.value = false
    }
}

const CONDITION_FIELDS = [
    {
        key: 'app',
        label: 'Application',
        pattern: 'appPattern',
        match: 'appMatch',
        placeholder: 'e.g. LibreOffice',
    },
    {
        key: 'title',
        label: 'Window title',
        pattern: 'titlePattern',
        match: 'titleMatch',
        placeholder: 'Optional, e.g. Invoice',
    },
    {
        key: 'url',
        label: 'URL',
        pattern: 'urlPattern',
        match: 'urlMatch',
        placeholder: 'Optional, browsers only, e.g. github.com/acme',
    },
] as const

// Recorded app names matching what has been typed so far
const appInputFocused = ref(false)
const appOptions = computed(() => {
    const typed = form.appPattern.trim().toLowerCase()
    return (knownAppNames.value ?? [])
        .filter((name) => name.toLowerCase().includes(typed) && name.toLowerCase() !== typed)
        .slice(0, 8)
})

// ---- chips (time entry first layout) ----

type ChipType = 'app' | 'url' | 'title'
const CHIP_FIELDS: Record<
    ChipType,
    {
        pattern: 'appPattern' | 'urlPattern' | 'titlePattern'
        match: 'appMatch' | 'urlMatch' | 'titleMatch'
    }
> = {
    app: { pattern: 'appPattern', match: 'appMatch' },
    url: { pattern: 'urlPattern', match: 'urlMatch' },
    title: { pattern: 'titlePattern', match: 'titleMatch' },
}
const CHIP_ICONS = { app: ComputerDesktopIcon, url: GlobeAltIcon, title: DocumentTextIcon }

const chips = computed(() =>
    (Object.keys(CHIP_FIELDS) as ChipType[])
        .filter((type) => form[CHIP_FIELDS[type].pattern])
        .map((type) => ({
            type,
            value: form[CHIP_FIELDS[type].pattern],
            match: form[CHIP_FIELDS[type].match],
        }))
)

function chipTitle(chip: { type: ChipType; match: RuleMatchType }): string {
    const field = { app: 'App', url: 'URL', title: 'Window title' }[chip.type]
    return `${field} ${MATCH_TYPE_LABELS[chip.match]}`
}

const chipInput = ref('')
const chipInputFocused = ref(false)
const chipOptions = computed(() => {
    const typed = chipInput.value.trim()
    // Before typing, recorded apps are offered only while there is no chip yet
    if (!typed && chips.value.length) return []
    const lower = typed.toLowerCase()
    const apps = (knownAppNames.value ?? [])
        .filter((name) => name.toLowerCase().includes(lower))
        .slice(0, typed ? 4 : 6)
        .map((name) => ({ type: 'app' as ChipType, value: name, label: name, hint: 'App' }))
    if (!typed) return apps
    return [
        ...apps,
        { type: 'url' as ChipType, value: typed, label: typed, hint: 'Site or URL contains' },
        { type: 'title' as ChipType, value: typed, label: typed, hint: 'Window title contains' },
    ]
})

function addChip(option: { type: ChipType; value: string }) {
    const field = CHIP_FIELDS[option.type]
    form[field.pattern] = option.value
    form[field.match] = option.type === 'app' ? 'equals' : 'contains'
    chipInput.value = ''
}

function removeChip(type: ChipType) {
    form[CHIP_FIELDS[type].pattern] = ''
}

// Keyboard navigation for the suggestion list (a combobox): arrows move, Enter adds,
// Escape closes the list without closing the dialog
const activeChipOption = ref(0)
const chipListOpen = ref(true)
watch(chipOptions, () => (activeChipOption.value = 0))
watch(chipInput, () => (chipListOpen.value = true))
const showChipOptions = computed(
    () => chipInputFocused.value && chipListOpen.value && chipOptions.value.length > 0
)

function chipOptionId(index: number) {
    return `activity-rule-chip-option-${index}`
}

function onChipKeydown(event: KeyboardEvent) {
    const count = chipOptions.value.length
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count) {
        event.preventDefault()
        if (!chipListOpen.value) {
            chipListOpen.value = true
            return
        }
        const step = event.key === 'ArrowDown' ? 1 : -1
        activeChipOption.value = (activeChipOption.value + step + count) % count
    } else if (event.key === 'Enter' && showChipOptions.value) {
        event.preventDefault()
        addChip(chipOptions.value[activeChipOption.value] ?? chipOptions.value[0]!)
    } else if (event.key === 'Escape' && showChipOptions.value) {
        event.preventDefault()
        event.stopPropagation()
        chipListOpen.value = false
    } else if (event.key === 'Backspace' && !chipInput.value && chips.value.length) {
        removeChip(chips.value[chips.value.length - 1]!.type)
    }
}

defineExpose({ openEditor })
</script>

<template>
    <section v-if="!props.editorOnly" class="mb-6">
        <h2 class="mb-2 flex items-center gap-1.5 px-1 text-sm font-medium">
            <AdjustmentsHorizontalIcon class="h-4 w-4 text-text-tertiary" aria-hidden="true" />
            Activity Rules
        </h2>
        <div class="rounded-lg border border-card-border bg-card-background p-4">
            <div class="mb-4 flex items-start justify-between gap-6">
                <p class="text-xs text-muted-foreground">
                    Suggest time entries from your recorded activity. A rule matches by application,
                    window title or URL, and all processing happens on this device.
                </p>
                <PrimaryButton
                    class="shrink-0"
                    :disabled="!currentOrganizationId"
                    @click="openEditor(null)">
                    Add Rule
                </PrimaryButton>
            </div>

            <div
                v-if="!activityTrackingEnabled"
                class="mb-4 rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3">
                <p class="text-xs text-yellow-700 dark:text-yellow-200">
                    Activity rules need window activity tracking. Enable it under Tracking above.
                </p>
            </div>

            <div v-if="listError" class="mb-3 text-xs text-red-400">{{ listError }}</div>

            <div v-if="rules.length === 0" class="text-sm text-muted-foreground">No rules yet.</div>

            <div v-else class="space-y-2">
                <p v-if="rules.length > 1" class="text-xs text-muted-foreground">
                    When several rules match the same activity, the higher one wins.
                </p>
                <div
                    v-for="(rule, index) in rules"
                    :key="rule.id"
                    data-testid="activity-rule"
                    class="flex items-center justify-between rounded-lg border border-card-border p-3"
                    :class="{ 'opacity-60': !rule.enabled }">
                    <div class="flex flex-col mr-2">
                        <button
                            type="button"
                            class="text-muted-foreground hover:text-text-primary disabled:opacity-30"
                            :disabled="index === 0"
                            :aria-label="`Move ${ruleTitle(rule)} up`"
                            @click="move(rule, -1)">
                            <ChevronUpIcon class="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            class="text-muted-foreground hover:text-text-primary disabled:opacity-30"
                            :disabled="index === rules.length - 1"
                            :aria-label="`Move ${ruleTitle(rule)} down`"
                            @click="move(rule, 1)">
                            <ChevronDownIcon class="w-4 h-4" />
                        </button>
                    </div>
                    <!-- The project with the description next to it is what the rule creates;
                         the condition below is what it matches -->
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5 min-w-0 text-sm">
                            <span
                                class="w-2 h-2 rounded-full shrink-0"
                                :style="{
                                    backgroundColor: projectColor(rule.projectId) ?? '#9ca3af',
                                }" />
                            <span class="font-medium truncate shrink-0 max-w-[40%]">{{
                                projectName(rule.projectId)
                            }}</span>
                            <template v-if="taskName(rule.taskId)">
                                <ChevronRightIcon class="w-3 h-3 shrink-0 text-muted-foreground" />
                                <span class="font-medium truncate shrink-0 max-w-[30%]">{{
                                    taskName(rule.taskId)
                                }}</span>
                            </template>
                            <template v-if="rule.description">
                                <span class="shrink-0 text-muted-foreground">·</span>
                                <span class="truncate text-text-secondary">{{
                                    rule.description
                                }}</span>
                            </template>
                        </div>
                        <div class="text-xs text-muted-foreground truncate">
                            {{ conditionLabel(rule) }}
                            <span class="mx-1">·</span>
                            min. {{ rule.minDurationMinutes }}m
                            <span class="mx-1">·</span>
                            gaps up to {{ rule.mergeGapMinutes }}m
                        </div>
                    </div>
                    <div class="flex items-center space-x-2 shrink-0 ml-4">
                        <label class="flex items-center text-xs text-muted-foreground">
                            <Switch
                                :modelValue="rule.enabled"
                                :name="'rule-enabled-' + rule.id"
                                :aria-label="`Active: ${ruleTitle(rule)}`"
                                @update:model-value="
                                    (enabled: boolean) => toggleEnabled(rule, enabled)
                                " />
                            <span class="ms-1.5">Active</span>
                        </label>
                        <!-- Same 3-dot menu as the web app's MoreOptionsDropdowns -->
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <button
                                    type="button"
                                    class="rounded-full text-text-secondary hover:bg-card-background-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    :aria-label="`Actions for ${ruleTitle(rule)}`">
                                    <EllipsisVerticalIcon class="h-8 w-8 p-1.5" />
                                </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent class="min-w-[150px]" align="end">
                                <DropdownMenuItem
                                    :aria-label="`Edit ${ruleTitle(rule)}`"
                                    class="flex items-center space-x-3 cursor-pointer"
                                    @click="openEditor(rule)">
                                    <PencilSquareIcon class="w-5 text-icon-active" />
                                    <span>Edit</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    :aria-label="`Delete ${ruleTitle(rule)}`"
                                    class="flex items-center space-x-3 cursor-pointer text-destructive focus:text-destructive"
                                    @click="ruleToDelete = rule">
                                    <TrashIcon class="w-5" />
                                    <span>Delete</span>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
            </div>
        </div>
    </section>

    <Modal :show="showEditor" :maxWidth="'2xl'" :closeable="!saving" @close="showEditor = false">
        <div class="px-6 py-4">
            <div class="text-lg font-medium text-text-primary mb-4" role="heading">
                {{ editingRule ? 'Edit Activity Rule' : 'Add Activity Rule' }}
            </div>

            <div class="space-y-4">
                <div class="flex flex-col space-y-1">
                    <label for="ruleDescription" class="text-sm">Description</label>
                    <TextInput
                        id="ruleDescription"
                        v-model="form.description"
                        type="text"
                        placeholder="What should the time entry say?"
                        class="w-full" />
                </div>

                <!-- Project, task and billable as in the time entry modals -->
                <div class="flex flex-col sm:flex-row sm:items-end gap-2">
                    <div class="flex-1 min-w-0">
                        <TimeTrackerProjectTaskDropdown
                            v-model:project="projectModel"
                            v-model:task="taskModel"
                            variant="input"
                            size="default"
                            align="start"
                            :clients
                            :createProject
                            :createClient
                            :canCreateProject="canCreateProjects"
                            :currency
                            :organizationBillableRate
                            :projects
                            :tasks
                            :enableEstimatedTime="false" />
                    </div>
                    <Select v-model="billableModel">
                        <SelectTrigger :showChevron="false" aria-label="Billable">
                            <SelectValue class="flex items-center gap-2">
                                <BillableIcon class="h-4 text-icon-default" />
                                <span>{{ form.billable ? 'Billable' : 'Non-Billable' }}</span>
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="true" :disabled="billableRatesLocked"
                                >Billable</SelectItem
                            >
                            <SelectItem value="false">Non Billable</SelectItem>
                        </SelectContent>
                    </Select>
                </div>

                <div class="space-y-1">
                    <div class="text-sm">When activity matches</div>
                    <div
                        class="relative flex flex-wrap items-center gap-1.5 rounded-md border border-input-border bg-input-background px-2 py-1.5 min-h-9 focus-within:ring-1 focus-within:ring-ring">
                        <span
                            v-for="chip in chips"
                            :key="chip.type"
                            :title="chipTitle(chip)"
                            data-testid="activity-rule-chip"
                            class="flex items-center gap-1 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 pl-2 pr-1 py-0.5 text-xs">
                            <component :is="CHIP_ICONS[chip.type]" class="w-3.5 h-3.5" />
                            {{ chip.value }}
                            <button
                                type="button"
                                class="rounded-full p-0.5 hover:bg-sky-500/20"
                                :aria-label="`Remove ${chipTitle(chip)} ${chip.value}`"
                                @click="removeChip(chip.type)">
                                <XMarkIcon class="w-3 h-3" />
                            </button>
                        </span>
                        <input
                            v-model="chipInput"
                            type="text"
                            autocomplete="off"
                            role="combobox"
                            aria-autocomplete="list"
                            aria-controls="activity-rule-chip-options"
                            :aria-expanded="showChipOptions"
                            :aria-activedescendant="
                                showChipOptions ? chipOptionId(activeChipOption) : undefined
                            "
                            aria-label="Add app, site or keyword"
                            :placeholder="chips.length ? 'Add more' : 'Add an app, site or keyword'"
                            class="flex-1 min-w-[10rem] bg-transparent border-0 p-0.5 text-sm focus:ring-0 focus:outline-none"
                            @focus="chipInputFocused = true"
                            @blur="chipInputFocused = false"
                            @keydown="onChipKeydown" />
                        <!-- Custom list instead of <datalist>: Electron's native datalist popup closes the app -->
                        <ul
                            v-if="showChipOptions"
                            id="activity-rule-chip-options"
                            class="absolute z-10 left-0 top-full mt-1 w-full max-h-56 overflow-auto rounded border border-card-background-separator bg-card-background shadow-lg text-sm"
                            role="listbox"
                            aria-label="Condition suggestions">
                            <li
                                v-for="(option, index) in chipOptions"
                                :id="chipOptionId(index)"
                                :key="option.type + option.value"
                                role="option"
                                :aria-selected="index === activeChipOption"
                                class="flex items-center gap-2 px-2 py-1.5 cursor-pointer hover:bg-card-background-active"
                                :class="
                                    index === activeChipOption ? 'bg-card-background-active' : ''
                                "
                                @mouseenter="activeChipOption = index"
                                @mousedown.prevent="addChip(option)">
                                <component
                                    :is="CHIP_ICONS[option.type]"
                                    class="w-4 h-4 text-muted-foreground" />
                                <span class="flex-1 truncate">{{ option.label }}</span>
                                <span class="text-xs text-muted-foreground">{{ option.hint }}</span>
                            </li>
                        </ul>
                    </div>
                    <p class="text-xs text-muted-foreground">
                        All chips must match: up to one app, one site and one keyword.
                    </p>
                </div>

                <div class="text-xs" data-testid="activity-rule-preview">
                    <span v-if="!hasCondition" class="text-muted-foreground">
                        Add a condition to see what this rule matches.
                    </span>
                    <span v-else-if="previewError" class="text-red-400">{{ previewError }}</span>
                    <span v-else-if="preview" class="text-muted-foreground">
                        Last {{ PREVIEW_DAYS }} days:
                        <strong class="text-text-primary">{{
                            formatDuration(preview.suggestedSeconds)
                        }}</strong>
                        in {{ preview.suggestionCount }}
                        {{ preview.suggestionCount === 1 ? 'suggestion' : 'suggestions' }}
                        · matched {{ formatDuration(preview.matchedSeconds)
                        }}{{ preview.topApps.length ? ` in ${preview.topApps.join(', ')}` : '' }}
                    </span>
                    <span v-else class="text-muted-foreground">Checking recent activity…</span>
                </div>

                <Accordion v-model="openSections" type="multiple">
                    <AccordionItem value="conditions">
                        <AccordionTrigger class="py-3">Advanced conditions</AccordionTrigger>
                        <AccordionContent>
                            <div class="space-y-2">
                                <div
                                    v-for="field in CONDITION_FIELDS"
                                    :key="field.key"
                                    class="grid grid-cols-[7rem_9rem_1fr] gap-2 items-center">
                                    <label
                                        :for="`rule-${field.key}`"
                                        class="text-sm text-muted-foreground">
                                        {{ field.label }}
                                    </label>
                                    <Select v-model="form[field.match]">
                                        <SelectTrigger :aria-label="`${field.label} match type`">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem
                                                v-for="(label, type) in MATCH_TYPE_LABELS"
                                                :key="type"
                                                :value="type">
                                                {{ label }}
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <div class="relative">
                                        <TextInput
                                            :id="`rule-${field.key}`"
                                            v-model="form[field.pattern]"
                                            type="text"
                                            autocomplete="off"
                                            :placeholder="field.placeholder"
                                            class="w-full"
                                            @focus="appInputFocused = field.key === 'app'"
                                            @blur="appInputFocused = false" />
                                        <!-- Custom list instead of <datalist>: Electron's native datalist popup closes the app -->
                                        <ul
                                            v-if="
                                                field.key === 'app' &&
                                                appInputFocused &&
                                                appOptions.length
                                            "
                                            class="absolute z-10 mt-1 w-full max-h-48 overflow-auto rounded border border-card-background-separator bg-card-background shadow-lg text-sm"
                                            role="listbox"
                                            aria-label="Recorded applications">
                                            <li
                                                v-for="name in appOptions"
                                                :key="name"
                                                role="option"
                                                class="px-2 py-1.5 cursor-pointer hover:bg-card-background-active"
                                                @mousedown.prevent="form.appPattern = name">
                                                {{ name }}
                                            </li>
                                        </ul>
                                    </div>
                                </div>
                                <p class="text-xs text-muted-foreground">
                                    All filled-in conditions must match. Matching ignores case.
                                </p>
                            </div>
                        </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="timing">
                        <AccordionTrigger class="py-3">
                            <span>
                                Timing
                                <span class="ms-2 font-normal text-muted-foreground"
                                    >at least {{ form.minDurationMinutes }} min, gaps up to
                                    {{ form.mergeGapMinutes }} min</span
                                >
                            </span>
                        </AccordionTrigger>
                        <AccordionContent>
                            <div class="grid grid-cols-2 gap-4">
                                <div class="flex flex-col space-y-1">
                                    <label for="ruleMinDuration" class="text-sm">
                                        Minimum duration (minutes)
                                    </label>
                                    <TextInput
                                        id="ruleMinDuration"
                                        v-model="form.minDurationMinutes"
                                        type="number"
                                        min="1"
                                        max="480"
                                        class="w-24" />
                                    <span class="text-xs text-muted-foreground">
                                        Less matching activity than this is not suggested.
                                    </span>
                                </div>
                                <div class="flex flex-col space-y-1">
                                    <label for="ruleMergeGap" class="text-sm"
                                        >Allowed gap (minutes)</label
                                    >
                                    <TextInput
                                        id="ruleMergeGap"
                                        v-model="form.mergeGapMinutes"
                                        type="number"
                                        min="0"
                                        max="480"
                                        class="w-24" />
                                    <span class="text-xs text-muted-foreground">
                                        Switching away for up to this long keeps one suggestion
                                        instead of splitting it.
                                    </span>
                                </div>
                            </div>
                        </AccordionContent>
                    </AccordionItem>
                </Accordion>
            </div>

            <div v-if="editorError" class="mt-4 text-xs text-red-400">{{ editorError }}</div>
        </div>

        <div
            class="flex flex-row justify-end px-6 py-4 border-t space-x-2 border-card-background-separator bg-default-background rounded-b-2xl text-end">
            <SecondaryButton :disabled="saving" @click="showEditor = false">Cancel</SecondaryButton>
            <PrimaryButton :disabled="saving" @click="saveRule">
                <div class="flex items-center">
                    <LoadingSpinner v-if="saving"></LoadingSpinner>
                    <span>{{ saving ? 'Saving...' : 'Save Rule' }}</span>
                </div>
            </PrimaryButton>
        </div>
    </Modal>

    <Modal
        :show="ruleToDelete !== null"
        :maxWidth="'2xl'"
        :closeable="!deleting"
        @close="ruleToDelete = null">
        <div class="px-6 py-4">
            <div class="text-lg font-medium text-text-primary mb-4" role="heading">
                Delete Activity Rule
            </div>
            <p class="text-sm text-muted-foreground">
                Delete the rule <strong>{{ ruleToDelete ? ruleTitle(ruleToDelete) : '' }}</strong
                >? Its suggestions disappear; time entries you already accepted stay.
            </p>
        </div>
        <div
            class="flex flex-row justify-end px-6 py-4 border-t space-x-2 border-card-background-separator bg-default-background rounded-b-2xl text-end">
            <SecondaryButton :disabled="deleting" @click="ruleToDelete = null">
                Cancel
            </SecondaryButton>
            <PrimaryButton
                :disabled="deleting"
                class="bg-red-600 hover:bg-red-700"
                @click="confirmDelete">
                <div class="flex items-center">
                    <LoadingSpinner v-if="deleting"></LoadingSpinner>
                    <span>{{ deleting ? 'Deleting...' : 'Delete Rule' }}</span>
                </div>
            </PrimaryButton>
        </div>
    </Modal>
</template>
