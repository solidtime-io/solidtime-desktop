import { computed, getCurrentInstance, onActivated, ref, watch, type Ref } from 'vue'
import { theme } from './theme.ts'

const ICON_SIZE = 32

// Websites are listed under their domain; only their favicons get a dark-mode version.
// Native app icons are designed for any background and stay untouched.
// App names that look like host names, e.g. "Code.exe" or "Node.js", end in a file extension
const FILE_EXTENSIONS = new Set(['exe', 'app', 'js', 'ts', 'py', 'sh', 'bin', 'jar', 'dll', 'msi'])

export function isDomain(name: string): boolean {
    if (
        !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,24}$/i.test(
            name
        )
    ) {
        return false
    }
    return !FILE_EXTENSIONS.has(name.slice(name.lastIndexOf('.') + 1).toLowerCase())
}

// Dark-mode versions of favicons, by source data URL (shared across components)
const darkVariants = new Map<string, Promise<string>>()

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image()
        image.onload = () => resolve(image)
        image.onerror = reject
        image.src = src
    })
}

/**
 * Favicons drawn dark on a transparent background (e.g. GitHub's black one)
 * disappear on the dark theme. Single-colour ones are recoloured light, the way
 * sites with a dark-mode favicon look; coloured ones get a light tile behind them.
 */
async function createDarkVariant(src: string): Promise<string> {
    try {
        const image = await loadImage(src)
        const canvas = document.createElement('canvas')
        canvas.width = ICON_SIZE
        canvas.height = ICON_SIZE
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) return src
        context.drawImage(image, 0, 0, ICON_SIZE, ICON_SIZE)
        const pixels = context.getImageData(0, 0, ICON_SIZE, ICON_SIZE)
        const data = pixels.data

        let visible = 0
        let opaque = 0
        let luminanceSum = 0
        let saturationSum = 0
        for (let i = 0; i < data.length; i += 4) {
            const alpha = data[i + 3]
            if (alpha < 32) continue
            visible++
            if (alpha > 240) opaque++
            const r = data[i] / 255
            const g = data[i + 1] / 255
            const b = data[i + 2] / 255
            luminanceSum += 0.2126 * r + 0.7152 * g + 0.0722 * b
            saturationSum += Math.max(r, g, b) - Math.min(r, g, b)
        }
        const total = ICON_SIZE * ICON_SIZE
        // Nothing drawn, or a filled square that brings its own background
        if (visible === 0 || opaque / total > 0.9) return src
        if (luminanceSum / visible > 0.3) return src

        if (saturationSum / visible < 0.15) {
            for (let i = 0; i < data.length; i += 4) {
                data[i] = 229
                data[i + 1] = 231
                data[i + 2] = 235
            }
            context.putImageData(pixels, 0, 0)
            return canvas.toDataURL('image/png')
        }

        context.clearRect(0, 0, ICON_SIZE, ICON_SIZE)
        context.fillStyle = '#e5e7eb'
        context.beginPath()
        context.roundRect(0, 0, ICON_SIZE, ICON_SIZE, 6)
        context.fill()
        context.drawImage(image, 4, 4, ICON_SIZE - 8, ICON_SIZE - 8)
        return canvas.toDataURL('image/png')
    } catch {
        return src
    }
}

function getDarkVariant(src: string): Promise<string> {
    let variant = darkVariants.get(src)
    if (!variant) {
        variant = createDarkVariant(src)
        darkVariants.set(src, variant)
    }
    return variant
}

// Apps without an icon are asked for again after this long, or as soon as the
// main process reports that it captured their icon
const MISS_RETRY_MS = 60 * 1000
// The getIcons IPC handler accepts at most this many names per call
const BATCH_SIZE = 100

// Shared by every component so an icon is requested once and shows up everywhere
const rawIcons = ref<Record<string, string | null>>({})
// Dark-mode versions of favicons in rawIcons, by name, and the icon each was made from,
// so a refreshed icon gets a new one
const darkIcons = ref<Record<string, string | null>>({})
const darkSources = new Map<string, string>()
const isLoading = ref(false)
const missedAt = new Map<string, number>()
const inFlight = new Set<string>()
let pendingRequests = 0
let listening = false

function needsFetch(name: string, now: number): boolean {
    if (inFlight.has(name)) return false
    if (!(name in rawIcons.value)) return true
    if (rawIcons.value[name] !== null) return false
    return now - (missedAt.get(name) ?? 0) >= MISS_RETRY_MS
}

async function loadIcons(names: string[], { retryMisses = false } = {}): Promise<void> {
    const now = Date.now()
    const toFetch = [...new Set(names)].filter((name) =>
        retryMisses ? !inFlight.has(name) && !rawIcons.value[name] : needsFetch(name, now)
    )
    if (toFetch.length === 0) return

    toFetch.forEach((name) => inFlight.add(name))
    pendingRequests++
    isLoading.value = true
    try {
        for (let i = 0; i < toFetch.length; i += BATCH_SIZE) {
            const batch = toFetch.slice(i, i + BATCH_SIZE)
            try {
                const result = await window.electronAPI.getIcons(batch)
                const next = { ...rawIcons.value }
                for (const name of batch) {
                    const icon = result[name] ?? null
                    next[name] = icon
                    if (icon) {
                        missedAt.delete(name)
                    } else {
                        missedAt.set(name, Date.now())
                    }
                }
                rawIcons.value = next
            } catch (error) {
                // Leave the batch unrecorded so the next trigger asks again
                console.error('Failed to fetch app icons:', error)
            }
        }
    } finally {
        toFetch.forEach((name) => inFlight.delete(name))
        pendingRequests--
        if (pendingRequests === 0) isLoading.value = false
    }
}

function listenForCapturedIcons(): void {
    if (listening) return
    listening = true
    window.electronAPI.onAppIconsChanged((appNames) => {
        // Only refresh apps some view has asked for
        void loadIcons(
            appNames.filter((name) => name in rawIcons.value),
            { retryMisses: true }
        )
    })
}

/**
 * Reactive map of app name to icon data URL (null while unknown or missing).
 * Backed by a cache shared across components; missing icons are retried when the
 * view is reopened and when the main process captures them.
 */
export function useAppIcons(appNames: Ref<string[]>) {
    listenForCapturedIcons()

    watch(appNames, (names) => void loadIcons(names), { immediate: true })

    if (getCurrentInstance()) {
        // Views stay alive in <keep-alive>; retry misses when one is shown again
        onActivated(() => void loadIcons(appNames.value))
    }

    // Dark-mode versions, computed once per icon when the dark theme is on
    watch(
        [rawIcons, theme],
        async ([loaded, currentTheme]) => {
            if (currentTheme !== 'dark') return
            const missing = Object.entries(loaded).filter(
                ([name, icon]) => icon && isDomain(name) && darkSources.get(name) !== icon
            )
            if (missing.length === 0) return
            missing.forEach(([name, icon]) => darkSources.set(name, icon!))
            const variants = await Promise.all(
                missing.map(async ([name, icon]) => [name, await getDarkVariant(icon!)] as const)
            )
            darkIcons.value = { ...darkIcons.value, ...Object.fromEntries(variants) }
        },
        { immediate: true }
    )

    const icons = computed<Record<string, string | null>>(() =>
        theme.value === 'dark' ? { ...rawIcons.value, ...darkIcons.value } : rawIcons.value
    )

    return {
        icons,
        isLoading,
    }
}
