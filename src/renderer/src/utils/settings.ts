import { ref, watch } from 'vue'

export type UpdateChannel = 'stable' | 'beta'

export interface AppSettings {
    widgetActivated: boolean
    trayTimerActivated: boolean
    idleDetectionEnabled: boolean
    idleThresholdMinutes: number
    activityTrackingEnabled: boolean
    errorReportingEnabled: boolean
    updateChannel: UpdateChannel
    autoInstallUpdatesEnabled: boolean
    activityRetentionDays: number
}

// Reactive settings that sync with the database
export const isWidgetActivated = ref(true)
export const isTrayTimerActivated = ref(true)
export const idleDetectionEnabled = ref(true)
export const idleThresholdMinutes = ref(5)
export const activityTrackingEnabled = ref(false) // Off by default
export const errorReportingEnabled = ref(false) // Off by default
export const updateChannel = ref<UpdateChannel>('stable')
export const autoInstallUpdatesEnabled = ref(true)
/** Days recorded activity is kept; 0 keeps it forever */
export const activityRetentionDays = ref(365)

let isInitialized = false

/**
 * Initialize settings from the database
 */
export async function initializeSettings() {
    if (isInitialized) return

    try {
        const result = await window.electronAPI.getSettings()
        if (result.success && result.data) {
            isWidgetActivated.value = result.data.widgetActivated
            isTrayTimerActivated.value = result.data.trayTimerActivated
            idleDetectionEnabled.value = result.data.idleDetectionEnabled
            idleThresholdMinutes.value = result.data.idleThresholdMinutes
            activityTrackingEnabled.value = result.data.activityTrackingEnabled
            errorReportingEnabled.value = result.data.errorReportingEnabled
            updateChannel.value = result.data.updateChannel
            autoInstallUpdatesEnabled.value = result.data.autoInstallUpdatesEnabled
            activityRetentionDays.value = result.data.activityRetentionDays
        }

        isInitialized = true

        // Watch for changes and sync to database
        watch(isWidgetActivated, (value) => {
            updateSetting({ widgetActivated: value })
        })

        watch(isTrayTimerActivated, (value) => {
            updateSetting({ trayTimerActivated: value })
        })

        watch(idleDetectionEnabled, (value) => {
            updateSetting({ idleDetectionEnabled: value })
            // Also notify main process for idle detection
            window.electronAPI.updateIdleDetectionEnabled(value)
        })

        watch(idleThresholdMinutes, (value) => {
            updateSetting({ idleThresholdMinutes: value })
            // Also notify main process for idle detection
            window.electronAPI.updateIdleThreshold(value)
        })

        watch(activityTrackingEnabled, (value) => {
            updateSetting({ activityTrackingEnabled: value })
        })

        watch(errorReportingEnabled, (value) => {
            updateSetting({ errorReportingEnabled: value })
        })

        watch(updateChannel, (value) => {
            updateSetting({ updateChannel: value })
            // Also notify main so the updater switches channel immediately
            window.electronAPI.updateUpdateChannel(value)
        })

        watch(autoInstallUpdatesEnabled, (value) => {
            updateSetting({ autoInstallUpdatesEnabled: value })
            // Also notify main so install-on-quit is applied immediately
            window.electronAPI.updateAutoInstallUpdates(value)
        })

        watch(activityRetentionDays, async (value) => {
            await updateSetting({ activityRetentionDays: value })
            // Clean up right away instead of at the next daily run
            await window.electronAPI.cleanupOldActivity()
        })
    } catch (error) {
        console.error('Failed to initialize settings:', error)
    }
}

/**
 * Update settings in the database
 */
async function updateSetting(partialSettings: Partial<AppSettings>) {
    try {
        const result = await window.electronAPI.updateSettings(partialSettings)
        if (!result.success) {
            console.error('Failed to update settings:', result.error)
        }
    } catch (error) {
        console.error('Failed to update settings:', error)
    }
}
