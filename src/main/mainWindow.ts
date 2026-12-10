import { join } from 'path'
import {
    app,
    autoUpdater as nativeAutoUpdater,
    BrowserWindow,
    ipcMain,
    nativeTheme,
    shell,
} from 'electron'
import { is } from '@electron-toolkit/utils'
import { isE2ETesting } from './env'

let mainWindowInstance: BrowserWindow | null = null

// Background and symbol colors for the Windows native window controls overlay,
// kept in sync with the app's top bar (`bg-background dark:bg-primary`).
const TITLE_BAR_OVERLAY_COLORS = {
    dark: { color: '#1c1c1c', symbolColor: '#ffffff' },
    light: { color: '#f5f5f5', symbolColor: '#18181b' },
} as const

// Best guess at the theme before the renderer loads: the OS preference.
// This matches when the when 'system' is configured as a theme, otherwise
// it may flash because the theme state is currently only in the renderer
function initialOverlayTheme(): 'dark' | 'light' {
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
}

export function getMainWindow(): BrowserWindow | null {
    return mainWindowInstance
}

export function initializeMainWindow(icon: string) {
    const mainWindow = new BrowserWindow({
        width: 800,
        minWidth: 400,
        trafficLightPosition: { x: 14, y: 13 },
        minHeight: 400,
        height: 800,
        show: false,
        backgroundColor: '#0f1011',
        titleBarStyle: 'hidden',
        // expose window controls in Windows/Linux
        ...(process.platform !== 'darwin'
            ? { titleBarOverlay: TITLE_BAR_OVERLAY_COLORS[initialOverlayTheme()] }
            : {}),
        autoHideMenuBar: true,
        ...(process.platform === 'linux' ? { icon } : {}),
        webPreferences: {
            preload: join(__dirname, '../preload/main.mjs'),
            sandbox: false,
            // The hidden main window drives requests for the mini widget and
            // tray — without this, Chromium suspends it and timer actions stall
            backgroundThrottling: false,
            // The vite dev server causes CORS issues, so we disable webSecurity in development mode
            webSecurity: process.env.NODE_ENV !== 'development',
        },
    })

    app.on('activate', () => {
        if (!isE2ETesting()) {
            mainWindow.show()
            mainWindow.focus()
        }
    })

    let forcequit = false
    mainWindow.on('close', (event) => {
        if (forcequit === false) {
            event.preventDefault()
            mainWindow.hide()
        }
    })
    app.on('before-quit', () => {
        forcequit = true
    })
    nativeAutoUpdater.on('before-quit-for-update', () => {
        forcequit = true
    })

    let shownAtStartup = false
    const showAtStartup = () => {
        if (shownAtStartup || isE2ETesting()) return
        shownAtStartup = true
        mainWindow.show()
    }
    mainWindow.once('ready-to-show', showAtStartup)
    // Wayland compositors send no frame callbacks to a window that was never
    // mapped, so ready-to-show may not fire there; fall back to the page load.
    mainWindow.webContents.once('did-finish-load', () => setTimeout(showAtStartup, 500))

    mainWindowInstance = mainWindow
    return mainWindow
}

// Set by the login screen's "use the in-app browser" link; see openLoginWindow
const IN_APP_LOGIN_WINDOW_NAME = 'solidtime-in-app-login'

let authWindow: BrowserWindow | null = null

/**
 * Open OAuth URLs in an inline BrowserWindow instead of the system browser
 * when the solidtime:// protocol handler can't route back to this process
 * (dev mode, or macOS/Windows installs without a registered handler), or
 * when the user asks for it because the system browser didn't open.
 * The window intercepts the solidtime://oauth/callback redirect and
 * forwards it to the renderer as a deeplink.
 */
function openAuthWindow(url: string, mainWindow: BrowserWindow): void {
    // Reuse the window if the user clicks log in again
    if (authWindow && !authWindow.isDestroyed()) {
        authWindow.loadURL(url)
        authWindow.focus()
        return
    }

    authWindow = new BrowserWindow({
        width: 800,
        height: 700,
        parent: mainWindow,
        modal: false,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
        },
    })

    const win = authWindow
    win.on('closed', () => {
        if (authWindow === win) authWindow = null
    })
    win.loadURL(url)

    // Catch the solidtime:// callback whether it arrives as a navigation or a redirect
    const forwardCallback = (event: Electron.Event, navUrl: string) => {
        if (navUrl.startsWith('solidtime://')) {
            // Without this Chromium also hands the URL to the OS protocol handler,
            // which delivers the same callback a second time
            event.preventDefault()
            mainWindow.webContents.send('openDeeplink', navUrl)
            win.close()
        }
    }
    win.webContents.on('will-navigate', forwardCallback)
    win.webContents.on('will-redirect', forwardCallback)
}

export function registerMainWindowListeners(mainWindow: BrowserWindow) {
    ipcMain.on('startTimer', () => {
        mainWindow.webContents.send('startTimer')
    })
    ipcMain.on('stopTimer', () => {
        mainWindow.webContents.send('stopTimer')
    })
    ipcMain.on('startBreak', () => {
        mainWindow.webContents.send('startBreak')
    })
    ipcMain.on('resumeAfterBreak', () => {
        mainWindow.webContents.send('resumeAfterBreak')
    })
    ipcMain.on('showMainWindow', () => {
        if (mainWindow && !isE2ETesting()) {
            mainWindow.show()
            mainWindow.focus()
        }
    })
    ipcMain.on('setTitleBarOverlay', (_event, theme: 'dark' | 'light') => {
        // macOS uses native traffic lights (no overlay). Windows and Linux both
        // enable the overlay in the constructor, so keep it in sync with the theme.
        if (process.platform === 'darwin' || mainWindow.isDestroyed()) return
        try {
            mainWindow.setTitleBarOverlay(TITLE_BAR_OVERLAY_COLORS[theme])
        } catch {
            // The overlay may not be active on some Linux window managers;
            // setTitleBarOverlay throws in that case, so treat it as a no-op.
        }
    })

    mainWindow.webContents.setWindowOpenHandler((details) => {
        if (
            details.url.includes('/oauth/authorize') &&
            (is.dev ||
                details.frameName === IN_APP_LOGIN_WINDOW_NAME ||
                // On Linux the check depends on xdg-settings matching our .desktop
                // name and is unreliable; the login screen's in-app link covers it
                (process.platform !== 'linux' && !app.isDefaultProtocolClient('solidtime')))
        ) {
            openAuthWindow(details.url, mainWindow)
        } else {
            shell.openExternal(details.url)
        }
        return { action: 'deny' }
    })
}
