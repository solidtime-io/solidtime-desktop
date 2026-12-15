import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { CommandPaletteGroup } from '@solidtime/ui'
import { currentMembershipId, useMyMemberships } from './myMemberships.ts'
import { themeSetting, type themeOption } from './theme.ts'
import { useTimer } from '@solidtime/composables'
import {
    createNavigationCommands,
    createOrganizationCommands,
    createThemeCommands,
    createTimerCommands,
    type DesktopCommandGroup,
} from './commandPaletteCommands.ts'

// Global state (singleton — shared across all useCommandPalette() calls)
const isOpen = ref(false)
const searchTerm = ref('')

const GROUP_CONFIG: { id: DesktopCommandGroup; heading: string }[] = [
    { id: 'timer', heading: 'Timer' },
    { id: 'navigation', heading: 'Navigation' },
    { id: 'organization', heading: 'Organization' },
    { id: 'theme', heading: 'Theme' },
]

export function useCommandPalette() {
    const router = useRouter()
    const { isActive, lastTimeEntry, startTimer, stopTimer, continueLastTimer } = useTimer()
    const { memberships, currentOrganizationId } = useMyMemberships()

    function closePaletteAfterAction() {
        isOpen.value = false
    }

    function navigate(path: string) {
        closePaletteAfterAction()
        router.push(path)
    }

    function setTheme(theme: themeOption) {
        themeSetting.value = theme
        closePaletteAfterAction()
    }

    function handleSwitchOrganization(organizationId: string) {
        const membership = memberships.value.find((m) => m.organization.id === organizationId)
        if (membership) {
            currentMembershipId.value = membership.id
        }
        closePaletteAfterAction()
    }

    const hasLastEntry = computed(() => !!lastTimeEntry.value?.start)

    const groups = computed<CommandPaletteGroup[]>(() =>
        GROUP_CONFIG.map((config) => {
            let commands = []
            switch (config.id) {
                case 'timer':
                    commands = createTimerCommands(
                        {
                            startTimer: () => {
                                closePaletteAfterAction()
                                startTimer()
                            },
                            stopTimer: () => {
                                closePaletteAfterAction()
                                return stopTimer()
                            },
                            continueLastTimer: () => {
                                closePaletteAfterAction()
                                continueLastTimer()
                            },
                        },
                        {
                            isActive: () => isActive.value,
                            hasLastEntry: () => hasLastEntry.value,
                        }
                    )
                    break
                case 'navigation':
                    commands = createNavigationCommands(navigate)
                    break
                case 'organization':
                    commands = createOrganizationCommands(
                        memberships.value.map((m) => ({
                            id: m.organization.id,
                            name: m.organization.name,
                        })),
                        currentOrganizationId.value,
                        handleSwitchOrganization
                    )
                    break
                case 'theme':
                    commands = createThemeCommands(setTheme)
                    break
            }
            return {
                id: config.id,
                heading: config.heading,
                commands: commands.filter((cmd) => !cmd.condition || cmd.condition()),
            }
        })
    )

    function openPalette() {
        isOpen.value = true
    }

    function closePalette() {
        isOpen.value = false
    }

    function togglePalette() {
        isOpen.value = !isOpen.value
    }

    return {
        isOpen,
        searchTerm,
        groups,
        openPalette,
        closePalette,
        togglePalette,
    }
}
