import { describe, it, expect, vi } from 'vitest'
import {
    createNavigationCommands,
    createOrganizationCommands,
    createThemeCommands,
    createTimerCommands,
} from '../commandPaletteCommands'

describe('commandPaletteCommands', () => {
    it('creates navigation commands for all desktop routes', () => {
        const navigate = vi.fn()
        const commands = createNavigationCommands(navigate)

        expect(commands.map((c) => c.id)).toEqual([
            'nav-time',
            'nav-calendar',
            'nav-statistics',
            'nav-settings',
        ])

        commands[0]!.action()
        expect(navigate).toHaveBeenCalledWith('/time')
    })

    it('shows start/continue when inactive and stop when active', () => {
        const actions = { startTimer: vi.fn(), stopTimer: vi.fn(), continueLastTimer: vi.fn() }

        const inactive = createTimerCommands(actions, {
            isActive: () => false,
            hasLastEntry: () => true,
        }).filter((c) => !c.condition || c.condition())
        expect(inactive.map((c) => c.id)).toEqual(['timer-start', 'timer-continue'])

        const active = createTimerCommands(actions, {
            isActive: () => true,
            hasLastEntry: () => true,
        }).filter((c) => !c.condition || c.condition())
        expect(active.map((c) => c.id)).toEqual(['timer-stop'])

        const fresh = createTimerCommands(actions, {
            isActive: () => false,
            hasLastEntry: () => false,
        }).filter((c) => !c.condition || c.condition())
        expect(fresh.map((c) => c.id)).toEqual(['timer-start'])
    })

    it('creates theme commands', () => {
        const setTheme = vi.fn()
        const commands = createThemeCommands(setTheme)

        expect(commands.map((c) => c.id)).toEqual(['theme-light', 'theme-dark', 'theme-system'])
        commands[1]!.action()
        expect(setTheme).toHaveBeenCalledWith('dark')
    })

    it('creates organization switch commands excluding the current one', () => {
        const switchOrg = vi.fn()
        const orgs = [
            { id: 'org-1', name: 'Acme' },
            { id: 'org-2', name: 'Globex' },
        ]

        const commands = createOrganizationCommands(orgs, 'org-1', switchOrg)
        expect(commands.map((c) => c.id)).toEqual(['org-switch-org-2'])

        commands[0]!.action()
        expect(switchOrg).toHaveBeenCalledWith('org-2')
    })

    it('returns no organization commands for a single organization', () => {
        expect(
            createOrganizationCommands([{ id: 'org-1', name: 'Acme' }], 'org-1', vi.fn())
        ).toEqual([])
    })
})
