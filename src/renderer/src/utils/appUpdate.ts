import { ref } from 'vue'

/**
 * Shared app-update state. Updates install automatically on quit; this state
 * drives the unobtrusive indicators (sidebar dot, settings section) that
 * replaced the fullscreen updater overlay.
 */
export const updateReady = ref(false)
export const updateVersion = ref<string | null>(null)
export const updateInstallsAutomatically = ref<boolean | null>(null)
// Set from the first Restart & Update click until the app quits; the quit can
// take a few seconds while activity data is saved.
export const installingUpdate = ref(false)

export function installUpdate() {
    if (installingUpdate.value) return
    installingUpdate.value = true
    window.electronAPI.installUpdate()
}

let initialized = false

export function initializeAppUpdateState() {
    if (initialized) return
    initialized = true

    window.electronAPI.onUpdateDownloaded((update) => {
        updateReady.value = true
        updateVersion.value = update.version ?? null
        updateInstallsAutomatically.value = update.installsAutomatically
    })

    // A failed install leaves the app running, so allow another attempt.
    window.electronAPI.onAutoUpdaterError(async () => {
        installingUpdate.value = false
    })

    // Launch-time update check (previously triggered by the overlay). Flathub
    // handles updates for the Flatpak build.
    if (!window.electronAPI.isFlatpak) {
        window.electronAPI.updateAutoUpdater()
    }
}
