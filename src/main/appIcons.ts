import { ipcMain, app, net, BrowserWindow } from 'electron'
import * as fs from 'fs/promises'
import * as path from 'path'
import { resolveLinuxAppIconDataUrl } from './activity/linuxAppIcon'
import { findIconUrl } from './faviconLinks'
import { downscaleIconDataUrl, downscaleIconPng } from './iconDownscale'

// Lazy-load x-win module with detailed error reporting
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let xWinModule: any = null
let xWinLoadError: Error | null = null

async function loadXWinModule() {
    if (xWinModule) return xWinModule
    if (xWinLoadError) throw xWinLoadError

    try {
        console.log('=== appIcons: ATTEMPTING TO LOAD @miniben90/x-win ===')
        xWinModule = await import('@miniben90/x-win')
        console.log('=== appIcons: @miniben90/x-win LOADED SUCCESSFULLY ===')
        return xWinModule
    } catch (error) {
        console.error('=== appIcons: FAILED TO LOAD @miniben90/x-win ===')
        console.error('Error:', error instanceof Error ? error.message : String(error))
        xWinLoadError = error instanceof Error ? error : new Error(String(error))
        throw xWinLoadError
    }
}

// Cached icons are kept until a newer capture replaces them; apps are often not
// running when their history is viewed, so an expired icon could not be refetched.
const ICON_REFRESH_DAYS = 7
// How long the tracker waits before trying to capture the same app's icon again
const CAPTURE_RETRY_MS = 10 * 60 * 1000
const FAVICON_TIMEOUT_MS = 3000
const FAVICON_MISS_RETRY_MS = 24 * 60 * 60 * 1000
const DAY_MS = 1000 * 60 * 60 * 24

// Icons read or captured this session, including ones that can't be written to
// the PNG disk cache (e.g. SVG icons on Linux)
const memoryCache = new Map<string, string>()
// When each icon in memoryCache was captured, so the tracker knows when to refresh it
const capturedAt = new Map<string, number>()
const lastCaptureAttempt = new Map<string, number>()
const faviconMisses = new Map<string, number>()

function getIconCacheDir(): string {
    return path.join(app.getPath('userData'), 'app-icons')
}

/**
 * Ensure the icon cache directory exists
 */
async function ensureIconCacheDir(): Promise<void> {
    try {
        await fs.mkdir(getIconCacheDir(), { recursive: true })
    } catch (error) {
        console.error('Failed to create icon cache directory:', error)
    }
}

/**
 * Generate a safe filename from an app name
 */
function getSafeFilename(appName: string): string {
    // Prevent path traversal by extracting basename first
    const basename = path.basename(appName)
    return basename.replace(/[^a-z0-9]/gi, '_').toLowerCase() + '.png'
}

/**
 * Get the cached icon path for an app
 */
function getCachedIconPath(appName: string): string {
    return path.join(getIconCacheDir(), getSafeFilename(appName))
}

/**
 * Age of the cached icon in days, or null if there is none
 */
async function getCachedIconAgeDays(appName: string): Promise<number | null> {
    const captured = capturedAt.get(appName)
    if (captured !== undefined) return (Date.now() - captured) / DAY_MS
    try {
        const stats = await fs.stat(getCachedIconPath(appName))
        return (Date.now() - stats.mtimeMs) / DAY_MS
    } catch {
        return null
    }
}

/**
 * Remember an icon and write it to the disk cache if it is a PNG
 */
async function saveIconToCache(appName: string, fullSizeIconData: string): Promise<void> {
    // Icons are shown at 16-24px; keep them small in memory, on disk and over IPC
    const iconData = downscaleIconDataUrl(fullSizeIconData)
    memoryCache.set(appName, iconData)
    capturedAt.set(appName, Date.now())
    if (!iconData.startsWith('data:image/png;base64,')) return

    try {
        const iconPath = getCachedIconPath(appName)
        const buffer = Buffer.from(iconData.replace(/^data:image\/png;base64,/, ''), 'base64')

        // Validate PNG signature (89 50 4E 47 0D 0A 1A 0A)
        const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
        if (buffer.length < 8 || !buffer.subarray(0, 8).equals(pngSignature)) {
            throw new Error('Invalid PNG data')
        }

        await fs.writeFile(iconPath, buffer)
    } catch (error) {
        console.error('Failed to save icon to cache:', error)
    }
}

/**
 * Load an icon from the memory or disk cache, or null if there is none
 */
async function loadIconFromCache(appName: string): Promise<string | null> {
    const cached = memoryCache.get(appName)
    if (cached) return cached

    try {
        const iconPath = getCachedIconPath(appName)
        const stats = await fs.stat(iconPath)
        let buffer: Buffer = await fs.readFile(iconPath)
        // Icons cached before downscaling was added are full size; shrink and rewrite
        // them once, keeping the capture time so they are still refreshed on schedule
        const resized = downscaleIconPng(buffer)
        if (resized) {
            buffer = resized
            await fs
                .writeFile(iconPath, resized)
                .then(() => fs.utimes(iconPath, stats.atime, stats.mtime))
                .catch(() => {})
        }
        const dataUrl = `data:image/png;base64,${buffer.toString('base64')}`
        memoryCache.set(appName, dataUrl)
        capturedAt.set(appName, stats.mtimeMs)
        return dataUrl
    } catch {
        return null
    }
}

/**
 * Get app icon (from cache or fetch new)
 */
export async function getAppIcon(appName: string): Promise<string | null> {
    try {
        return (await loadIconFromCache(appName)) ?? (await fetchIconForApp(appName))
    } catch (error) {
        console.error(`Failed to get icon for ${appName}:`, error)
        return null
    }
}

/**
 * Fetch icon for a specific app by finding its window
 */
async function fetchIconForApp(appName: string): Promise<string | null> {
    if (process.platform === 'linux') {
        const dataUrl = await resolveLinuxAppIconDataUrl(appName)
        if (dataUrl) {
            await saveIconToCache(appName, dataUrl)
            return dataUrl
        }
    }

    try {
        const xWin = await loadXWinModule()
        const windows = await xWin.openWindowsAsync()
        const matchingWindow = windows.find(
            (win) => win.info.name === appName || win.info.execName === appName
        )

        if (matchingWindow) {
            try {
                const iconInfo = matchingWindow.getIcon()
                if (iconInfo && iconInfo.data) {
                    await saveIconToCache(appName, iconInfo.data)
                    return memoryCache.get(appName) ?? iconInfo.data
                }
            } catch (iconError) {
                console.error(`Failed to extract icon for ${appName}:`, iconError)
            }
        }

        return null
    } catch (error) {
        console.error(`Failed to fetch icon for ${appName}:`, error)
        return null
    }
}

/**
 * Tell renderers that icons became available so they can retry earlier misses
 */
function notifyIconsChanged(appNames: string[]): void {
    for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) {
            window.webContents.send('appIconsChanged', appNames)
        }
    }
}

/**
 * Capture the icon of an app while it is in use, so it is available later when
 * the app may no longer be running. Called by the activity tracker on focus changes.
 */
export function captureAppIcon(appName: string): Promise<void> {
    if (!appName || appName === 'Unknown') return Promise.resolve()

    const lastAttempt = lastCaptureAttempt.get(appName)
    if (lastAttempt !== undefined && Date.now() - lastAttempt < CAPTURE_RETRY_MS) {
        return Promise.resolve()
    }
    lastCaptureAttempt.set(appName, Date.now())

    return (async () => {
        const ageDays = await getCachedIconAgeDays(appName)
        if (ageDays !== null && ageDays < ICON_REFRESH_DAYS) return

        const icon = await fetchIconForApp(appName)
        if (icon && ageDays === null) {
            notifyIconsChanged([appName])
        }
    })().catch((error) => {
        console.error(`Failed to capture icon for ${appName}:`, error)
    })
}

/**
 * Get multiple app icons
 * Optimized to fetch all open windows once and process in batch
 */
async function getAppIcons(appNames: string[]): Promise<Record<string, string | null>> {
    const icons: Record<string, string | null> = {}
    const appsNeedingFetch: string[] = []

    // First check cache for all apps
    await Promise.all(
        appNames.map(async (appName) => {
            const cached = await loadIconFromCache(appName)
            if (cached) {
                icons[appName] = cached
            } else {
                appsNeedingFetch.push(appName)
            }
        })
    )

    // If no apps need fetching, return cached results
    if (appsNeedingFetch.length === 0) {
        return icons
    }

    // On Linux, try desktop-entry lookup before the x-win window scan so we can
    // resolve icons for apps that aren't currently running and for windows that
    // x-win can't see on KDE Wayland.
    if (process.platform === 'linux') {
        await Promise.all(
            appsNeedingFetch.map(async (appName) => {
                const dataUrl = await resolveLinuxAppIconDataUrl(appName)
                if (!dataUrl) return
                await saveIconToCache(appName, dataUrl)
                icons[appName] = dataUrl
            })
        )
    }

    const remaining = appsNeedingFetch.filter((appName) => !(appName in icons))
    if (remaining.length === 0) {
        return icons
    }

    // Fetch all open windows once for all uncached apps
    try {
        const xWin = await loadXWinModule()
        const windows = await xWin.openWindowsAsync()

        // Process each app that needs fetching
        await Promise.all(
            remaining.map(async (appName) => {
                const matchingWindow = windows.find(
                    (win) => win.info.name === appName || win.info.execName === appName
                )

                if (matchingWindow) {
                    try {
                        const iconInfo = matchingWindow.getIcon()
                        if (iconInfo && iconInfo.data) {
                            await saveIconToCache(appName, iconInfo.data)
                            icons[appName] = memoryCache.get(appName) ?? iconInfo.data
                        } else {
                            icons[appName] = null
                        }
                    } catch (iconError) {
                        console.error(`Failed to extract icon for ${appName}:`, iconError)
                        icons[appName] = null
                    }
                } else {
                    // App not currently running
                    icons[appName] = null
                }
            })
        )
    } catch (error) {
        console.error('Failed to fetch open windows for icons:', error)
        // Fill remaining with null
        remaining.forEach((appName) => {
            if (!(appName in icons)) {
                icons[appName] = null
            }
        })
    }

    return icons
}

/**
 * Check if a string looks like a domain name
 */
function isDomain(name: string): boolean {
    return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(name)
}

const MAX_FAVICON_BYTES = 1_000_000

/** Downloads an icon as a data URL, or null when it isn't a usable image */
async function fetchIconImage(url: string): Promise<string | null> {
    if (url.startsWith('data:image/')) return url
    const response = await net.fetch(url, {
        headers: { Accept: 'image/*' },
        signal: AbortSignal.timeout(FAVICON_TIMEOUT_MS),
    })
    if (!response.ok) return null
    // Some sites answer missing files with an HTML page instead of a 404
    const contentType = response.headers.get('content-type')?.split(';')[0].trim() || ''
    if (
        contentType &&
        !contentType.startsWith('image/') &&
        contentType !== 'application/octet-stream'
    )
        return null

    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length === 0 || buffer.length > MAX_FAVICON_BYTES) return null
    const type = contentType.startsWith('image/') ? contentType : 'image/x-icon'
    return `data:${type};base64,${buffer.toString('base64')}`
}

/** The icon a site's homepage declares with <link rel="icon">, for sites without /favicon.ico */
async function fetchIconFromPage(domain: string): Promise<string | null> {
    const response = await net.fetch(`https://${domain}/`, {
        headers: { Accept: 'text/html' },
        signal: AbortSignal.timeout(FAVICON_TIMEOUT_MS),
    })
    if (!response.ok || !response.headers.get('content-type')?.includes('html')) return null
    const iconUrl = findIconUrl(await response.text(), response.url || `https://${domain}/`)
    return iconUrl ? fetchIconImage(iconUrl) : null
}

/**
 * Fetch a domain's favicon: /favicon.ico, else the icon its homepage links to
 */
async function fetchFavicon(domain: string): Promise<string | null> {
    try {
        return (
            (await fetchIconImage(`https://${domain}/favicon.ico`)) ??
            (await fetchIconFromPage(domain))
        )
    } catch (error) {
        console.error(`Failed to fetch favicon for ${domain}:`, error)
        return null
    }
}

/**
 * Get favicon for a domain (from cache or fetch)
 */
async function getFavicon(domain: string): Promise<string | null> {
    const safeName = domain.replace(/[^a-z0-9.]/gi, '_').toLowerCase()
    const cachePath = path.join(getIconCacheDir(), `favicon_${safeName}.txt`)

    try {
        return await fs.readFile(cachePath, 'utf-8')
    } catch {
        // Not cached
    }

    const lastMiss = faviconMisses.get(domain)
    if (lastMiss !== undefined && Date.now() - lastMiss < FAVICON_MISS_RETRY_MS) return null

    const iconData = await fetchFavicon(domain)
    if (!iconData) {
        faviconMisses.set(domain, Date.now())
        return null
    }
    try {
        await fs.writeFile(cachePath, iconData, 'utf-8')
    } catch (error) {
        console.error(`Failed to cache favicon for ${domain}:`, error)
    }
    return iconData
}

/**
 * Get icons for a list of app names. Names that look like domains (e.g. "zoom.us")
 * get their native app icon first and fall back to the site's favicon.
 */
async function getIcons(names: string[]): Promise<Record<string, string | null>> {
    const icons = await getAppIcons(names)

    await Promise.all(
        names
            .filter((name) => !icons[name] && isDomain(name))
            .map(async (domain) => {
                icons[domain] = await getFavicon(domain)
            })
    )

    return icons
}

/**
 * Clear icon cache
 */
async function clearIconCache(): Promise<void> {
    memoryCache.clear()
    capturedAt.clear()
    lastCaptureAttempt.clear()
    faviconMisses.clear()
    try {
        const files = await fs.readdir(getIconCacheDir())
        await Promise.all(files.map((file) => fs.unlink(path.join(getIconCacheDir(), file))))
    } catch (error) {
        console.error('Failed to clear icon cache:', error)
    }
}

/**
 * Register IPC handlers for app icons
 */
export function registerAppIconHandlers(): void {
    // Ensure cache directory exists
    ensureIconCacheDir()

    // Get single app icon
    ipcMain.handle('getAppIcon', async (_event, appName: string) => {
        // Validate input
        if (typeof appName !== 'string' || appName.length === 0 || appName.length > 255) {
            throw new Error('Invalid app name')
        }
        return await getAppIcon(appName)
    })

    // Get icons for app names; domain-like names fall back to favicons
    ipcMain.handle('getIcons', async (_event, names: string[]) => {
        if (!Array.isArray(names) || names.length > 100) {
            throw new Error('Invalid names array')
        }
        for (const name of names) {
            if (typeof name !== 'string' || name.length === 0 || name.length > 255) {
                throw new Error('Invalid name in array')
            }
        }
        return await getIcons(names)
    })

    // Clear icon cache
    ipcMain.handle('clearIconCache', async () => {
        await clearIconCache()
        return { success: true }
    })
}
