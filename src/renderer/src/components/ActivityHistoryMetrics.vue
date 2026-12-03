<script setup lang="ts">
import { toRef } from 'vue'
import type { WindowActivityHistoryDay } from '../../../preload/interface'
import { formatSeconds } from '../utils/formatSeconds.ts'
import { useActivityHistoryMetrics } from '../utils/activityHistoryMetrics.ts'

const props = defineProps<{ days: WindowActivityHistoryDay[] }>()

const { totalSeconds, dailyAverageSeconds, peakDay, peakDayLabel } = useActivityHistoryMetrics(
    toRef(props, 'days')
)
</script>

<template>
    <div
        class="shrink-0 flex flex-row justify-between gap-3 pt-3 mt-3 sm:flex-col sm:justify-center sm:min-w-[120px] sm:pt-0 sm:mt-0 sm:pl-4"
        data-testid="activity-history-metrics">
        <div>
            <div class="text-[10px] uppercase tracking-wide text-text-tertiary">Total</div>
            <div class="text-sm font-medium text-text-primary">
                {{ formatSeconds(totalSeconds) }}
            </div>
        </div>
        <div>
            <div class="text-[10px] uppercase tracking-wide text-text-tertiary">Daily avg</div>
            <div class="text-sm font-medium text-text-primary">
                {{ formatSeconds(dailyAverageSeconds) }}
            </div>
        </div>
        <div>
            <div class="text-[10px] uppercase tracking-wide text-text-tertiary">Peak day</div>
            <div class="text-sm font-medium text-text-primary">
                {{ peakDay ? formatSeconds(peakDay.seconds) : '—' }}
            </div>
            <div v-if="peakDayLabel" class="text-[10px] text-text-tertiary">
                {{ peakDayLabel }}
            </div>
        </div>
    </div>
</template>
