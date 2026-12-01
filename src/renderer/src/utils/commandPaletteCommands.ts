import type { Component } from 'vue'
import {
    ArrowPathIcon,
    BuildingOfficeIcon,
    CalendarIcon,
    ChartPieIcon,
    ClockIcon,
    Cog6ToothIcon,
    ComputerDesktopIcon,
    MoonIcon,
    PlayIcon,
    StopIcon,
    SunIcon,
} from '@heroicons/vue/20/solid'

export type DesktopCommandGroup = 'timer' | 'navigation' | 'organization' | 'theme'

export interface DesktopCommand {
    id: string
    label: string
    icon?: Component
    keywords: string[]
    group: DesktopCommandGroup
    action: () => void | Promise<void>
    shortcut?: string
    condition?: () => boolean
    priority: number
}

export const GROUP_PRIORITIES: Record<DesktopCommandGroup, number> = {
    timer: 1000,
    navigation: 500,
    organization: 300,
    theme: 200,
}

export function createNavigationCommands(navigate: (path: string) => void): DesktopCommand[] {
    return [
        {
            id: 'nav-time',
            label: 'Go to Time',
            icon: ClockIcon,
            keywords: ['time', 'tracking', 'entries', 'timesheet'],
            group: 'navigation',
            action: () => navigate('/time'),
            priority: GROUP_PRIORITIES.navigation + 4,
        },
        {
            id: 'nav-calendar',
            label: 'Go to Calendar',
            icon: CalendarIcon,
            keywords: ['calendar', 'week', 'schedule'],
            group: 'navigation',
            action: () => navigate('/calendar'),
            priority: GROUP_PRIORITIES.navigation + 3,
        },
        {
            id: 'nav-statistics',
            label: 'Go to Statistics',
            icon: ChartPieIcon,
            keywords: ['statistics', 'reports', 'analytics', 'overview'],
            group: 'navigation',
            action: () => navigate('/statistics'),
            priority: GROUP_PRIORITIES.navigation + 2,
        },
        {
            id: 'nav-settings',
            label: 'Go to Settings',
            icon: Cog6ToothIcon,
            keywords: ['settings', 'configuration', 'preferences'],
            group: 'navigation',
            action: () => navigate('/settings'),
            priority: GROUP_PRIORITIES.navigation + 1,
        },
    ]
}

export function createTimerCommands(
    timerActions: {
        startTimer: () => void
        stopTimer: () => void | Promise<void>
        continueLastTimer: () => void
    },
    conditions: {
        isActive: () => boolean
        hasLastEntry: () => boolean
    }
): DesktopCommand[] {
    return [
        {
            id: 'timer-start',
            label: 'Start Timer',
            icon: PlayIcon,
            keywords: ['start', 'begin', 'track', 'timer'],
            group: 'timer',
            action: timerActions.startTimer,
            condition: () => !conditions.isActive(),
            priority: GROUP_PRIORITIES.timer + 10,
        },
        {
            id: 'timer-stop',
            label: 'Stop Timer',
            icon: StopIcon,
            keywords: ['stop', 'end', 'finish', 'timer'],
            group: 'timer',
            action: timerActions.stopTimer,
            condition: conditions.isActive,
            priority: GROUP_PRIORITIES.timer + 10,
        },
        {
            id: 'timer-continue',
            label: 'Continue Last Time Entry',
            icon: ArrowPathIcon,
            keywords: ['continue', 'repeat', 'restart', 'last', 'previous'],
            group: 'timer',
            action: timerActions.continueLastTimer,
            condition: () => !conditions.isActive() && conditions.hasLastEntry(),
            priority: GROUP_PRIORITIES.timer + 4,
        },
    ]
}

export function createThemeCommands(
    setTheme: (theme: 'light' | 'dark' | 'system') => void
): DesktopCommand[] {
    return [
        {
            id: 'theme-light',
            label: 'Switch to Light Theme',
            icon: SunIcon,
            keywords: ['light', 'bright', 'day', 'theme'],
            group: 'theme',
            action: () => setTheme('light'),
            priority: GROUP_PRIORITIES.theme + 3,
        },
        {
            id: 'theme-dark',
            label: 'Switch to Dark Theme',
            icon: MoonIcon,
            keywords: ['dark', 'night', 'theme'],
            group: 'theme',
            action: () => setTheme('dark'),
            priority: GROUP_PRIORITIES.theme + 2,
        },
        {
            id: 'theme-system',
            label: 'Switch to System Theme',
            icon: ComputerDesktopIcon,
            keywords: ['system', 'auto', 'default', 'theme'],
            group: 'theme',
            action: () => setTheme('system'),
            priority: GROUP_PRIORITIES.theme + 1,
        },
    ]
}

export function createOrganizationCommands(
    organizations: { id: string; name: string }[],
    currentOrganizationId: string | null,
    switchOrganization: (organizationId: string) => void
): DesktopCommand[] {
    if (organizations.length <= 1) return []

    return organizations
        .filter((org) => org.id !== currentOrganizationId)
        .map((org) => ({
            id: `org-switch-${org.id}`,
            label: `Switch to ${org.name}`,
            icon: BuildingOfficeIcon,
            keywords: ['switch', 'organization', 'workspace', org.name.toLowerCase()],
            group: 'organization' as DesktopCommandGroup,
            action: () => switchOrganization(org.id),
            priority: GROUP_PRIORITIES.organization + 1,
        }))
}
