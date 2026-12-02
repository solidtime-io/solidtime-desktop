import { getCurrentInstance, onActivated, ref, watch, type Ref } from 'vue'

// Apps without an icon are asked for again after this long, or as soon as the
// main process reports that it captured their icon
const MISS_RETRY_MS = 60 * 1000
// The getIcons IPC handler accepts at most this many names per call
const BATCH_SIZE = 100

// Shared by every component so an icon is requested once and shows up everywhere
const icons = ref<Record<string, string | null>>({})
const isLoading = ref(false)
const missedAt = new Map<string, number>()
const inFlight = new Set<string>()
let pendingRequests = 0
let listening = false

function needsFetch(name: string, now: number): boolean {
    if (inFlight.has(name)) return false
    if (!(name in icons.value)) return true
    if (icons.value[name] !== null) return false
    return now - (missedAt.get(name) ?? 0) >= MISS_RETRY_MS
}

async function loadIcons(names: string[], { retryMisses = false } = {}): Promise<void> {
    const now = Date.now()
    const toFetch = [...new Set(names)].filter((name) =>
        retryMisses ? !inFlight.has(name) && !icons.value[name] : needsFetch(name, now)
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
                const next = { ...icons.value }
                for (const name of batch) {
                    const icon = result[name] ?? null
                    next[name] = icon
                    if (icon) {
                        missedAt.delete(name)
                    } else {
                        missedAt.set(name, Date.now())
                    }
                }
                icons.value = next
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
            appNames.filter((name) => name in icons.value),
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

    return {
        icons,
        isLoading,
    }
}
