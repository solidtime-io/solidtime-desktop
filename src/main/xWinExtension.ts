import { app, ipcMain } from 'electron'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { startActivityTracking, stopActivityTracking } from './activityTracker'
import { getActivityTrackingSupport, getLinuxDesktopContext } from './activityTrackingSupport'
import { logger } from './logger'
import { getAppSettings } from './settings'

/**
 * GNOME Wayland lets no app read the focused window, so x-win ships a small
 * GNOME Shell extension that reports it over D-Bus. GNOME Shell only picks up
 * a newly installed extension after the next login, so setup is:
 *
 * - missing: no extension files on disk
 * - restart: files written, GNOME Shell has not loaded them yet (log out and back in)
 * - disabled: GNOME Shell knows the extension, but it is turned off
 * - ready: loaded and enabled
 * - error: GNOME Shell reports an error, or could not be asked
 *
 * After Install, solidtime turns the extension on by itself the first time it
 * finds GNOME Shell has loaded it, so the user only has to log out and back in.
 */
export type XWinExtensionState = 'missing' | 'restart' | 'disabled' | 'ready' | 'error'

export interface XWinExtensionStatus {
    applicable: boolean
    state: XWinExtensionState
    error?: string
}

export interface XWinExtensionActionResult {
    success: boolean
    status: XWinExtensionStatus
    error?: string
}

export const XWIN_EXTENSION_UUID = 'x-win@miniben90.org'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let xWinModule: any = null

async function loadXWinModule() {
    if (xWinModule) return xWinModule

    try {
        xWinModule = await import('@miniben90/x-win')
        return xWinModule
    } catch (error) {
        logger.error('Failed to load @miniben90/x-win extension helpers:', error)
        throw error instanceof Error ? error : new Error(String(error))
    }
}

export function getXWinExtensionContext(
    platform: NodeJS.Platform = process.platform,
    env: NodeJS.ProcessEnv = process.env,
    arch: string = process.arch
) {
    const desktopContext = getLinuxDesktopContext(platform, env)
    const support = getActivityTrackingSupport(platform, arch, env)

    return {
        currentDesktop: desktopContext.currentDesktop,
        sessionType: desktopContext.sessionType,
        applicable:
            support.supported &&
            desktopContext.isLinux &&
            desktopContext.isWayland &&
            desktopContext.isGnome,
    }
}

/**
 * Where x-win writes the extension. x-win uses $HOME rather than
 * $XDG_DATA_HOME, which inside Flatpak points into the sandbox.
 */
export function getXWinExtensionDir(env: NodeJS.ProcessEnv = process.env): string | null {
    if (!env.HOME) return null
    return path.join(env.HOME, '.local', 'share', 'gnome-shell', 'extensions', XWIN_EXTENSION_UUID)
}

export function resolveXWinExtensionState(facts: {
    loaded: boolean
    enabled: boolean
    filesOnDisk: boolean
}): Exclude<XWinExtensionState, 'error'> {
    if (facts.loaded && facts.enabled) return 'ready'
    if (facts.loaded) return 'disabled'
    if (facts.filesOnDisk) return 'restart'
    return 'missing'
}

function errorMessage(error: unknown, fallback: string): string {
    return error instanceof Error && error.message ? error.message : fallback
}

// Set by Install, so the extension is turned on once GNOME Shell has loaded it.
function pendingEnableMarker(): string {
    return path.join(app.getPath('userData'), 'gnome-extension-pending-enable')
}

function setPendingEnable(pending: boolean): void {
    try {
        if (pending) {
            writeFileSync(pendingEnableMarker(), '')
        } else {
            rmSync(pendingEnableMarker(), { force: true })
        }
    } catch (error) {
        logger.warn('Unable to update the GNOME extension setup marker:', error)
    }
}

async function restartActivityTrackingIfEnabled(): Promise<void> {
    const settings = await getAppSettings()
    if (!settings.activityTrackingEnabled) {
        return
    }

    await stopActivityTracking()
    await startActivityTracking()
}

async function readState(): Promise<XWinExtensionStatus> {
    const dir = getXWinExtensionDir()
    const filesOnDisk = dir !== null && existsSync(path.join(dir, 'metadata.json'))

    try {
        const xWin = await loadXWinModule()
        const loaded = Boolean(xWin.isInstalledExtension())
        const enabled = loaded && Boolean(xWin.isEnabledExtension())
        return {
            applicable: true,
            state: resolveXWinExtensionState({ loaded, enabled, filesOnDisk }),
        }
    } catch (error) {
        logger.error('Unable to inspect the GNOME extension:', error)
        return {
            applicable: true,
            state: 'error',
            error: errorMessage(error, 'Could not ask GNOME Shell about the extension.'),
        }
    }
}

async function enable(): Promise<XWinExtensionActionResult> {
    try {
        const xWin = await loadXWinModule()
        xWin.enableExtension()
    } catch (error) {
        logger.error('Unable to enable the GNOME extension:', error)
        return {
            success: false,
            status: await readState(),
            error: errorMessage(error, 'Could not turn on the GNOME extension.'),
        }
    }

    const status = await readState()
    if (status.state === 'ready') {
        setPendingEnable(false)
        await restartActivityTrackingIfEnabled()
        return { success: true, status }
    }
    return {
        success: false,
        status,
        error: status.error ?? 'Could not turn on the GNOME extension.',
    }
}

export async function getXWinExtensionStatus(): Promise<XWinExtensionStatus> {
    if (!getXWinExtensionContext().applicable) {
        return { applicable: false, state: 'missing' }
    }

    const status = await readState()
    if (status.state === 'ready') {
        setPendingEnable(false)
    } else if (status.state === 'disabled' && existsSync(pendingEnableMarker())) {
        // First start after the login that followed Install.
        logger.info('Turning on the GNOME extension installed earlier')
        return (await enable()).status
    }
    return status
}

export async function installXWinExtension(): Promise<XWinExtensionActionResult> {
    if (!getXWinExtensionContext().applicable) {
        return {
            success: false,
            status: { applicable: false, state: 'missing' },
            error: 'The GNOME extension is only needed on GNOME Wayland.',
        }
    }

    try {
        const xWin = await loadXWinModule()
        xWin.installExtension()
    } catch (error) {
        logger.error('Unable to install the GNOME extension:', error)
        return {
            success: false,
            status: await readState(),
            error: errorMessage(error, 'Could not install the GNOME extension.'),
        }
    }

    setPendingEnable(true)
    const status = await getXWinExtensionStatus()
    return { success: status.state !== 'error', status, error: status.error }
}

export async function enableXWinExtension(): Promise<XWinExtensionActionResult> {
    if (!getXWinExtensionContext().applicable) {
        return {
            success: false,
            status: { applicable: false, state: 'missing' },
            error: 'The GNOME extension is only needed on GNOME Wayland.',
        }
    }
    return enable()
}

export function registerXWinExtensionHandlers(): void {
    ipcMain.handle('getXWinExtensionStatus', () => getXWinExtensionStatus())
    ipcMain.handle('installXWinExtension', () => installXWinExtension())
    ipcMain.handle('enableXWinExtension', () => enableXWinExtension())

    // Finish a setup that was waiting for the user to log out and back in,
    // without waiting for them to open the settings.
    if (getXWinExtensionContext().applicable) {
        void getXWinExtensionStatus().catch((error) =>
            logger.error('Unable to check the GNOME extension at startup:', error)
        )
    }
}
