import { app, ipcMain } from 'electron'
import {
    DEFAULT_ACTIVITY_RETENTION_DAYS,
    isActivityRetentionDays,
    parseActivityRetentionDays,
    type ActivityRetentionDays,
} from './activityRetention'
import { client, db } from './db/client'
import { settings } from './db/schema'
import { eq } from 'drizzle-orm'
import * as Sentry from '@sentry/electron/main'

export type UpdateChannel = 'stable' | 'beta'

// Type definitions for settings
export interface AppSettings {
    widgetActivated: boolean
    trayTimerActivated: boolean
    idleDetectionEnabled: boolean
    idleThresholdMinutes: number
    activityTrackingEnabled: boolean
    errorReportingEnabled: boolean
    updateChannel: UpdateChannel
    autoInstallUpdatesEnabled: boolean
    /** Days recorded activity is kept; 0 keeps it forever */
    activityRetentionDays: ActivityRetentionDays
}

/**
 * Beta builds (prerelease version suffix) default to the beta channel so
 * existing beta users keep receiving prereleases until they opt out.
 */
function defaultUpdateChannel(): UpdateChannel {
    try {
        return app.getVersion().includes('-') ? 'beta' : 'stable'
    } catch {
        return 'stable'
    }
}

/**
 * The channel to save when none is stored yet: a beta build saves 'beta', so a later
 * stable update (whose default is 'stable') keeps the user on the beta channel.
 */
export function updateChannelToPersist(
    stored: string | null,
    appVersion: string
): UpdateChannel | null {
    return stored === null && appVersion.includes('-') ? 'beta' : null
}

// Default settings
export const DEFAULT_SETTINGS: AppSettings = {
    widgetActivated: true,
    trayTimerActivated: true,
    idleDetectionEnabled: true,
    idleThresholdMinutes: 5,
    activityTrackingEnabled: false, // Off by default for privacy
    errorReportingEnabled: false, // Off by default for privacy
    updateChannel: defaultUpdateChannel(),
    autoInstallUpdatesEnabled: true,
    activityRetentionDays: DEFAULT_ACTIVITY_RETENTION_DAYS,
}

// Setting keys used in the database
const SETTING_KEYS = {
    WIDGET_ACTIVATED: 'widget_activated',
    TRAY_TIMER_ACTIVATED: 'tray_timer_activated',
    IDLE_DETECTION_ENABLED: 'idle_detection_enabled',
    IDLE_THRESHOLD_MINUTES: 'idle_threshold_minutes',
    ACTIVITY_TRACKING_ENABLED: 'activity_tracking_enabled',
    ERROR_REPORTING_ENABLED: 'error_reporting_enabled',
    UPDATE_CHANNEL: 'update_channel',
    AUTO_INSTALL_UPDATES_ENABLED: 'auto_install_updates_enabled',
    ACTIVITY_RETENTION_DAYS: 'activity_retention_days',
} as const

/**
 * Reads the error reporting preference synchronously during application startup.
 * Sentry must be initialized before Electron's ready event, so the regular
 * asynchronous settings API cannot be used for this check.
 */
export function getErrorReportingEnabledAtStartup(): boolean {
    try {
        const row = client
            .prepare('SELECT value FROM settings WHERE key = ? LIMIT 1')
            .get(SETTING_KEYS.ERROR_REPORTING_ENABLED) as { value: string } | undefined

        return row?.value === 'true'
    } catch {
        // The settings table may not exist yet on first launch. Fail closed so
        // error reporting remains disabled until the user explicitly opts in.
        return DEFAULT_SETTINGS.errorReportingEnabled
    }
}

/**
 * Gets a setting value from the database
 */
async function getSetting(key: string): Promise<string | null> {
    try {
        const result = await db.select().from(settings).where(eq(settings.key, key)).limit(1)

        return result[0]?.value ?? null
    } catch (error) {
        console.error(`Failed to get setting: ${key}`, error)
        Sentry.captureException(error, {
            tags: { context: 'getSetting' },
            extra: { key },
        })
        return null
    }
}

/**
 * Sets a setting value in the database
 */
async function setSetting(key: string, value: string): Promise<void> {
    try {
        const existing = await getSetting(key)

        if (existing !== null) {
            // Update existing setting
            await db
                .update(settings)
                .set({
                    value,
                    updatedAt: new Date().toISOString(),
                })
                .where(eq(settings.key, key))
        } else {
            // Insert new setting
            await db.insert(settings).values({
                key,
                value,
                updatedAt: new Date().toISOString(),
            })
        }
    } catch (error) {
        console.error(`Failed to set setting: ${key}`, error)
        Sentry.captureException(error, {
            tags: { context: 'setSetting' },
            extra: { key, value },
        })
        throw error
    }
}

/**
 * Gets all application settings from the database
 */
/** The idle threshold is whole minutes from 1 to 60. */
export function isValidIdleThreshold(minutes: unknown): minutes is number {
    return typeof minutes === 'number' && Number.isInteger(minutes) && minutes >= 1 && minutes <= 60
}

// Older versions could store 0, an empty value or more than 60; an empty value would turn
// into NaN and never mark the user idle, so anything invalid falls back to the default
export function parseIdleThreshold(stored: string | null): number {
    const minutes = stored === null ? NaN : Number(stored)
    return isValidIdleThreshold(minutes) ? minutes : DEFAULT_SETTINGS.idleThresholdMinutes
}

export async function getAppSettings(): Promise<AppSettings> {
    try {
        const [
            widgetActivated,
            trayTimerActivated,
            idleDetectionEnabled,
            idleThresholdMinutes,
            activityTrackingEnabled,
            errorReportingEnabled,
            updateChannel,
            autoInstallUpdatesEnabled,
            activityRetentionDays,
        ] = await Promise.all([
            getSetting(SETTING_KEYS.WIDGET_ACTIVATED),
            getSetting(SETTING_KEYS.TRAY_TIMER_ACTIVATED),
            getSetting(SETTING_KEYS.IDLE_DETECTION_ENABLED),
            getSetting(SETTING_KEYS.IDLE_THRESHOLD_MINUTES),
            getSetting(SETTING_KEYS.ACTIVITY_TRACKING_ENABLED),
            getSetting(SETTING_KEYS.ERROR_REPORTING_ENABLED),
            getSetting(SETTING_KEYS.UPDATE_CHANNEL),
            getSetting(SETTING_KEYS.AUTO_INSTALL_UPDATES_ENABLED),
            getSetting(SETTING_KEYS.ACTIVITY_RETENTION_DAYS),
        ])

        const channelToPersist = updateChannelToPersist(updateChannel, app.getVersion())
        if (channelToPersist) {
            await setSetting(SETTING_KEYS.UPDATE_CHANNEL, channelToPersist)
        }

        return {
            widgetActivated:
                widgetActivated !== null
                    ? widgetActivated === 'true'
                    : DEFAULT_SETTINGS.widgetActivated,
            trayTimerActivated:
                trayTimerActivated !== null
                    ? trayTimerActivated === 'true'
                    : DEFAULT_SETTINGS.trayTimerActivated,
            idleDetectionEnabled:
                idleDetectionEnabled !== null
                    ? idleDetectionEnabled === 'true'
                    : DEFAULT_SETTINGS.idleDetectionEnabled,
            idleThresholdMinutes: parseIdleThreshold(idleThresholdMinutes),
            activityTrackingEnabled:
                activityTrackingEnabled !== null
                    ? activityTrackingEnabled === 'true'
                    : DEFAULT_SETTINGS.activityTrackingEnabled,
            errorReportingEnabled:
                errorReportingEnabled !== null
                    ? errorReportingEnabled === 'true'
                    : DEFAULT_SETTINGS.errorReportingEnabled,
            updateChannel:
                updateChannel === 'stable' || updateChannel === 'beta'
                    ? updateChannel
                    : DEFAULT_SETTINGS.updateChannel,
            autoInstallUpdatesEnabled:
                autoInstallUpdatesEnabled !== null
                    ? autoInstallUpdatesEnabled === 'true'
                    : DEFAULT_SETTINGS.autoInstallUpdatesEnabled,
            activityRetentionDays: parseActivityRetentionDays(activityRetentionDays),
        }
    } catch (error) {
        console.error('Failed to get app settings, using defaults:', error)
        Sentry.captureException(error, {
            tags: { context: 'getAppSettings' },
        })
        return DEFAULT_SETTINGS
    }
}

/**
 * Updates application settings in the database
 */
export async function updateAppSettings(
    partialSettings: Partial<AppSettings>
): Promise<AppSettings> {
    try {
        const promises: Promise<void>[] = []

        if (partialSettings.widgetActivated !== undefined) {
            promises.push(
                setSetting(SETTING_KEYS.WIDGET_ACTIVATED, String(partialSettings.widgetActivated))
            )
        }

        if (partialSettings.trayTimerActivated !== undefined) {
            promises.push(
                setSetting(
                    SETTING_KEYS.TRAY_TIMER_ACTIVATED,
                    String(partialSettings.trayTimerActivated)
                )
            )
        }

        if (partialSettings.idleDetectionEnabled !== undefined) {
            promises.push(
                setSetting(
                    SETTING_KEYS.IDLE_DETECTION_ENABLED,
                    String(partialSettings.idleDetectionEnabled)
                )
            )
        }

        if (
            partialSettings.idleThresholdMinutes !== undefined &&
            isValidIdleThreshold(partialSettings.idleThresholdMinutes)
        ) {
            promises.push(
                setSetting(
                    SETTING_KEYS.IDLE_THRESHOLD_MINUTES,
                    String(partialSettings.idleThresholdMinutes)
                )
            )
        }

        if (partialSettings.activityTrackingEnabled !== undefined) {
            promises.push(
                setSetting(
                    SETTING_KEYS.ACTIVITY_TRACKING_ENABLED,
                    String(partialSettings.activityTrackingEnabled)
                )
            )
        }

        if (partialSettings.errorReportingEnabled !== undefined) {
            promises.push(
                setSetting(
                    SETTING_KEYS.ERROR_REPORTING_ENABLED,
                    String(partialSettings.errorReportingEnabled)
                )
            )
        }

        if (partialSettings.updateChannel !== undefined) {
            promises.push(setSetting(SETTING_KEYS.UPDATE_CHANNEL, partialSettings.updateChannel))
        }

        if (partialSettings.autoInstallUpdatesEnabled !== undefined) {
            promises.push(
                setSetting(
                    SETTING_KEYS.AUTO_INSTALL_UPDATES_ENABLED,
                    String(partialSettings.autoInstallUpdatesEnabled)
                )
            )
        }

        if (
            partialSettings.activityRetentionDays !== undefined &&
            isActivityRetentionDays(partialSettings.activityRetentionDays)
        ) {
            promises.push(
                setSetting(
                    SETTING_KEYS.ACTIVITY_RETENTION_DAYS,
                    String(partialSettings.activityRetentionDays)
                )
            )
        }

        await Promise.all(promises)

        // Return updated settings
        return await getAppSettings()
    } catch (error) {
        console.error('Failed to update app settings:', error)
        Sentry.captureException(error, {
            tags: { context: 'updateAppSettings' },
            extra: { partialSettings },
        })
        throw error
    }
}

/**
 * Registers IPC handlers for settings
 */
export function registerSettingsListeners(): void {
    // Get all settings
    ipcMain.handle('getSettings', async () => {
        try {
            const appSettings = await getAppSettings()
            return { success: true, data: appSettings }
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred'
            return { success: false, error: errorMessage }
        }
    })

    // Update settings
    ipcMain.handle('updateSettings', async (_event, partialSettings: Partial<AppSettings>) => {
        try {
            const updatedSettings = await updateAppSettings(partialSettings)
            return { success: true, data: updatedSettings }
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred'
            return { success: false, error: errorMessage }
        }
    })
}
