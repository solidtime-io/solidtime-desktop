<script setup lang="ts">
import { AccordionContent, AccordionItem, AccordionTrigger, Progress } from '@solidtime/ui'
import { ref, watch } from 'vue'

interface LabelItem {
    label: string | null
    count: number
    formattedTime: string
    percentage: number
}

interface AppStatistic {
    appName: string
    totalSeconds: number
    formattedTime: string
    percentage: number
    items: LabelItem[]
}

interface Props {
    app: AppStatistic
    icon: string | null
    /** Dense row for a side column: flat divider instead of a card, small icon, tight text. */
    compact?: boolean
}

const props = withDefaults(defineProps<Props>(), { compact: false })

// Fall back to the letter placeholder when the icon data can't be decoded
const iconFailed = ref(false)
watch(
    () => props.icon,
    () => {
        iconFailed.value = false
    }
)
</script>

<template>
    <AccordionItem
        :value="app.appName"
        :class="
            compact
                ? 'border-b border-card-background-separator last:border-b-0'
                : 'rounded-lg border border-card-background-separator overflow-hidden'
        "
        data-testid="statistics-app">
        <AccordionTrigger
            class="hover:no-underline [&[data-state=open]>div>.chevron]:rotate-180"
            :class="compact ? 'pl-3 pr-3 py-2' : 'pl-3 pr-6 py-3'">
            <!-- Application Header -->
            <div class="w-full min-w-0">
                <div class="flex justify-between items-center">
                    <div
                        class="flex items-center flex-1 min-w-0"
                        :class="compact ? 'gap-2' : 'gap-3'">
                        <!-- App Icon -->
                        <div v-if="icon && !iconFailed" class="shrink-0">
                            <img
                                :src="icon"
                                :alt="app.appName"
                                class="rounded"
                                :class="compact ? 'w-6 h-6' : 'w-10 h-10'"
                                @error="iconFailed = true" />
                        </div>
                        <div
                            v-else
                            class="shrink-0 bg-border rounded flex items-center justify-center"
                            :class="compact ? 'w-6 h-6' : 'w-10 h-10'">
                            <span
                                class="text-text-tertiary"
                                :class="compact ? 'text-[10px]' : 'text-xs'"
                                >{{ app.appName.charAt(0).toUpperCase() }}</span
                            >
                        </div>
                        <div
                            class="flex flex-col flex-1 min-w-0 items-start"
                            :class="compact ? 'gap-1' : 'gap-1.5'">
                            <h3
                                class="font-semibold text-text-primary truncate max-w-full"
                                :class="compact ? 'text-xs leading-4' : ''">
                                {{ app.appName }}
                            </h3>

                            <Progress
                                :modelValue="Math.min(app.percentage, 100)"
                                class="w-full"
                                :class="compact ? 'h-1' : ''" />
                        </div>
                    </div>
                    <div
                        class="flex justify-end items-center shrink-0"
                        :class="compact ? 'pl-3 pr-2' : 'gap-3 px-4 min-w-12'">
                        <div class="text-right shrink-0">
                            <div
                                class="font-medium text-text-secondary tabular-nums"
                                :class="compact ? 'text-xs leading-4' : 'text-sm'">
                                {{ app.percentage.toFixed(1) }}%
                            </div>
                            <div
                                class="text-text-tertiary tabular-nums"
                                :class="compact ? 'text-[10px] leading-4' : 'text-xs'">
                                {{ app.formattedTime }}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <template #icon>
                <svg
                    class="chevron shrink-0 text-text-tertiary transition-transform duration-200"
                    :class="compact ? 'h-4 w-4' : 'h-5 w-5'"
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor">
                    <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M19 9l-7 7-7-7" />
                </svg>
            </template>
        </AccordionTrigger>

        <AccordionContent class="pb-0">
            <!-- Window Titles / URLs -->
            <div
                class="border-t border-card-background-separator"
                :class="compact ? 'py-2 px-3' : 'py-3 px-4'">
                <div :class="compact ? 'space-y-1' : 'space-y-1.5'">
                    <div v-for="(item, index) in app.items" :key="index">
                        <div class="flex justify-between items-start gap-3">
                            <span
                                class="text-text-primary flex-1 mr-2 break-all"
                                :class="compact ? 'text-xs' : 'text-sm'">
                                {{ item.label || 'Unknown' }}
                            </span>
                            <span
                                class="text-text-tertiary shrink-0 tabular-nums"
                                :class="compact ? 'text-[10px]' : 'text-xs'">
                                {{ item.formattedTime }}
                            </span>
                            <span
                                class="font-medium text-text-secondary shrink-0 tabular-nums"
                                :class="compact ? 'text-[10px]' : 'text-xs'">
                                {{ item.percentage.toFixed(1) }}%
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </AccordionContent>
    </AccordionItem>
</template>
