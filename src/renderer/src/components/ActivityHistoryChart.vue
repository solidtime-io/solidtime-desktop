<script setup lang="ts">
import { computed, toRef } from 'vue'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@solidtime/ui'
import type { WindowActivityHistoryDay } from '../../../preload/interface'
import { formatSeconds } from '../utils/formatSeconds.ts'
import { OTHER_SEGMENT_COLOR } from '../utils/appColors.ts'
import { useAppIconColors } from '../utils/appIconColors.ts'
import {
    formatActivityDateLabel,
    useActivityHistoryMetrics,
} from '../utils/activityHistoryMetrics.ts'
import ActivityHistoryMetrics from './ActivityHistoryMetrics.vue'

interface Props {
    /** Contiguous local-day sequence for the selected range, zero-filled. */
    days: WindowActivityHistoryDay[]
}

const props = defineProps<Props>()

// Apps with the most time across the whole range get their own stacked segment; the rest is merged
const MAX_APP_SERIES = 5
const OTHER_NAME = 'Other'

const { axisLabels } = useActivityHistoryMetrics(toRef(props, 'days'))

const uniqueAppNames = computed(() => [
    ...new Set(props.days.flatMap((day) => day.apps.map((app) => app.appName))),
])
// Segment colors come from the app icons, falling back to the hashed palette
const { colors: appColors } = useAppIconColors(uniqueAppNames)

const seriesNames = computed(() => {
    const totals = new Map<string, number>()
    for (const day of props.days) {
        for (const app of day.apps) {
            totals.set(app.appName, (totals.get(app.appName) ?? 0) + app.seconds)
        }
    }
    const sorted = Array.from(totals.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([name]) => name)
    const top = sorted.slice(0, MAX_APP_SERIES)
    if (sorted.length > MAX_APP_SERIES) top.push(OTHER_NAME)
    return top
})

function seriesColor(name: string): string {
    if (name === OTHER_NAME) return OTHER_SEGMENT_COLOR
    return appColors.value[name] ?? OTHER_SEGMENT_COLOR
}

interface DaySegment {
    name: string
    color: string
    seconds: number
}

/** A day's segments in stack order (largest series first); apps outside the top series fold into Other. */
function daySegments(day: WindowActivityHistoryDay): DaySegment[] {
    const names = seriesNames.value
    const perSeries = new Array<number>(names.length).fill(0)
    const otherIndex = names.indexOf(OTHER_NAME)
    for (const app of day.apps) {
        const ownIndex = names.indexOf(app.appName)
        const index = ownIndex >= 0 && ownIndex !== otherIndex ? ownIndex : otherIndex
        if (index >= 0) perSeries[index] += app.seconds
    }
    return perSeries
        .map((seconds, i) => ({ name: names[i], color: seriesColor(names[i]), seconds }))
        .filter((segment) => segment.seconds > 0)
}

const maxSeconds = computed(() => props.days.reduce((max, day) => Math.max(max, day.seconds), 0))

const columns = computed(() =>
    props.days.map((day, index) => ({
        day,
        label: axisLabels.value[index],
        heightPercent: maxSeconds.value > 0 ? (day.seconds / maxSeconds.value) * 100 : 0,
        segments: daySegments(day),
    }))
)
</script>

<template>
    <div class="flex flex-col sm:flex-row sm:gap-4">
        <TooltipProvider :delayDuration="0" :skipDelayDuration="0">
            <div class="w-full sm:flex-1 min-w-0" data-testid="activity-history-chart">
                <div class="flex h-[182px] border-b border-card-background-separator">
                    <Tooltip v-for="column in columns" :key="column.day.date">
                        <TooltipTrigger asChild>
                            <div
                                class="group relative flex-1 min-w-0 h-full flex items-end justify-center"
                                data-testid="activity-history-day">
                                <!-- Hover band across the full column height -->
                                <div
                                    class="absolute inset-0 bg-text-primary opacity-0 group-hover:opacity-[0.06]" />
                                <!-- Segments stack bottom-up, largest series at the bottom -->
                                <div
                                    class="relative w-4/5 flex flex-col-reverse rounded-t-[3px] overflow-hidden"
                                    :style="{ height: `${column.heightPercent}%` }">
                                    <div
                                        v-for="segment in column.segments"
                                        :key="segment.name"
                                        class="shrink-0"
                                        :style="{
                                            height: `${(segment.seconds / column.day.seconds) * 100}%`,
                                            backgroundColor: segment.color,
                                        }" />
                                </div>
                            </div>
                        </TooltipTrigger>
                        <TooltipContent
                            side="right"
                            class="p-0 bg-popover text-popover-foreground border-popover-border">
                            <div class="px-3 py-2 text-xs" data-testid="activity-history-tooltip">
                                <div class="font-medium text-text-primary">
                                    {{ formatSeconds(column.day.seconds) }}
                                </div>
                                <div class="text-text-tertiary">
                                    {{ formatActivityDateLabel(column.day.date) }}
                                </div>
                                <div
                                    v-if="column.segments.length"
                                    class="mt-1.5 pt-1.5 space-y-0.5 border-t border-card-background-separator">
                                    <div
                                        v-for="segment in column.segments"
                                        :key="segment.name"
                                        class="flex items-center justify-between gap-3">
                                        <span
                                            class="flex items-center gap-1.5 truncate max-w-[140px]">
                                            <span
                                                class="w-2 h-2 rounded-full shrink-0"
                                                :style="{ backgroundColor: segment.color }" />
                                            <span class="truncate text-text-secondary">{{
                                                segment.name
                                            }}</span>
                                        </span>
                                        <span class="text-text-tertiary shrink-0">{{
                                            formatSeconds(segment.seconds)
                                        }}</span>
                                    </div>
                                </div>
                            </div>
                        </TooltipContent>
                    </Tooltip>
                </div>
                <div class="flex h-[18px] pt-1.5">
                    <div
                        v-for="column in columns"
                        :key="column.day.date"
                        class="flex-1 min-w-0 text-center text-[10px] leading-none text-text-tertiary whitespace-nowrap">
                        {{ column.label ?? '' }}
                    </div>
                </div>
            </div>
        </TooltipProvider>

        <ActivityHistoryMetrics :days="days" />
    </div>
</template>
