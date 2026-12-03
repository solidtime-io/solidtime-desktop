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
}

export interface ReleaseInfo {
    version: string
    tag: string
    prerelease: boolean
    publishedAt: string
}

export interface DownloadedUpdate {
    version?: string
    installsAutomatically: boolean
}

export interface WindowActivityStats {
    appName: string
    url: string | null
    windowTitle: string | null
    count: number
}

export interface XWinExtensionStatus {
    applicable: boolean
    currentDesktop: string
    sessionType: string
    installed: boolean
    enabled: boolean
    ready: boolean
    error?: string
}

export interface XWinExtensionActionResult {
    success: boolean
    status: XWinExtensionStatus
    error?: string
}

export interface IElectronAPI {
    loadPreferences: () => Promise<void>
    showMainWindow: () => void
    hideMainWindow: () => void
    showMiniWindow: () => void
    hideMiniWindow: () => void
    onUpdateAvailable: (callback: () => void) => void
    onUpdateDownloaded: (callback: (update: DownloadedUpdate) => void) => void
    updateAutoInstallUpdates: (
        enabled: boolean
    ) => Promise<{ success: boolean; appliesToCurrentUpdate: boolean; error?: string }>
    listReleases: () => Promise<{ success: boolean; releases?: ReleaseInfo[]; error?: string }>
    downloadVersion: (tag: string) => Promise<{ success: boolean; error?: string }>
    onUpdateNotAvailable: (callback: () => void) => void
    installUpdate: () => void
    startTimer: () => void
    stopTimer: () => void
    startBreak: () => void
    resumeAfterBreak: () => void
    onOpenDeeplink: (callback: (url: string) => Promise<void>) => void
    onAutoUpdaterError: (callback: (error: string | undefined) => Promise<void>) => void
    onStartTimer: (callback: () => void) => void
    onStopTimer: (callback: () => void) => void
    onStartBreak: (callback: () => void) => void
    onResumeAfterBreak: (callback: () => void) => void
    updateTrayState: (timeEntry: string, showTimer: boolean) => void
    updateAutoUpdater: () => void
    updateUpdateChannel: (channel: UpdateChannel) => Promise<{ success: boolean; error?: string }>
    updateIdleThreshold: (thresholdMinutes: number) => void
    updateIdleDetectionEnabled: (enabled: boolean) => void
    updateActivityTrackingEnabled: (enabled: boolean) => void
    timerStateChanged: (running: boolean) => void
    onIdleDialogResponse: (
        callback: (data: { choice: number; idleStartTime: string; idleEndTime: string }) => void
    ) => () => void // Returns cleanup function to remove listener
    getActivityTrackingSupport: () => Promise<{ supported: boolean; reason?: string }>
    getSettings: () => Promise<{ success: boolean; data?: AppSettings; error?: string }>
    updateSettings: (
        settings: Partial<AppSettings>
    ) => Promise<{ success: boolean; data?: AppSettings; error?: string }>
    getWindowActivityStats: (startDate: string, endDate: string) => Promise<WindowActivityStats[]>
    getAppIcon: (appName: string) => Promise<string | null>
    getIcons: (names: string[]) => Promise<Record<string, string | null>>
    clearIconCache: () => Promise<{ success: boolean }>
    onAppIconsChanged: (callback: (appNames: string[]) => void) => () => void
    checkScreenRecordingPermission: () => Promise<boolean>
    requestScreenRecordingPermission: () => Promise<boolean>
    deleteAllWindowActivities: () => Promise<{ success: boolean; error?: string }>
    deleteAllActivityPeriods: () => Promise<{ success: boolean; error?: string }>
    deleteWindowActivitiesInRange: (
        startDate: string,
        endDate: string
    ) => Promise<{ success: boolean; error?: string }>
    deleteActivityPeriodsInRange: (
        startDate: string,
        endDate: string
    ) => Promise<{ success: boolean; error?: string }>
    setTitleBarOverlay: (theme: 'dark' | 'light') => void
    getAppVersion: () => Promise<string>
    getXWinExtensionStatus: () => Promise<XWinExtensionStatus>
    installXWinExtension: () => Promise<XWinExtensionActionResult>
    enableXWinExtension: () => Promise<XWinExtensionActionResult>
}

declare global {
    interface Window {
        electronAPI: IElectronAPI
    }
}
