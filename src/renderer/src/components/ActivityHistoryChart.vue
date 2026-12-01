<script setup lang="ts">
import { computed, toRef } from 'vue'
import VChart from 'vue-echarts'
import { use } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import { BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { useCssVariable } from '@solidtime/ui'
import type { WindowActivityHistoryDay } from '../../../preload/interface'
import { formatSeconds } from '../utils/formatSeconds.ts'
import { OTHER_SEGMENT_COLOR } from '../utils/appColors.ts'
import { useAppIconColors } from '../utils/appIconColors.ts'
import {
    formatActivityDateLabel,
    useActivityHistoryMetrics,
} from '../utils/activityHistoryMetrics.ts'
import ActivityHistoryMetrics from './ActivityHistoryMetrics.vue'

use([SVGRenderer, BarChart, GridComponent, TooltipComponent])

interface Props {
    /** Contiguous local-day sequence for the selected range, zero-filled. */
    days: WindowActivityHistoryDay[]
}

const props = defineProps<Props>()

// SVG keeps edges crisp on any display scale and makes the chart inspectable in the DOM
const initOptions = { renderer: 'svg' as const }

// Apps with the most time across the whole range get their own stacked series; the rest is merged
const MAX_APP_SERIES = 5
const OTHER_NAME = 'Other'

const labelColor = useCssVariable('--color-text-tertiary')
const baselineColor = useCssVariable('--theme-color-card-background-separator')

const { axisLabels } = useActivityHistoryMetrics(toRef(props, 'days'))

const uniqueAppNames = computed(() => [
    ...new Set(props.days.flatMap((day) => day.apps.map((app) => app.appName))),
])
// Segment colors come from the app icons, falling back to the hashed palette
const { colors: appColors } = useAppIconColors(uniqueAppNames)

function appColor(appName: string): string {
    return appColors.value[appName] ?? OTHER_SEGMENT_COLOR
}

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

interface SeriesItem {
    value: number
    itemStyle?: { borderRadius: number[] }
}

function seriesColor(name: string): string {
    return name === OTHER_NAME ? OTHER_SEGMENT_COLOR : appColor(name)
}

// Fixed chart geometry so stack boundaries can be snapped to whole CSS pixels
const CHART_HEIGHT = 200
const GRID_TOP = 2
const GRID_BOTTOM = 18
const PLOT_HEIGHT = CHART_HEIGHT - GRID_TOP - GRID_BOTTOM

const maxSeconds = computed(() => props.days.reduce((max, day) => Math.max(max, day.seconds), 0))

/** Seconds of one day per stacked series, in stack order; apps outside the top series fold into Other. */
function daySeriesSeconds(day: WindowActivityHistoryDay, names: string[]): number[] {
    const perSeries = new Array<number>(names.length).fill(0)
    const otherIndex = names.indexOf(OTHER_NAME)
    for (const app of day.apps) {
        const ownIndex = names.indexOf(app.appName)
        const index = ownIndex >= 0 && ownIndex !== otherIndex ? ownIndex : otherIndex
        if (index >= 0) perSeries[index] += app.seconds
    }
    return perSeries
}

interface DaySegment {
    name: string
    color: string
    seconds: number
}

/** The segments drawn for a day, largest series first, with the same colors as the bar. */
function daySegments(day: WindowActivityHistoryDay): DaySegment[] {
    const names = seriesNames.value
    return daySeriesSeconds(day, names)
        .map((seconds, i) => ({ name: names[i], color: seriesColor(names[i]), seconds }))
        .filter((segment) => segment.seconds > 0)
}

const series = computed(() => {
    const names = seriesNames.value
    const data: SeriesItem[][] = names.map(() => [])
    const pixelsPerSecond = maxSeconds.value > 0 ? PLOT_HEIGHT / maxSeconds.value : 0

    for (const day of props.days) {
        const perSeries = daySeriesSeconds(day, names)

        // Anti-aliasing at fractional stack boundaries leaves a hairline seam between
        // segments, so round every cumulative boundary to a whole pixel and feed the
        // adjusted values to the chart. Tooltips still read the real values from `days`.
        const snapped = new Array<number>(names.length).fill(0)
        let cumulative = 0
        let previousPixel = 0
        perSeries.forEach((value, i) => {
            cumulative += value
            const pixel = Math.round(cumulative * pixelsPerSecond)
            snapped[i] = pixelsPerSecond > 0 ? (pixel - previousPixel) / pixelsPerSecond : 0
            previousPixel = pixel
        })

        // Round only the topmost visible segment of each bar
        let topIndex = -1
        for (let i = snapped.length - 1; i >= 0; i--) {
            if (snapped[i] > 0) {
                topIndex = i
                break
            }
        }
        snapped.forEach((value, i) => {
            data[i].push(
                i === topIndex ? { value, itemStyle: { borderRadius: [3, 3, 0, 0] } } : { value }
            )
        })
    }

    return names.map((name, i) => ({
        name,
        type: 'bar',
        stack: 'total',
        barCategoryGap: '20%',
        color: seriesColor(name),
        emphasis: { focus: 'none' },
        data: data[i],
    }))
})

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
}

interface TooltipParam {
    dataIndex: number
}

function tooltipFormatter(params: TooltipParam | TooltipParam[]): string {
    const first = Array.isArray(params) ? params[0] : params
    const day = props.days[first?.dataIndex ?? -1]
    if (!day) return ''

    // Mirror the bar: one row per drawn segment (top apps, then Other) in matching colors
    const apps = daySegments(day)
        .map(
            (segment) => `
            <div class="flex items-center justify-between gap-3">
                <span class="flex items-center gap-1.5 truncate max-w-[140px]">
                    <span class="w-2 h-2 rounded-full shrink-0" style="background-color:${segment.color}"></span>
                    <span class="truncate text-text-secondary">${escapeHtml(segment.name)}</span>
                </span>
                <span class="text-text-tertiary shrink-0">${formatSeconds(segment.seconds)}</span>
            </div>`
        )
        .join('')

    return `
        <div class="px-3 py-2 text-xs">
            <div class="font-medium text-text-primary">${formatSeconds(day.seconds)}</div>
            <div class="text-text-tertiary">${formatActivityDateLabel(day.date)}</div>
            ${
                apps
                    ? `<div class="mt-1.5 pt-1.5 space-y-0.5 border-t border-card-background-separator">${apps}</div>`
                    : ''
            }
        </div>`
}

interface TooltipSize {
    contentSize: number[]
    viewSize: number[]
}

/** Viewport rect of the nearest scrolling ancestor; the tooltip must not leave it. */
function scrollBoundary(element: HTMLElement): DOMRect {
    let node = element.parentElement
    while (node) {
        const { overflowY } = getComputedStyle(node)
        if (overflowY === 'auto' || overflowY === 'scroll') return node.getBoundingClientRect()
        node = node.parentElement
    }
    return new DOMRect(0, 0, window.innerWidth, window.innerHeight)
}

/**
 * Places the tooltip below and to the right of the pointer, clamped to the
 * page's scroll area so it never slides under the title bar or off the bottom.
 * A fixed side keeps it from jumping around while the pointer moves along the
 * bars. ECharts itself can only confine the tooltip to the chart box.
 */
function tooltipPosition(
    point: number[],
    _params: unknown,
    dom: HTMLElement,
    _rect: unknown,
    size: TooltipSize
): number[] {
    const [width, height] = size.contentSize
    const chart = dom.parentElement?.getBoundingClientRect() ?? new DOMRect()
    const boundary = scrollBoundary(dom)
    const margin = 8

    const minX = boundary.left + margin - chart.left
    const maxX = boundary.right - margin - chart.left - width
    const x = Math.min(Math.max(point[0] + 12, minX), maxX)

    const minY = boundary.top + margin - chart.top
    const maxY = boundary.bottom - margin - chart.top - height
    const y = Math.min(Math.max(point[1] + 16, minY), maxY)

    return [x, y]
}

const option = computed(() => ({
    animation: false,
    backgroundColor: 'transparent',
    grid: { top: GRID_TOP, right: 0, bottom: GRID_BOTTOM, left: 0 },
    tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow', shadowStyle: { opacity: 0.08 } },
        backgroundColor: 'var(--popover)',
        borderColor: 'var(--popover-border)',
        borderWidth: 1,
        padding: 0,
        textStyle: { color: 'var(--popover-foreground)' },
        extraCssText: 'border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,0.15);',
        formatter: tooltipFormatter,
        position: tooltipPosition,
    },
    xAxis: {
        type: 'category',
        data: props.days.map((day) => day.date),
        axisLine: { show: true, lineStyle: { color: baselineColor.value } },
        axisTick: { show: false },
        axisLabel: {
            interval: 0,
            fontSize: 10,
            color: labelColor.value,
            margin: 6,
            formatter: (_value: string, index: number) => axisLabels.value[index] ?? '',
        },
    },
    yAxis: {
        type: 'value',
        show: false,
        min: 0,
        // Exact max so the pixel snapping above lines up with the rendered scale
        max: maxSeconds.value > 0 ? maxSeconds.value : undefined,
    },
    series: series.value,
}))
</script>

<template>
    <div>
        <div class="flex flex-col sm:flex-row sm:gap-4">
            <!-- Absolute chart inside a sized box so the SVG/canvas never widens the layout -->
            <div class="w-full sm:flex-1 min-w-0 relative" :style="{ height: CHART_HEIGHT + 'px' }">
                <v-chart
                    class="absolute inset-0"
                    data-testid="activity-history-chart"
                    :autoresize="true"
                    :initOptions="initOptions"
                    :option="option" />
            </div>

            <ActivityHistoryMetrics :days="days" />
        </div>
    </div>
</template>
