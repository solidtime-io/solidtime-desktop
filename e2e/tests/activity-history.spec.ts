import { test, expect } from '../fixtures/electron-test'
import type { ElectronApplication, Page } from '@playwright/test'
import type {
    WindowActivityHistoryDay,
    WindowActivityStats,
    WindowActivityTimelineEntry,
} from '../../src/preload/interface'

// Set to a directory to save screenshots of the page (used for PR descriptions)
const SCREENSHOT_DIR = process.env.ACTIVITY_HISTORY_SCREENSHOT_DIR

interface SeedActivity {
    appName: string
    windowTitle: string
    url: string | null
    minutes: number
}

// A repeating workday; each block is one timeline entry
const WORKDAY: (SeedActivity | { idleMinutes: number })[] = [
    { appName: 'Slack', windowTitle: '#engineering', url: null, minutes: 12 },
    {
        appName: 'Code',
        windowTitle: 'windowActivityHistory.ts — solidtime',
        url: null,
        minutes: 48,
    },
    {
        appName: 'Google Chrome',
        windowTitle: 'Pull requests · solidtime-io/solidtime-desktop',
        url: 'https://github.com/solidtime-io/solidtime-desktop/pulls',
        minutes: 18,
    },
    { appName: 'Code', windowTitle: 'StatisticsPage.vue — solidtime', url: null, minutes: 55 },
    { idleMinutes: 40 },
    { appName: 'Figma', windowTitle: 'Statistics redesign', url: null, minutes: 35 },
    { appName: 'Terminal', windowTitle: 'npm run dev', url: null, minutes: 14 },
    {
        appName: 'Google Chrome',
        windowTitle: 'ECharts documentation',
        url: 'https://echarts.apache.org/en/option.html',
        minutes: 22,
    },
    {
        appName: 'Code',
        windowTitle: 'ActivityHistoryChart.vue — solidtime',
        url: null,
        minutes: 62,
    },
    { appName: 'Slack', windowTitle: 'Direct message', url: null, minutes: 9 },
]

interface SeedData {
    timeline: WindowActivityTimelineEntry[]
    history: WindowActivityHistoryDay[]
    stats: WindowActivityStats[]
}

/**
 * Builds a week of activity ending today, in the same shapes the main process
 * returns, so the page renders exactly as it would with tracked data.
 */
function buildSeedData(): SeedData {
    const timeline: WindowActivityTimelineEntry[] = []
    const historyByDate = new Map<string, Map<string, number>>()
    const statsByKey = new Map<string, WindowActivityStats>()

    // Six past days with a varying share of the workday, plus a short today
    const dayShares = [0.6, 1, 0.8, 0, 1, 0.7, 0.4]
    dayShares.forEach((share, i) => {
        const daysAgo = dayShares.length - 1 - i
        const dayStart = new Date()
        dayStart.setHours(9, 0, 0, 0)
        dayStart.setDate(dayStart.getDate() - daysAgo)
        if (share === 0) return

        const date = `${dayStart.getFullYear()}-${String(dayStart.getMonth() + 1).padStart(2, '0')}-${String(dayStart.getDate()).padStart(2, '0')}`
        // The workday plus a shorter afternoon round, so a week spans more than one page
        const fullDay = [...WORKDAY, ...WORKDAY.slice(0, 4)]
        const blocks = fullDay.slice(0, Math.max(1, Math.round(fullDay.length * share)))
        let cursor = dayStart.getTime()

        blocks.forEach((block, blockIndex) => {
            const minutes = 'idleMinutes' in block ? block.idleMinutes : block.minutes
            const start = new Date(cursor)
            const end = new Date(cursor + minutes * 60_000)
            cursor = end.getTime()
            const isCurrent = daysAgo === 0 && blockIndex === blocks.length - 1

            if ('idleMinutes' in block) {
                timeline.push({
                    start: start.toISOString(),
                    end: end.toISOString(),
                    seconds: minutes * 60,
                    isIdle: true,
                    isCurrent: false,
                    appName: null,
                    windowTitle: null,
                    url: null,
                })
                return
            }

            timeline.push({
                start: start.toISOString(),
                end: end.toISOString(),
                seconds: minutes * 60,
                isIdle: false,
                isCurrent,
                appName: block.appName,
                windowTitle: block.windowTitle,
                url: block.url,
            })

            const apps = historyByDate.get(date) ?? new Map<string, number>()
            apps.set(block.appName, (apps.get(block.appName) ?? 0) + minutes * 60)
            historyByDate.set(date, apps)

            const key = `${block.appName}|${block.windowTitle}|${block.url}`
            const stat = statsByKey.get(key) ?? {
                appName: block.appName,
                windowTitle: block.windowTitle,
                url: block.url,
                count: 0,
            }
            stat.count += minutes * 60
            statsByKey.set(key, stat)
        })
    })

    const history = [...historyByDate.entries()].map(([date, apps]) => ({
        date,
        seconds: [...apps.values()].reduce((sum, seconds) => sum + seconds, 0),
        apps: [...apps.entries()]
            .map(([appName, seconds]) => ({ appName, seconds }))
            .sort((a, b) => b.seconds - a.seconds),
    }))

    return {
        timeline,
        history,
        stats: [...statsByKey.values()].sort((a, b) => b.count - a.count),
    }
}

/** Replaces the activity IPC handlers in the main process with fixed data. */
async function stubActivityHandlers(electronApp: ElectronApplication, data: SeedData) {
    await electronApp.evaluate(({ ipcMain }, seed) => {
        const handlers: Record<string, unknown> = {
            getWindowActivityStats: seed.stats,
            getWindowActivityHistory: seed.history,
            getWindowActivityTimeline: seed.timeline,
        }
        for (const [channel, result] of Object.entries(handlers)) {
            ipcMain.removeHandler(channel)
            ipcMain.handle(channel, () => result)
        }
    }, data)
}

async function enableActivityTracking(page: Page) {
    await page.evaluate(() => (window.location.hash = '#/settings'))
    await page.waitForTimeout(1000)

    const isChecked = await page
        .locator('input[name="activityTracking"]')
        .isChecked()
        .catch(() => false)
    if (!isChecked) {
        await page.getByText(/enable window activity tracking/i).click()
        await page.waitForTimeout(500)
        const continueBtn = page.getByText('Continue Without Permission')
        if (await continueBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
            await continueBtn.click()
        }
    }
}

async function openStatistics(page: Page) {
    await page.evaluate(() => (window.location.hash = '#/statistics'))
    await expect(page.getByText(/window activity statistics/i)).toBeVisible()
}

async function saveScreenshot(page: Page, name: string) {
    if (!SCREENSHOT_DIR) return
    // Let app icon colors resolve before capturing
    await page.waitForTimeout(1200)
    await page.screenshot({ path: `${SCREENSHOT_DIR}/${name}.png`, fullPage: true })
}

test.describe('Statistics page - activity history', () => {
    test('shows the chart, metrics, timeline and per-app breakdown', async ({
        electronApp,
        page,
    }) => {
        const data = buildSeedData()
        await stubActivityHandlers(electronApp, data)
        await enableActivityTracking(page)
        await openStatistics(page)

        // One column per day of the default 8-day range; hovering a day shows its breakdown
        const chart = page.getByTestId('activity-history-chart')
        await expect(chart).toBeVisible()
        const columns = chart.getByTestId('activity-history-day')
        await expect(columns).toHaveCount(8)
        const today = data.history[data.history.length - 1]
        await columns.last().hover()
        const tooltip = page.getByTestId('activity-history-tooltip')
        await expect(tooltip).toBeVisible()
        await expect(tooltip).toContainText(today.apps[0].appName)
        await saveScreenshot(page, 'statistics-tooltip')
        await page.mouse.move(0, 0)

        const metrics = page.getByTestId('activity-history-metrics')
        const totalSeconds = data.history.reduce((sum, day) => sum + day.seconds, 0)
        const totalLabel = `${Math.floor(totalSeconds / 3600)}h ${Math.floor((totalSeconds % 3600) / 60)}m`
        await expect(metrics).toContainText('Total')
        await expect(metrics).toContainText(totalLabel)
        await expect(metrics).toContainText('Daily avg')
        await expect(metrics).toContainText('Peak day')

        // Newest entry first, and the running activity is marked
        const timeline = page.getByTestId('activity-history-timeline')
        await expect(timeline).toBeVisible()
        const newest = data.timeline[data.timeline.length - 1]
        await expect(timeline.locator('h5').first()).toHaveText(newest.windowTitle as string)
        await expect(timeline.locator('[data-current="true"]')).toHaveCount(1)
        await expect(timeline.getByText('Idle').first()).toBeVisible()

        // Start time in the organization's clock format, duration as ISO 8601 for <time>
        const firstTimes = timeline.getByTestId('history-time').first().locator('time')
        await expect(firstTimes.first()).toHaveText(/^\d{1,2}:\d{2}( [AP]M)?$/)
        await expect(firstTimes.nth(1)).toHaveAttribute(
            'datetime',
            /^P(\d+D)?(T(\d+H)?(\d+M)?(\d+S)?)?$/
        )

        // Web entries link out; desktop apps do not
        await expect(timeline.getByTestId('history-open-url').first()).toHaveAttribute(
            'href',
            /^https:\/\//
        )

        const apps = page.getByTestId('statistics-apps')
        await expect(apps).toBeVisible()
        await expect(apps.getByTestId('statistics-app')).toHaveCount(
            new Set(data.stats.map((stat) => stat.appName)).size
        )
        await expect(apps.getByTestId('statistics-app').first()).toContainText('Code')

        await saveScreenshot(page, 'statistics-light')
    })

    test('paginates the timeline 50 entries at a time', async ({ electronApp, page }) => {
        const data = buildSeedData()
        expect(data.timeline.length).toBeGreaterThan(50)
        await stubActivityHandlers(electronApp, data)
        await enableActivityTracking(page)
        await openStatistics(page)

        const timeline = page.getByTestId('activity-history-timeline')
        await expect(timeline.getByTestId('history-time')).toHaveCount(50)

        // Every page starts with a day heading, and a page spanning several days has one per day
        const dayHeading = /^[A-Z][a-z]+day, [A-Z][a-z]{2} \d{1,2}$/
        await expect(timeline.locator('> div > *').first()).toHaveAttribute(
            'data-testid',
            'history-day'
        )
        expect(await timeline.getByTestId('history-day').count()).toBeGreaterThan(1)
        for (const text of await timeline.getByTestId('history-day').allTextContents()) {
            expect(text.trim()).toMatch(dayHeading)
        }

        await page.getByTestId('history-pagination').getByRole('button', { name: '2' }).click()
        await expect(timeline.getByTestId('history-time')).toHaveCount(data.timeline.length - 50)
        await expect(timeline.locator('> div > *').first()).toHaveAttribute(
            'data-testid',
            'history-day'
        )
        // The oldest entry is last on the final page
        await expect(timeline.locator('h5').last()).toHaveText(
            data.timeline[0].windowTitle as string
        )
    })

    test('stays on the current page when the timeline refetches with new data', async ({
        electronApp,
        page,
    }) => {
        const data = buildSeedData()
        await stubActivityHandlers(electronApp, data)
        // Each call returns a fresh copy with the running entry one second longer,
        // like the real handler while an activity is in progress
        await electronApp.evaluate(({ ipcMain }, timeline) => {
            let calls = 0
            ipcMain.removeHandler('getWindowActivityTimeline')
            ipcMain.handle('getWindowActivityTimeline', () => {
                calls++
                return timeline.map((entry) =>
                    entry.isCurrent ? { ...entry, seconds: entry.seconds + calls } : entry
                )
            })
        }, data.timeline)
        await enableActivityTracking(page)
        await openStatistics(page)

        const timeline = page.getByTestId('activity-history-timeline')
        await page.getByTestId('history-pagination').getByRole('button', { name: '2' }).click()
        await expect(timeline.getByTestId('history-time')).toHaveCount(data.timeline.length - 50)

        await page.getByTestId('statistics-actions-button').click()
        await page.getByTestId('refresh-button').click()
        await page.waitForTimeout(500)
        await expect(timeline.getByTestId('history-time')).toHaveCount(data.timeline.length - 50)
    })

    test('renders in dark mode', async ({ electronApp, page }) => {
        test.skip(!SCREENSHOT_DIR, 'Only needed when capturing screenshots')
        await stubActivityHandlers(electronApp, buildSeedData())
        await enableActivityTracking(page)
        await page.evaluate(() => localStorage.setItem('theme', 'dark'))
        await page.reload()
        await expect(page.locator('html')).toHaveClass(/dark/)
        await openStatistics(page)
        await expect(page.getByTestId('activity-history-chart')).toBeVisible()
        await saveScreenshot(page, 'statistics-dark')
    })

    test('shows the timeline when the range only has idle time', async ({ electronApp, page }) => {
        const start = new Date()
        start.setHours(start.getHours() - 2, 0, 0, 0)
        const end = new Date(start.getTime() + 45 * 60_000)
        await stubActivityHandlers(electronApp, {
            timeline: [
                {
                    start: start.toISOString(),
                    end: end.toISOString(),
                    seconds: 45 * 60,
                    isIdle: true,
                    isCurrent: false,
                    appName: null,
                    windowTitle: null,
                    url: null,
                },
            ],
            history: [],
            stats: [],
        })
        await enableActivityTracking(page)
        await openStatistics(page)

        const timeline = page.getByTestId('activity-history-timeline')
        await expect(timeline).toBeVisible()
        await expect(timeline.getByText('Idle')).toBeVisible()
        await expect(page.getByText('No activity data available')).toHaveCount(0)
        await expect(page.getByTestId('activity-history-chart')).toHaveCount(0)
    })

    test('falls back to the app letter when an icon cannot be decoded', async ({
        electronApp,
        page,
    }) => {
        await stubActivityHandlers(electronApp, buildSeedData())
        await electronApp.evaluate(({ ipcMain }) => {
            ipcMain.removeHandler('getIcons')
            ipcMain.handle('getIcons', (_event, names: string[]) =>
                Object.fromEntries(names.map((name) => [name, 'data:image/png;base64,AAAA']))
            )
        })
        await enableActivityTracking(page)
        await openStatistics(page)

        const timeline = page.getByTestId('activity-history-timeline')
        await expect(timeline.locator('[title="Code"]').first()).toBeVisible()
        await expect(timeline.locator('img')).toHaveCount(0)
        await expect(page.getByTestId('statistics-app').first()).toBeVisible()
        await expect(page.getByTestId('statistics-app').locator('img')).toHaveCount(0)
    })

    test('shows the empty state when the range has no activity', async ({ electronApp, page }) => {
        await stubActivityHandlers(electronApp, { timeline: [], history: [], stats: [] })
        await enableActivityTracking(page)
        await openStatistics(page)

        await expect(page.getByText('No activity data available')).toBeVisible()
        await expect(page.getByTestId('activity-history-chart')).toHaveCount(0)
        await expect(page.getByTestId('activity-history-timeline')).toHaveCount(0)
    })
})
