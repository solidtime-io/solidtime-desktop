<script setup lang="ts">
import {
    ClockIcon,
    CalendarIcon,
    Cog6ToothIcon,
    ChartPieIcon,
    ArrowDownTrayIcon,
} from '@heroicons/vue/24/outline'
import { useRouter, useRoute } from 'vue-router'
import { computed } from 'vue'
import {
    Button,
    PrimaryButton,
    LoadingSpinner,
    TooltipProvider,
    Tooltip,
    TooltipTrigger,
    TooltipContent,
    Popover,
    PopoverTrigger,
    PopoverContent,
} from '@solidtime/ui'
import {
    installingUpdate,
    installUpdate,
    updateInstallsAutomatically,
    updateReady,
    updateVersion,
} from '../utils/appUpdate.ts'
import { autoInstallUpdatesEnabled } from '../utils/settings.ts'

const router = useRouter()
const route = useRoute()

const navItems = [
    {
        name: 'Time',
        path: '/time',
        icon: ClockIcon,
    },
    {
        name: 'Calendar',
        path: '/calendar',
        icon: CalendarIcon,
    },
    {
        name: 'Statistics',
        path: '/statistics',
        icon: ChartPieIcon,
    },
    {
        name: 'Settings',
        path: '/settings',
        icon: Cog6ToothIcon,
    },
]

const currentPath = computed(() => route?.path || '/')

function isActive(path: string) {
    return currentPath.value === path
}

function navigateTo(path: string, event?: MouseEvent) {
    router.push(path)
    // A pointer click leaves the button focused. Unlike the web app, where the
    // sidebar is re-rendered on every page visit, this sidebar persists, so a
    // dialog (command palette, modal) opened later would restore focus to this
    // stale button on close and show its focus ring and tooltip. Keyboard
    // activation (event.detail === 0) keeps focus for accessibility.
    if (event?.detail && event.currentTarget instanceof HTMLElement) {
        event.currentTarget.blur()
    }
}

const updateInstallMessage = computed(() =>
    updateInstallsAutomatically.value
        ? 'It installs automatically when you quit the app.'
        : 'Automatic installation was off when this update downloaded. Use Restart & Update.'
)

const updatePreferenceChanged = computed(
    () =>
        updateInstallsAutomatically.value !== null &&
        autoInstallUpdatesEnabled.value !== updateInstallsAutomatically.value
)
</script>

<template>
    <TooltipProvider :ignoreNonKeyboardFocus="true">
        <div
            class="w-12 bg-background flex flex-col items-center py-3"
            data-testid="sidebar-navigation">
            <Tooltip v-for="item in navItems" :key="item.path">
                <TooltipTrigger asChild>
                    <Button
                        variant="ghost"
                        :class="[
                            'transition-colors text-text-tertiary w-9 h-9 [&_svg]:size-5',
                            isActive(item.path) &&
                                'text-text-primary shadow-xs bg-quaternary hover:!bg-quaternary',
                        ]"
                        @click="navigateTo(item.path, $event)">
                        <component :is="item.icon" class="w-16 h-16"></component>
                    </Button>
                </TooltipTrigger>
                <TooltipContent side="right">
                    <p>{{ item.name }}</p>
                </TooltipContent>
            </Tooltip>
            <Popover v-if="updateReady">
                <PopoverTrigger asChild>
                    <Button
                        variant="ghost"
                        data-testid="sidebar-update-button"
                        class="relative mt-auto transition-colors text-text-tertiary w-9 h-9 [&_svg]:size-5">
                        <ArrowDownTrayIcon class="w-16 h-16"></ArrowDownTrayIcon>
                        <span
                            data-testid="update-ready-dot"
                            class="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500"></span>
                    </Button>
                </PopoverTrigger>
                <PopoverContent
                    side="right"
                    class="z-50 w-64 rounded-md border border-card-background-separator bg-card-background p-4 shadow-md">
                    <div class="text-sm font-medium text-text-primary mb-1">
                        Update{{ updateVersion ? ` ${updateVersion}` : '' }} ready
                    </div>
                    <p class="text-xs text-muted-foreground mb-3">
                        {{ updateInstallMessage }}
                        <span v-if="updatePreferenceChanged">
                            Your new preference applies to future updates.
                        </span>
                    </p>
                    <PrimaryButton
                        class="w-full justify-center"
                        :disabled="installingUpdate"
                        @click="installUpdate">
                        <div class="flex items-center">
                            <LoadingSpinner v-if="installingUpdate"></LoadingSpinner>
                            <span>{{
                                installingUpdate ? 'Restarting...' : 'Restart & Update'
                            }}</span>
                        </div>
                    </PrimaryButton>
                </PopoverContent>
            </Popover>
        </div>
    </TooltipProvider>
</template>
