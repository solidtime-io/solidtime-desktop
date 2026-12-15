<script setup lang="ts">
import { computed, inject, ref, watch, type ComputedRef } from 'vue'
import { Pagination, time } from '@solidtime/ui'
import { ArrowTopRightOnSquareIcon, MoonIcon } from '@heroicons/vue/24/outline'
import type { Organization } from '@solidtime/api'
import type { WindowActivityTimelineEntry } from '../../../preload/interface'
import { dayjs } from '../utils/dayjs.ts'
import { formatSeconds } from '../utils/formatSeconds.ts'
import { useAppIcons } from '../utils/appIcons.ts'
import { formatActivityDateLabel } from '../utils/activityHistoryMetrics.ts'

interface Props {
    /** All entries (activities and idle periods) in the range, ascending by start. */
    activities: WindowActivityTimelineEntry[]
    /** Identifies the selected date range; pagination resets when it changes. */
    rangeKey: string
}

const props = defineProps<Props>()

// Entries per page
const PAGE_SIZE = 15

const page = ref(1)

// Newest entry at the top, like a history feed
const activityList = computed(() => [...props.activities].reverse())

const visibleActivities = computed(() =>
    activityList.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE)
)

/** Account-timezone calendar day (YYYY-MM-DD) the entry starts on. */
function entryDay(entry: WindowActivityTimelineEntry): string {
    return time.getLocalizedDayJs(entry.start).format('YYYY-MM-DD')
}

// The page's day(s) go in the card header instead of headings between rows, so every row
// is the same height as an Applications row and both lists line up. Newest first, so a
// page spanning days shows them oldest to newest, e.g. "Mon, Dec 14 – Tue, Dec 15".
const pageDayLabel = computed(() => {
    const entries = visibleActivities.value
    if (!entries.length) return null
    const newest = entryDay(entries[0])
    const oldest = entryDay(entries[entries.length - 1])
    if (newest === oldest) return formatActivityDateLabel(newest)
    const short = (day: string) => dayjs(day).format('ddd, MMM D')
    return `${short(oldest)} – ${short(newest)}`
})

// A new date range restarts from the first page. The list itself changes on every
// refetch while an activity is running, so it must not reset the page.
watch(
    () => props.rangeKey,
    () => {
        page.value = 1
    }
)

// Stay on the last page that still exists when the list shrinks, e.g. after a delete
watch(
    () => activityList.value.length,
    (total) => {
        page.value = Math.min(page.value, Math.max(1, Math.ceil(total / PAGE_SIZE)))
    }
)

const uniqueAppNames = computed(() => [
    ...new Set(
        props.activities
            .filter((activity) => !activity.isIdle && activity.appName)
            .map((activity) => activity.appName as string)
    ),
])

const { icons: appIcons } = useAppIcons(uniqueAppNames)

// Icon data URLs that failed to decode; those entries fall back to the letter placeholder
const failedIcons = ref(new Set<string>())

function entryIcon(entry: WindowActivityTimelineEntry): string | undefined {
    if (entry.isIdle || !entry.appName) return undefined
    const icon = appIcons.value[entry.appName]
    return icon && !failedIcons.value.has(icon) ? icon : undefined
}

function markIconFailed(entry: WindowActivityTimelineEntry): void {
    const icon = entry.appName ? appIcons.value[entry.appName] : null
    if (icon) failedIcons.value.add(icon)
}

function entryLetter(entry: WindowActivityTimelineEntry): string | null {
    if (entry.isIdle || !entry.appName) return null
    return entry.appName.charAt(0).toUpperCase()
}

function entryTitle(entry: WindowActivityTimelineEntry): string {
    if (entry.isIdle) return 'Idle'
    if (entry.windowTitle) return entry.windowTitle
    if (entry.url) {
        try {
            return new URL(entry.url).hostname
        } catch {
            // Fall through to the app name for unparseable URLs
        }
    }
    return entry.appName ?? 'Activity'
}

/** Only web URLs get an open-in-browser link; target=_blank is routed to the OS browser by the main window. */
function entryExternalUrl(entry: WindowActivityTimelineEntry): string | null {
    if (entry.isIdle || !entry.url) return null
    return /^https?:\/\//i.test(entry.url) ? entry.url : null
}

/** App name on the second line, followed by the URL without its protocol when the entry has one. */
function entryAppLabel(entry: WindowActivityTimelineEntry): string | null {
    if (entry.isIdle) return null
    if (entry.url) {
        const url = entry.url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
        return entry.appName ? `${entry.appName} · ${url}` : url
    }
    return entry.appName
}

// Provided by App.vue; the organization's time format decides between 12h and 24h clocks
const organization = inject<ComputedRef<Organization | undefined>>('organization')
const timeFormat = computed(() => organization?.value?.time_format)

/** Start of the entry in the organization's clock format, without seconds. */
function formatStartTime(entry: WindowActivityTimelineEntry): string {
    return time.formatTime(entry.start, timeFormat.value)
}

/**
 * Full span with the date and seconds for the hover title and screen readers, e.g.
 * "Tuesday, Dec 15, 12:01:03 PM – 12:05:12 PM (4m 9s)". The end gets its own date when
 * the entry runs past midnight.
 */
function formatTimeSpan(entry: WindowActivityTimelineEntry): string {
    const format = timeFormat.value === '12-hours' ? 'hh:mm:ss A' : 'HH:mm:ss'
    const start = time.getLocalizedDayJs(entry.start)
    const end = time.getLocalizedDayJs(entry.end)
    const startLabel = `${formatActivityDateLabel(start.format('YYYY-MM-DD'))}, ${start.format(format)}`
    const endLabel = entry.isCurrent
        ? 'now'
        : end.isSame(start, 'day')
          ? end.format(format)
          : `${formatActivityDateLabel(end.format('YYYY-MM-DD'))}, ${end.format(format)}`
    return `${startLabel} – ${endLabel} (${formatSeconds(entry.seconds)})`
}

/** ISO 8601 duration for the datetime attribute of a <time> element, e.g. PT4M9S. */
function isoDuration(totalSeconds: number): string {
    return dayjs.duration(totalSeconds, 'seconds').toISOString()
}
</script>

<template>
    <!-- Header and bottom spacing match the Applications card next to it, so the lists and
         paginations line up -->
    <div class="flex flex-col rounded-lg border border-card-border px-4 pt-3">
        <h3 class="font-semibold text-text-primary text-sm mb-2 truncate">
            History
            <span v-if="pageDayLabel" class="font-normal text-text-secondary">
                · <span data-testid="history-day">{{ pageDayLabel }}</span>
            </span>
        </h3>

        <!-- Grid so the time column is only as wide as its widest entry across all rows -->
        <!-- pt-px and 49px rows match the Applications list: 1px top border, then 48px rows
             with a 1px divider each -->
        <div
            class="grid grid-cols-[auto_minmax(0,1fr)] pt-px"
            data-testid="activity-history-timeline">
            <div
                v-for="(activity, index) in visibleActivities"
                :key="`${index}-${activity.start}-${activity.isIdle}`"
                class="contents">
                <!-- Start time above duration; the exact span with seconds is in the title.
                     <time> has no interval value, so start and duration each get their own. -->
                <div
                    class="flex flex-col justify-center pt-[7px] text-[10px] leading-[14px] text-text-tertiary tabular-nums text-right whitespace-nowrap"
                    :title="formatTimeSpan(activity)"
                    :aria-label="formatTimeSpan(activity)"
                    data-testid="history-time">
                    <time :datetime="activity.start" class="block text-text-secondary">{{
                        formatStartTime(activity)
                    }}</time>
                    <time :datetime="isoDuration(activity.seconds)" class="block">{{
                        formatSeconds(activity.seconds, { compact: true })
                    }}</time>
                </div>

                <!-- Timeline rail + content in rows as tall as the Applications rows next to it.
                     pt-[7px] puts the title at the height of the app names there. The clip keeps
                     the first row's rail inside its row. -->
                <div
                    class="relative flex h-[49px] items-center pt-[7px] min-w-0 ml-2.5 pl-[11px] [clip-path:inset(0_-24px)]">
                    <span v-if="index > 0" class="absolute inset-y-0 left-0 w-px bg-card-border" />
                    <div class="relative min-w-0 w-full">
                        <!-- The first row's rail starts at its dot instead of above it -->
                        <span
                            v-if="index === 0"
                            class="absolute top-[9px] -bottom-[50px] -left-[11px] w-px bg-card-border" />
                        <!-- Rail marker on the title line; the running activity gets a pulse ring -->
                        <div
                            class="absolute top-[6px] -left-[14px] w-[7px] h-[7px] rounded-full"
                            :class="activity.isCurrent ? 'bg-text-primary' : 'bg-text-tertiary'"
                            :data-current="activity.isCurrent ? 'true' : undefined">
                            <span
                                v-if="activity.isCurrent"
                                class="absolute inset-0 rounded-full bg-text-primary animate-ping opacity-75" />
                        </div>

                        <div>
                            <div class="flex items-center gap-1.5 min-w-0">
                                <!-- App icon left of the title; moon for idle -->
                                <img
                                    v-if="entryIcon(activity)"
                                    :src="entryIcon(activity)"
                                    :alt="activity.appName ?? ''"
                                    class="w-4 h-4 rounded-[4px] shrink-0"
                                    @error="markIconFailed(activity)" />
                                <MoonIcon
                                    v-else-if="activity.isIdle"
                                    class="w-4 h-4 text-text-tertiary shrink-0" />
                                <div
                                    v-else-if="entryLetter(activity)"
                                    class="w-4 h-4 bg-border rounded-[4px] flex items-center justify-center shrink-0"
                                    :title="activity.appName ?? ''">
                                    <span class="text-[8px] leading-none text-text-tertiary">
                                        {{ entryLetter(activity) }}
                                    </span>
                                </div>

                                <h5
                                    class="flex-1 truncate text-sm font-medium"
                                    :class="
                                        activity.isIdle ? 'text-text-tertiary' : 'text-text-primary'
                                    ">
                                    {{ entryTitle(activity) }}
                                </h5>
                            </div>
                            <p
                                v-if="entryAppLabel(activity)"
                                class="flex items-center gap-1 min-w-0 text-[11px] leading-4 text-text-secondary">
                                <span class="truncate">{{ entryAppLabel(activity) }}</span>
                                <a
                                    v-if="entryExternalUrl(activity)"
                                    :href="entryExternalUrl(activity) ?? undefined"
                                    target="_blank"
                                    rel="noreferrer"
                                    class="shrink-0 text-text-tertiary hover:text-text-primary"
                                    title="Open in browser"
                                    data-testid="history-open-url">
                                    <ArrowTopRightOnSquareIcon class="w-3 h-3" />
                                </a>
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <Pagination
            v-model:page="page"
            :total="activityList.length"
            :itemsPerPage="PAGE_SIZE"
            class="mt-auto"
            data-testid="history-pagination" />
    </div>
</template>
