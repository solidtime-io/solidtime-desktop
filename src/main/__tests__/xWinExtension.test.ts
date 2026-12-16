import { describe, expect, it, vi } from 'vitest'
import { getActivityTrackingSupport } from '../activityTrackingSupport'

vi.mock('electron', () => ({
    app: { getPath: vi.fn(() => '/tmp') },
    ipcMain: {
        handle: vi.fn(),
    },
}))

vi.mock('../activityTracker', () => ({
    startActivityTracking: vi.fn(),
    stopActivityTracking: vi.fn(),
}))

vi.mock('../settings', () => ({
    getAppSettings: vi.fn(),
}))

import {
    getXWinExtensionContext,
    getXWinExtensionDir,
    resolveXWinExtensionState,
} from '../xWinExtension'

describe('getXWinExtensionContext', () => {
    it('detects Ubuntu GNOME Wayland sessions as applicable', () => {
        const context = getXWinExtensionContext(
            'linux',
            {
                XDG_CURRENT_DESKTOP: 'ubuntu:GNOME',
                XDG_SESSION_TYPE: 'wayland',
            },
            'x64'
        )

        expect(context.applicable).toBe(true)
        expect(context.currentDesktop).toBe('ubuntu:GNOME')
        expect(context.sessionType).toBe('wayland')
    })

    it('does not apply on X11 sessions', () => {
        const context = getXWinExtensionContext('linux', {
            XDG_CURRENT_DESKTOP: 'ubuntu:GNOME',
            XDG_SESSION_TYPE: 'x11',
        })

        expect(context.applicable).toBe(false)
    })

    it('does not apply on KDE Wayland sessions', () => {
        const context = getXWinExtensionContext('linux', {
            XDG_CURRENT_DESKTOP: 'KDE',
            XDG_SESSION_TYPE: 'wayland',
        })

        expect(context.applicable).toBe(false)
    })

    it('does not apply outside Linux', () => {
        const context = getXWinExtensionContext('darwin', {
            XDG_CURRENT_DESKTOP: 'GNOME',
            XDG_SESSION_TYPE: 'wayland',
        })

        expect(context.applicable).toBe(false)
    })

    it('does not apply on Linux ARM64 GNOME Wayland sessions', () => {
        const context = getXWinExtensionContext(
            'linux',
            {
                XDG_CURRENT_DESKTOP: 'ubuntu:GNOME',
                XDG_SESSION_TYPE: 'wayland',
            },
            'arm64'
        )

        expect(context.applicable).toBe(false)
    })
})

describe('getActivityTrackingSupport', () => {
    it('treats DESKTOP_SESSION GNOME Wayland as supported', () => {
        const support = getActivityTrackingSupport('linux', 'x64', {
            DESKTOP_SESSION: 'gnome',
            XDG_SESSION_TYPE: 'wayland',
        } as NodeJS.ProcessEnv)

        expect(support.supported).toBe(true)
    })
})

describe('resolveXWinExtensionState', () => {
    it('is missing when nothing is installed', () => {
        expect(
            resolveXWinExtensionState({ loaded: false, enabled: false, filesOnDisk: false })
        ).toBe('missing')
    })

    it('waits for a new login when the files exist but GNOME Shell has not loaded them', () => {
        expect(
            resolveXWinExtensionState({ loaded: false, enabled: false, filesOnDisk: true })
        ).toBe('restart')
    })

    it('is disabled when GNOME Shell has loaded it but it is off', () => {
        expect(resolveXWinExtensionState({ loaded: true, enabled: false, filesOnDisk: true })).toBe(
            'disabled'
        )
    })

    it('is ready when loaded and enabled', () => {
        expect(resolveXWinExtensionState({ loaded: true, enabled: true, filesOnDisk: true })).toBe(
            'ready'
        )
    })
})

describe('getXWinExtensionDir', () => {
    it('uses HOME like x-win, not XDG_DATA_HOME', () => {
        expect(
            getXWinExtensionDir({ HOME: '/home/a', XDG_DATA_HOME: '/home/a/.var/app/x/data' })
        ).toBe('/home/a/.local/share/gnome-shell/extensions/x-win@miniben90.org')
    })
})
