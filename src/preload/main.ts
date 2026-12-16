import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

// Custom APIs for renderer
const api = {}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
// eslint-disable-next-line no-constant-condition
if (process.contextIsolated || true) {
    try {
        contextBridge.exposeInMainWorld('electron', electronAPI)
        contextBridge.exposeInMainWorld('api', api)
        contextBridge.exposeInMainWorld('electronAPI', {
            onStartTimer: (callback) =>
                ipcRenderer.on('startTimer', (_event, value) => callback(value)),
            onStopTimer: (callback) =>
                ipcRenderer.on('stopTimer', (_event, value) => callback(value)),
            onStartBreak: (callback) =>
                ipcRenderer.on('startBreak', (_event, value) => callback(value)),
            onResumeAfterBreak: (callback) =>
                ipcRenderer.on('resumeAfterBreak', (_event, value) => callback(value)),
            onOpenDeeplink: (callback) =>
                ipcRenderer.on('openDeeplink', (_event, value) => callback(value)),
            showMiniWindow: () => ipcRenderer.send('showMiniWindow'),
            hideMiniWindow: () => ipcRenderer.send('hideMiniWindow'),
            showMainWindow: () => ipcRenderer.send('showMainWindow'),
            installUpdate: () => ipcRenderer.send('installUpdate'),
            onUpdateAvailable: (callback) => ipcRenderer.on('updateAvailable', () => callback()),
            onUpdateDownloaded: (callback) =>
                ipcRenderer.on('updateDownloaded', (_event, update) => callback(update)),
            updateAutoInstallUpdates: (enabled: boolean) =>
                ipcRenderer.invoke('updateAutoInstallUpdates', enabled),
            listReleases: () => ipcRenderer.invoke('listReleases'),
            cleanupOldActivity: () => ipcRenderer.invoke('cleanupOldActivity'),
            downloadVersion: (tag: string) => ipcRenderer.invoke('downloadVersion', tag),
            onUpdateNotAvailable: (callback) =>
                ipcRenderer.on('updateNotAvailable', () => callback()),
            onAutoUpdaterError: (callback) =>
                ipcRenderer.on('updateError', (_event, value) => callback(value)),
            updateTrayState: (timeEntry: string, showTimer: boolean) =>
                ipcRenderer.send('updateTrayState', timeEntry, showTimer),
            updateAutoUpdater: () => ipcRenderer.send('updateAutoUpdater'),
            updateUpdateChannel: (channel: 'stable' | 'beta') =>
                ipcRenderer.invoke('updateUpdateChannel', channel),
            updateIdleThreshold: (thresholdMinutes: number) =>
                ipcRenderer.send('updateIdleThreshold', thresholdMinutes),
            updateIdleDetectionEnabled: (enabled: boolean) =>
                ipcRenderer.send('updateIdleDetectionEnabled', enabled),
            updateActivityTrackingEnabled: (enabled: boolean) =>
                ipcRenderer.invoke('updateActivityTrackingEnabled', enabled),
            timerStateChanged: (running: boolean) => ipcRenderer.send('timerStateChanged', running),
            getWindowActivityStats: (startDate: string, endDate: string) =>
                ipcRenderer.invoke('getWindowActivityStats', startDate, endDate),
            getWindowActivityHistory: (startDate: string, endDate: string) =>
                ipcRenderer.invoke('getWindowActivityHistory', startDate, endDate),
            getWindowActivityTimeline: (startDate: string, endDate: string) =>
                ipcRenderer.invoke('getWindowActivityTimeline', startDate, endDate),
            getAppIcon: (appName: string) => ipcRenderer.invoke('getAppIcon', appName),
            getIcons: (names: string[]) => ipcRenderer.invoke('getIcons', names),
            clearIconCache: () => ipcRenderer.invoke('clearIconCache'),
            onAppIconsChanged: (callback) => {
                const listener = (_event, appNames) => callback(appNames)
                ipcRenderer.on('appIconsChanged', listener)
                return () => ipcRenderer.removeListener('appIconsChanged', listener)
            },
            onIdleDialogResponse: (callback) => {
                const listener = (_event, value) => callback(value)
                ipcRenderer.on('idleDialogResponse', listener)
                // Return cleanup function to remove the listener
                return () => ipcRenderer.removeListener('idleDialogResponse', listener)
            },
            getActivityTrackingSupport: () => ipcRenderer.invoke('getActivityTrackingSupport'),
            isFlatpak: Boolean(process.env.FLATPAK_ID),
            getSettings: () => ipcRenderer.invoke('getSettings'),
            updateSettings: (settings) => ipcRenderer.invoke('updateSettings', settings),
            checkScreenRecordingPermission: () =>
                ipcRenderer.invoke('checkScreenRecordingPermission'),
            requestScreenRecordingPermission: () =>
                ipcRenderer.invoke('requestScreenRecordingPermission'),
            deleteAllWindowActivities: () => ipcRenderer.invoke('deleteAllWindowActivities'),
            deleteAllActivityPeriods: () => ipcRenderer.invoke('deleteAllActivityPeriods'),
            deleteWindowActivitiesInRange: (startDate: string, endDate: string) =>
                ipcRenderer.invoke('deleteWindowActivitiesInRange', startDate, endDate),
            deleteActivityPeriodsInRange: (startDate: string, endDate: string) =>
                ipcRenderer.invoke('deleteActivityPeriodsInRange', startDate, endDate),
            setTitleBarOverlay: (theme: 'dark' | 'light') =>
                ipcRenderer.send('setTitleBarOverlay', theme),
            getAppVersion: () => ipcRenderer.invoke('getAppVersion'),
            getActivityRules: () => ipcRenderer.invoke('getActivityRules'),
            createActivityRule: (rule) => ipcRenderer.invoke('createActivityRule', rule),
            updateActivityRule: (id: number, rule) =>
                ipcRenderer.invoke('updateActivityRule', id, rule),
            deleteActivityRule: (id: number) => ipcRenderer.invoke('deleteActivityRule', id),
            previewActivityRule: (rule, start: string, end: string) =>
                ipcRenderer.invoke('previewActivityRule', rule, start, end),
            getRuleSuggestions: (request) => ipcRenderer.invoke('getRuleSuggestions', request),
            dismissRuleSuggestion: (suggestion) =>
                ipcRenderer.invoke('dismissRuleSuggestion', suggestion),
            getXWinExtensionStatus: () => ipcRenderer.invoke('getXWinExtensionStatus'),
            installXWinExtension: () => ipcRenderer.invoke('installXWinExtension'),
            enableXWinExtension: () => ipcRenderer.invoke('enableXWinExtension'),
        })
    } catch (error) {
        console.error(error)
    }
} else {
    // @ts-ignore (define in dts)
    window.electron = electronAPI
    // @ts-ignore (define in dts)
    window.api = api
}
