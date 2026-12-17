import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures/electron-test'
import { createUser } from '../mocks/data'

const MINUTE = 60_000

/** Minutes since midnight in the mock user's timezone, which the calendar splits days in */
function minutesSinceMidnight(now: number): number {
    const [hours, minutes] = new Intl.DateTimeFormat('en-GB', {
        timeZone: createUser().timezone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    })
        .format(now)
        .split(':')
        .map(Number)
    return hours! * 60 + minutes!
}

/** Seeds recorded window activity: [startMinutesAgo, endMinutesAgo, app, title, url?] */
async function seedActivity(
    page: Page,
    rows: [number, number, string, string, string?][]
): Promise<void> {
    const now = Date.now()
    // Activity across midnight is split in the calendar into blocks too short for their
    // buttons, so it's moved back to end just before midnight then
    const sinceMidnight = minutesSinceMidnight(now)
    const earliest = Math.max(...rows.map(([startAgo]) => startAgo))
    const latest = Math.min(...rows.map(([, endAgo]) => endAgo))
    const shift =
        earliest > sinceMidnight && latest < sinceMidnight ? sinceMidnight + 5 - latest : 0
    await page.evaluate(
        (activities) => window.electron.ipcRenderer.invoke('e2eInsertWindowActivities', activities),
        rows.map(([startAgo, endAgo, appName, windowTitle, url]) => {
            const start = now - (startAgo + shift) * MINUTE
            const end = now - (endAgo + shift) * MINUTE
            return {
                timestamp: new Date(start).toISOString(),
                end: new Date(end).toISOString(),
                durationSeconds: Math.round((end - start) / 1000),
                appName,
                windowTitle,
                url: url ?? null,
            }
        })
    )
}

async function getSuggestions(page: Page, organizationId: string) {
    return page.evaluate(async (organizationId) => {
        const now = Date.now()
        const response = await window.electronAPI.getRuleSuggestions({
            start: new Date(now - 24 * 3600_000).toISOString(),
            end: new Date(now).toISOString(),
            organizationId,
            timeEntries: [],
        })
        if (!response.success) throw new Error(response.error)
        return response.data
    }, organizationId)
}

/**
 * Opens the calendar on the week with the seeded activity. It's seeded up to 3 hours ago,
 * which is still last week shortly after midnight on the first day of the week.
 */
async function openCalendarAtSeededActivity(page: Page) {
    await page.evaluate(() => (window.location.hash = '#/calendar'))
    const suggestion = page.getByTestId('calendar_suggestion').first()
    const shown = await suggestion.waitFor({ timeout: 5000 }).then(
        () => true,
        () => false
    )
    if (!shown) {
        await page.getByRole('button', { name: 'Previous' }).click()
    }
    await expect(suggestion).toBeVisible()
}

async function createReportRule(page: Page, organizationId: string) {
    const created = await page.evaluate(
        (organizationId) =>
            window.electronAPI.createActivityRule({
                enabled: true,
                priority: 0,
                appPattern: 'LibreOffice',
                appMatch: 'equals',
                titlePattern: null,
                titleMatch: 'contains',
                urlPattern: null,
                urlMatch: 'contains',
                organizationId,
                projectId: null,
                taskId: null,
                description: 'Report writing',
                billable: false,
                mergeGapMinutes: 5,
                minDurationMinutes: 10,
            }),
        organizationId
    )
    expect(created.success).toBe(true)
}

test.describe('Activity rules', () => {
    test.beforeEach(async ({ page }) => {
        // 40 minutes of LibreOffice, interrupted by a 3 minute Slack switch,
        // followed by unrelated browsing
        await seedActivity(page, [
            [180, 160, 'LibreOffice', 'Quarterly report.odt'],
            [160, 157, 'Slack', 'general'],
            [157, 140, 'LibreOffice', 'Quarterly report.odt'],
            [140, 100, 'Google Chrome', 'News', 'https://news.example'],
        ])
        await page.evaluate(() => (window.location.hash = '#/settings'))
        await expect(page.getByText('Activity Rules', { exact: true })).toBeVisible()
    })

    test('creates a rule that suggests a time entry from matching activity', async ({
        page,
        mockState,
    }) => {
        await page.getByRole('button', { name: 'Add Rule' }).click()
        // Rules have no name field: the description identifies them
        await page.locator('#ruleDescription').fill('Report writing')
        // Recorded apps are offered while typing
        await page.getByRole('combobox', { name: 'Add app, site or keyword' }).fill('libre')
        await page.getByRole('option', { name: /LibreOffice\s*App/ }).click()
        await expect(page.getByTestId('activity-rule-chip')).toHaveText(['LibreOffice'])

        // Live preview over the last 7 days, with the Slack gap bridged
        const preview = page.getByTestId('activity-rule-preview')
        await expect(preview).toContainText('40m in 1 suggestion')
        await expect(preview).toContainText('matched 37m in LibreOffice')

        // Same project and task picker as the time entry modals
        await page.getByRole('dialog').getByRole('button', { name: 'No Project' }).click()
        await page
            .getByRole('option', { name: /Website Redesign/ })
            .first()
            .click()
        await page.getByRole('button', { name: 'Save Rule' }).click()

        const rule = page.getByTestId('activity-rule')
        await expect(rule).toHaveCount(1)
        await expect(rule).toContainText('Report writing')
        await expect(rule).toContainText('App is “LibreOffice”')
        await expect(rule).toContainText('Website Redesign')

        const organizationId = mockState.organization.id
        const suggestions = await getSuggestions(page, organizationId)
        expect(suggestions).toHaveLength(1)
        expect(suggestions[0]).toMatchObject({
            description: 'Report writing',
            projectId: mockState.projects[0].id,
            activeSeconds: 37 * 60,
            evidence: ['Quarterly report.odt'],
        })

        // A dismissed suggestion stays hidden
        await page.evaluate(
            (suggestion) => window.electronAPI.dismissRuleSuggestion(suggestion),
            suggestions[0]
        )
        expect(await getSuggestions(page, organizationId)).toHaveLength(0)
    })

    test('matches by URL', async ({ page, mockState }) => {
        await page.getByRole('button', { name: 'Add Rule' }).click()
        await page.locator('#ruleDescription').fill('Reading')
        await page.getByRole('button', { name: 'Advanced conditions' }).click()
        await page.locator('#rule-url').fill('news.example')
        await expect(page.getByTestId('activity-rule-preview')).toContainText(
            'matched 40m in Google Chrome'
        )

        await page.getByRole('button', { name: 'Save Rule' }).click()
        await expect(page.getByTestId('activity-rule')).toHaveCount(1)

        const suggestions = await getSuggestions(page, mockState.organization.id)
        expect(suggestions.map((suggestion) => suggestion.description)).toEqual(['Reading'])
    })

    test('builds a rule from chips in the time entry first layout', async ({ page, mockState }) => {
        await page.getByRole('button', { name: 'Add Rule' }).click()
        await page.locator('#ruleDescription').fill('Reading news')

        const chipInput = page.getByRole('combobox', { name: 'Add app, site or keyword' })
        await chipInput.fill('news.example')
        await page.getByRole('option', { name: /news\.example.*Site or URL contains/ }).click()
        await expect(page.getByTestId('activity-rule-chip')).toHaveText(['news.example'])
        await expect(page.getByTestId('activity-rule-preview')).toContainText('40m in 1 suggestion')

        await page.getByRole('button', { name: 'Save Rule' }).click()
        const rule = page.getByTestId('activity-rule')
        await expect(rule).toContainText('Reading news')
        await expect(rule).toContainText('URL contains “news.example”')

        const suggestions = await getSuggestions(page, mockState.organization.id)
        expect(suggestions.map((suggestion) => suggestion.description)).toEqual(['Reading news'])
    })

    test('chip suggestions can be picked with the keyboard', async ({ page }) => {
        await page.getByRole('button', { name: 'Add Rule' }).click()
        const chipInput = page.getByRole('combobox', { name: 'Add app, site or keyword' })
        await chipInput.fill('libre')
        await expect(chipInput).toHaveAttribute('aria-expanded', 'true')

        // The first option is active; arrows move through the list and wrap around
        const options = page.getByRole('option')
        await expect(options.first()).toHaveAttribute('aria-selected', 'true')
        await chipInput.press('ArrowDown')
        const urlOption = page.getByRole('option', { name: /libre.*Site or URL contains/ })
        await expect(urlOption).toHaveAttribute('aria-selected', 'true')
        await expect(chipInput).toHaveAttribute(
            'aria-activedescendant',
            (await urlOption.getAttribute('id'))!
        )
        await chipInput.press('Enter')
        await expect(page.getByTestId('activity-rule-chip')).toHaveText(['libre'])
        await expect(page.getByTestId('activity-rule-chip')).toHaveAttribute('title', /URL/)

        // Escape closes the list but keeps the dialog open
        await chipInput.fill('slack')
        await expect(chipInput).toHaveAttribute('aria-expanded', 'true')
        await chipInput.press('Escape')
        await expect(chipInput).toHaveAttribute('aria-expanded', 'false')
        await expect(page.getByRole('button', { name: 'Save Rule' })).toBeVisible()
    })

    test('accepts a suggestion from the calendar as a time entry', async ({ page, mockState }) => {
        await createReportRule(page, mockState.organization.id)
        const entriesBefore = mockState.timeEntries.length

        await openCalendarAtSeededActivity(page)
        const add = page.getByRole('button', { name: 'Add suggested time entry' })
        // The buttons only show on hover; the click is what matters here
        await add.click({ force: true })

        // Times reach the API without milliseconds, or it rejects them
        await expect.poll(() => mockState.timeEntries.length).toBe(entriesBefore + 1)
        const accepted = mockState.timeEntries[0]!
        expect(accepted).toMatchObject({ description: 'Report writing' })
        expect(accepted.start).toMatch(/:\d{2}Z$/)
        await expect(page.getByText(/Couldn't add the suggestion/)).toHaveCount(0)
    })

    test('adds and dismisses suggestions from the context menu', async ({ page, mockState }) => {
        await createReportRule(page, mockState.organization.id)
        const entriesBefore = mockState.timeEntries.length

        await openCalendarAtSeededActivity(page)
        const suggestion = page.getByTestId('calendar_suggestion').first()

        // "Edit and Add" opens the prefilled create modal
        await suggestion.click({ button: 'right' })
        await page.getByTestId('calendar_suggestion_menu_edit').click()
        await expect(page.getByRole('dialog')).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(page.getByRole('dialog')).toHaveCount(0)

        await suggestion.click({ button: 'right' })
        const accept = page.getByTestId('calendar_suggestion_menu_accept')
        await expect(accept).toBeVisible()

        // A click while the menu is open only closes it, it doesn't open the modal
        await suggestion.click()
        await expect(accept).toBeHidden()
        await expect(page.getByRole('dialog')).toHaveCount(0)

        await suggestion.click({ button: 'right' })
        await accept.click()
        await expect.poll(() => mockState.timeEntries.length).toBe(entriesBefore + 1)
    })

    test('the Active switch turns a rule off and on', async ({ page, mockState }) => {
        await createReportRule(page, mockState.organization.id)
        // Shown after a reload of the rules list
        await page.reload()
        await page.evaluate(() => (window.location.hash = '#/settings'))
        // Each rule's switch is named after the rule, so screen readers can tell them apart
        const active = page.getByRole('switch', { name: 'Active: Report writing' })
        await expect(active).toHaveAttribute('aria-checked', 'true')

        const enabled = () =>
            page.evaluate(
                async () => (await window.electronAPI.getActivityRules()).data?.[0]?.enabled
            )
        await active.click()
        await expect(active).toHaveAttribute('aria-checked', 'false')
        await expect.poll(enabled).toBe(false)

        await active.click()
        await expect.poll(enabled).toBe(true)
    })
})
