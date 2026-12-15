import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures/electron-test'

test.describe('Settings page', () => {
    test.beforeEach(async ({ page }) => {
        // Navigate to settings via URL hash
        await page.evaluate(() => (window.location.hash = '#/settings'))
        await page.waitForTimeout(1000)
    })

    test('displays user information', async ({ page }) => {
        const userName = page.getByText('Test User')
        await expect(userName).toBeVisible({ timeout: 5000 })

        const userEmail = page.getByText('test@example.com')
        await expect(userEmail).toBeVisible()
    })

    test('shows the settings heading', async ({ page }) => {
        const heading = page.getByText('Settings', { exact: true }).first()
        await expect(heading).toBeVisible({ timeout: 5000 })
    })

    test('shows the logout button', async ({ page }) => {
        const logoutButton = page.getByText(/logout/i)
        await expect(logoutButton).toBeVisible()
    })

    test('logout returns to login page', async ({ page }) => {
        const logoutButton = page.getByText(/logout/i)
        await logoutButton.click()

        // Should show the login page
        const loginButton = page.getByText(/log in with solidtime/i)
        await expect(loginButton).toBeVisible({ timeout: 5000 })
    })

    test('displays preference sections', async ({ page }) => {
        await expect(page.getByText('Appearance')).toBeVisible()
        await expect(page.getByText('Tracking', { exact: true })).toBeVisible()
        await expect(page.getByText('Privacy', { exact: true })).toBeVisible()
    })

    test('displays widget toggle', async ({ page }) => {
        const widgetLabel = page.getByText(/show timetracker widget/i)
        await expect(widgetLabel).toBeVisible()
    })
})

test.describe('Settings page - Data Management', () => {
    test.beforeEach(async ({ page }) => {
        await page.evaluate(() => (window.location.hash = '#/settings'))
        await page.waitForTimeout(1000)
    })

    test('window activities dropdown shows time range options with correct labels', async ({
        page,
    }) => {
        const button = page.getByTestId('window-activities-range-button')
        await expect(button).toBeVisible({ timeout: 5000 })
        await button.click()

        await expect(page.getByTestId('wa-range-15')).toHaveText('Last 15 minutes')
        await expect(page.getByTestId('wa-range-60')).toHaveText('Last hour')
        await expect(page.getByTestId('wa-range-1440')).toHaveText('Last 24 hours')
        await expect(page.getByTestId('wa-range-10080')).toHaveText('Last 7 days')
        await expect(page.getByTestId('wa-range-40320')).toHaveText('Last 4 weeks')
    })

    test('window activities range option opens confirmation modal that can be cancelled', async ({
        page,
    }) => {
        await page.getByTestId('window-activities-range-button').click()
        await page.getByTestId('wa-range-60').click()

        const modalHeading = page.getByRole('heading', { name: 'Delete Window Activities' })
        await expect(modalHeading).toBeVisible()
        await expect(page.locator('strong', { hasText: 'last hour' })).toBeVisible()
        await expect(page.getByText('This action cannot be undone.')).toBeVisible()

        await page.getByText('Cancel').click()
        await expect(modalHeading).not.toBeVisible()
    })

    test('window activities Delete All button opens confirmation modal', async ({ page }) => {
        await page.locator('button', { hasText: 'Delete All' }).first().click()

        const modalHeading = page.getByRole('heading', { name: 'Delete Window Activities' })
        await expect(modalHeading).toBeVisible()
        await expect(
            page.getByText('Are you sure you want to delete all window activities')
        ).toBeVisible()
    })

    test('activity periods dropdown shows time range options', async ({ page }) => {
        const button = page.getByTestId('activity-periods-range-button')
        await expect(button).toBeVisible({ timeout: 5000 })
        await button.click()

        await expect(page.getByTestId('ap-range-15')).toBeVisible()
        await expect(page.getByTestId('ap-range-60')).toBeVisible()
        await expect(page.getByTestId('ap-range-1440')).toBeVisible()
        await expect(page.getByTestId('ap-range-10080')).toBeVisible()
        await expect(page.getByTestId('ap-range-40320')).toBeVisible()
    })

    test('activity periods range option opens confirmation modal that can be cancelled', async ({
        page,
    }) => {
        await page.getByTestId('activity-periods-range-button').click()
        await page.getByTestId('ap-range-10080').click()

        const modalHeading = page.getByRole('heading', { name: 'Delete Activity Periods' })
        await expect(modalHeading).toBeVisible()
        await expect(page.locator('strong', { hasText: 'last 7 days' })).toBeVisible()
        await expect(page.getByText('This action cannot be undone.')).toBeVisible()

        await page.getByText('Cancel').click()
        await expect(modalHeading).not.toBeVisible()
    })

    test('activity periods Delete All button opens confirmation modal', async ({ page }) => {
        await page.locator('button', { hasText: 'Delete All' }).nth(1).click()

        const modalHeading = page.getByRole('heading', { name: 'Delete Activity Periods' })
        await expect(modalHeading).toBeVisible()
        await expect(
            page.getByText('Are you sure you want to delete all activity periods')
        ).toBeVisible()
    })
})

test.describe('Settings page - activity retention', () => {
    const DAY = 24 * 60 * 60 * 1000

    async function seedActivityDaysAgo(page: Page, daysAgo: number, appName: string) {
        const start = Date.now() - daysAgo * DAY
        await page.evaluate(
            (row) => window.electron.ipcRenderer.invoke('e2eInsertWindowActivities', [row]),
            {
                timestamp: new Date(start).toISOString(),
                end: new Date(start + 60_000).toISOString(),
                durationSeconds: 60,
                appName,
                windowTitle: 'Window',
                url: null,
            }
        )
    }

    async function recordedApps(page: Page, daysBack: number): Promise<string[]> {
        const stats = await page.evaluate(
            (range) => window.electronAPI.getWindowActivityStats(range.start, range.end),
            {
                start: new Date(Date.now() - daysBack * DAY).toISOString(),
                end: new Date().toISOString(),
            }
        )
        return stats.map((stat) => stat.appName).sort()
    }

    test('keeps a year by default and deletes older activity when the setting is lowered', async ({
        page,
    }) => {
        await openSettings(page)
        expect(await storedSetting(page, 'activityRetentionDays')).toBe(365)
        await expect(page.getByRole('combobox', { name: 'Keep activity for' })).toHaveText('1 year')

        await seedActivityDaysAgo(page, 400, 'Ancient')
        await seedActivityDaysAgo(page, 60, 'Older')
        await seedActivityDaysAgo(page, 5, 'Recent')

        // The default year only removes what's older than a year
        await page.evaluate(() => window.electronAPI.cleanupOldActivity())
        expect(await recordedApps(page, 500)).toEqual(['Older', 'Recent'])

        // Choosing a month cleans up right away
        await page.getByRole('combobox', { name: 'Keep activity for' }).click()
        await page.getByRole('option', { name: '1 month' }).click()
        await expect.poll(() => storedSetting(page, 'activityRetentionDays')).toBe(30)
        await expect.poll(() => recordedApps(page, 500)).toEqual(['Recent'])
    })
})

type StoredSettings = Awaited<ReturnType<typeof window.electronAPI.getSettings>>['data']

async function storedSetting<K extends keyof NonNullable<StoredSettings>>(page: Page, key: K) {
    const result = await page.evaluate(() => window.electronAPI.getSettings())
    return result.data?.[key]
}

async function openSettings(page: Page) {
    await page.evaluate(() => (window.location.hash = '#/settings'))
    await expect(page.getByText('Settings', { exact: true }).first()).toBeVisible()
}

// Each switch with where its value is kept: the settings database or local storage
const SWITCHES: {
    label: string
    defaultOn: boolean
    stored: (page: Page) => Promise<unknown>
}[] = [
    {
        label: 'Group similar time entries',
        defaultOn: true,
        stored: (page) =>
            page.evaluate(() =>
                JSON.parse(localStorage.getItem('group-similar-time-entries') ?? 'true')
            ),
    },
    {
        label: 'Show Timetracker Widget',
        defaultOn: true,
        stored: (page) => storedSetting(page, 'widgetActivated'),
    },
    {
        label: 'Show Tray / Menu Bar Timer',
        defaultOn: true,
        stored: (page) => storedSetting(page, 'trayTimerActivated'),
    },
    {
        label: 'Enable Idle Detection',
        defaultOn: true,
        stored: (page) => storedSetting(page, 'idleDetectionEnabled'),
    },
    {
        label: 'Enable Error Reporting',
        defaultOn: false,
        stored: (page) => storedSetting(page, 'errorReportingEnabled'),
    },
    {
        label: 'Install updates automatically when quitting',
        defaultOn: true,
        stored: (page) => storedSetting(page, 'autoInstallUpdatesEnabled'),
    },
]

test.describe('Settings page - preferences', () => {
    test.beforeEach(async ({ page }) => {
        await openSettings(page)
    })

    for (const { label, defaultOn, stored } of SWITCHES) {
        test(`"${label}" switch toggles, saves and survives a reload`, async ({ page }) => {
            const toggle = page.getByRole('switch', { name: label })
            const checked = (on: boolean) =>
                expect(toggle).toHaveAttribute('aria-checked', String(on))
            await checked(defaultOn)

            // The label text toggles it too, like the checkbox it replaced
            await page.getByText(label, { exact: true }).click()
            await checked(!defaultOn)
            await expect.poll(() => stored(page)).toBe(!defaultOn)

            await page.reload()
            await openSettings(page)
            await checked(!defaultOn)

            await toggle.click()
            await checked(defaultOn)
            await expect.poll(() => stored(page)).toBe(defaultOn)
        })
    }

    test('activity tracking switch turns tracking on and saves it', async ({ page }) => {
        const toggle = page.getByRole('switch', { name: /enable window activity tracking/i })
        await expect(toggle).toHaveAttribute('aria-checked', 'false')
        await toggle.click()
        const continueBtn = page.getByText('Continue Without Permission')
        if (await continueBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
            await continueBtn.click()
        }
        await expect(toggle).toHaveAttribute('aria-checked', 'true')
        await expect.poll(() => storedSetting(page, 'activityTrackingEnabled')).toBe(true)
    })

    test('theme select switches between light and dark', async ({ page }) => {
        // The trigger, not #theme: that's a hidden native select, which crashes Electron
        await page.getByRole('combobox').filter({ hasText: 'System' }).click()
        await page.getByRole('option', { name: 'Dark' }).click()
        await expect(page.locator('html')).toHaveClass(/dark/)
        expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark')

        await page.getByRole('combobox').filter({ hasText: 'Dark' }).click()
        await page.getByRole('option', { name: 'Light' }).click()
        await expect(page.locator('html')).not.toHaveClass(/dark/)
    })

    test('idle threshold saves whole minutes from 1 to 60 only', async ({ page }) => {
        const input = page.locator('#idleThreshold')
        await input.fill('12')
        await expect.poll(() => storedSetting(page, 'idleThresholdMinutes')).toBe(12)

        // Out of range values are flagged, not applied, and reset when leaving the field
        await input.fill('61')
        await expect(input).toHaveAttribute('aria-invalid', 'true')
        await expect(
            page.getByText('Enter whole minutes from 1 to 60. Still using 12.')
        ).toBeVisible()
        await input.fill('0')
        await page.waitForTimeout(300)
        expect(await storedSetting(page, 'idleThresholdMinutes')).toBe(12)
        await input.blur()
        await expect(input).toHaveValue('12')
        await expect(input).toHaveAttribute('aria-invalid', 'false')
    })

    test('update channel select saves the channel', async ({ page }) => {
        // The default follows the app version (beta builds start on Beta), so switch to the other one
        const current = await storedSetting(page, 'updateChannel')
        const [from, to] = current === 'beta' ? ['Beta', 'Stable'] : ['Stable', 'Beta']
        await page.getByRole('combobox').filter({ hasText: from }).click()
        await page.getByRole('option', { name: to }).click()
        await expect.poll(() => storedSetting(page, 'updateChannel')).toBe(to.toLowerCase())
    })
})
