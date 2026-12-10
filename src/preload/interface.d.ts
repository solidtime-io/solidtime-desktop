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
    /** Days recorded activity is kept; 0 keeps it forever */
    activityRetentionDays: number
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

export interface WindowActivityHistoryAppUsage {
    appName: string
    seconds: number
}

export interface WindowActivityHistoryDay {
    /** Local calendar day in YYYY-MM-DD format. */
    date: string
    seconds: number
    apps: WindowActivityHistoryAppUsage[]
}

export interface WindowActivityTimelineEntry {
    /** UTC ISO start of the entry. */
    start: string
    /** UTC ISO wall-clock end of the entry. */
    end: string
    /** Active seconds for activities, idle seconds for idle entries. */
    seconds: number
    isIdle: boolean
    /** True for the still-running activity; its end is the time of the query. */
    isCurrent: boolean
    appName: string | null
    windowTitle: string | null
    url: string | null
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

export type RuleMatchType = 'contains' | 'equals' | 'regex'

export interface ActivityRuleInput {
    name: string
    enabled: boolean
    priority: number
    appPattern: string | null
    appMatch: RuleMatchType
    titlePattern: string | null
    titleMatch: RuleMatchType
    urlPattern: string | null
    urlMatch: RuleMatchType
    organizationId: string
    projectId: string | null
    taskId: string | null
    description: string | null
    billable: boolean
    mergeGapMinutes: number
    minDurationMinutes: number
}

export interface ActivityRule extends ActivityRuleInput {
    id: number
    createdAt: string
    updatedAt: string
}

export interface RulePreview {
    matchedSeconds: number
    suggestionCount: number
    suggestedSeconds: number
    topApps: string[]
}

export interface RuleSuggestion {
    id: string
    ruleId: number
    ruleName: string
    start: string
    end: string
    activeSeconds: number
    ongoing: boolean
    projectId: string | null
    taskId: string | null
    description: string
    billable: boolean
    evidence: string[]
}

export interface RuleSuggestionsRequest {
    start: string
    end: string
    organizationId: string
    timeEntries: { start: string; end: string | null }[]
}

export type IpcResult<T> = { success: true; data: T } | { success: false; error: string }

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
    cleanupOldActivity: () => Promise<{
        success: boolean
        data?: { deletedRows: number }
        error?: string
    }>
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
    /** True inside a Flatpak sandbox, where Flathub handles updates. */
    isFlatpak: boolean
    getSettings: () => Promise<{ success: boolean; data?: AppSettings; error?: string }>
    updateSettings: (
        settings: Partial<AppSettings>
    ) => Promise<{ success: boolean; data?: AppSettings; error?: string }>
    getWindowActivityStats: (startDate: string, endDate: string) => Promise<WindowActivityStats[]>
    getWindowActivityHistory: (
        startDate: string,
        endDate: string
    ) => Promise<WindowActivityHistoryDay[]>
    getWindowActivityTimeline: (
        startDate: string,
        endDate: string
    ) => Promise<WindowActivityTimelineEntry[]>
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
    getActivityRules: () => Promise<IpcResult<ActivityRule[]>>
    createActivityRule: (rule: ActivityRuleInput) => Promise<IpcResult<ActivityRule>>
    updateActivityRule: (id: number, rule: ActivityRuleInput) => Promise<IpcResult<ActivityRule>>
    deleteActivityRule: (id: number) => Promise<IpcResult<null>>
    previewActivityRule: (
        rule: ActivityRuleInput,
        start: string,
        end: string
    ) => Promise<IpcResult<RulePreview>>
    getRuleSuggestions: (request: RuleSuggestionsRequest) => Promise<IpcResult<RuleSuggestion[]>>
    dismissRuleSuggestion: (suggestion: {
        ruleId: number
        start: string
        end: string
    }) => Promise<IpcResult<null>>
    getXWinExtensionStatus: () => Promise<XWinExtensionStatus>
    installXWinExtension: () => Promise<XWinExtensionActionResult>
    enableXWinExtension: () => Promise<XWinExtensionActionResult>
}

declare global {
    interface Window {
        electronAPI: IElectronAPI
    }
}
