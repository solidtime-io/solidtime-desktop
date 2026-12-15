import { test, expect } from '../fixtures/electron-test'
import { createProject, createTask, createTimeEntry } from '../mocks/data'

const rows = (page: import('@playwright/test').Page) => page.getByTestId('time_entry_row')

function row(page: import('@playwright/test').Page, description: string) {
    return rows(page).filter({
        has: page
            .getByTestId('time_entry_description')
            .and(page.locator(`[value="${description}"]`)),
    })
}

test.describe('Time entry list', () => {
    test('editing a description saves the entry', async ({ page, mockState }) => {
        const entry = row(page, 'Code review')
        await expect(entry).toBeVisible({ timeout: 10000 })

        const description = entry.getByTestId('time_entry_description').first()
        const request = page.waitForRequest(
            (req) => req.method() === 'PUT' && req.url().includes('/time-entries/')
        )
        await description.fill('Code review of the login flow')
        await description.press('Enter')

        expect((await request).postDataJSON().description).toBe('Code review of the login flow')
        await expect
            .poll(() => mockState.timeEntries.map((timeEntry) => timeEntry.description))
            .toContain('Code review of the login flow')
        // A past entry is not the running timer
        expect(mockState.activeTimeEntry).toBeNull()
    })

    test('deleting an entry from its actions removes it', async ({ page, mockState }) => {
        const entry = row(page, 'Code review')
        await expect(entry).toBeVisible({ timeout: 10000 })

        await entry.getByRole('button', { name: 'Actions for the time entry' }).first().click()
        await page.getByRole('menuitem', { name: 'Delete' }).click()

        await expect(entry).toHaveCount(0)
        await expect
            .poll(() => mockState.timeEntries.map((timeEntry) => timeEntry.description))
            .not.toContain('Code review')
    })

    test('mass edit and mass delete apply to the selected entries', async ({ page, mockState }) => {
        await expect(rows(page).first()).toBeVisible({ timeout: 10000 })

        await page.getByLabel('Select All').click()
        await page.getByRole('button', { name: 'Edit' }).click()
        await page
            .getByRole('dialog')
            .getByRole('combobox')
            .filter({ hasText: 'Set billable status' })
            .click()
        await page.getByRole('option', { name: 'Billable', exact: true }).click()
        await page.getByRole('button', { name: 'Update Time Entries' }).click()
        await expect(page.getByRole('dialog')).not.toBeVisible()
        await expect
            .poll(() => mockState.timeEntries.every((timeEntry) => timeEntry.billable))
            .toBe(true)

        await page.getByLabel('Select All').click()
        await page.getByRole('button', { name: 'Delete' }).click()
        await expect(rows(page)).toHaveCount(0)
        await expect.poll(() => mockState.timeEntries.length).toBe(0)
    })
})

test.describe('Lists with more than one page', () => {
    test('loads projects and tasks beyond the first page', async ({ page, mockState }) => {
        // Like a server with a small PAGINATION_PER_PAGE_DEFAULT (issue #137)
        mockState.perPage = 2
        const lateProject = createProject(mockState.organization.id, { name: 'Late Project' })
        const filler = [1, 2, 3].map((index) =>
            createProject(mockState.organization.id, { name: `Filler Project ${index}` })
        )
        mockState.projects.push(...filler, lateProject)
        const fillerTasks = [1, 2, 3, 4].map((index) =>
            createTask(lateProject.id, { name: `Filler Task ${index}` })
        )
        const lateTask = createTask(lateProject.id, { name: 'Late Task' })
        mockState.tasks.push(...fillerTasks, lateTask)
        mockState.timeEntries.unshift(
            createTimeEntry(mockState.organization.id, mockState.user.id, {
                description: 'Entry on a later page',
                start: '2025-01-21T09:00:00Z',
                end: '2025-01-21T10:00:00Z',
                project_id: lateProject.id,
                task_id: lateTask.id,
            })
        )
        await page.reload()

        const entry = row(page, 'Entry on a later page')
        await expect(entry).toBeVisible({ timeout: 10000 })
        await expect(entry.getByText('Late Project').first()).toBeVisible()
        await expect(entry.getByText('Late Task').first()).toBeVisible()
    })
})

test.describe('Authentication', () => {
    test('refreshes an expired access token and retries the request', async ({
        page,
        mockState,
    }) => {
        mockState.expiredAccessTokens = ['mock-access-token']
        const refresh = page.waitForRequest(
            (req) => req.method() === 'POST' && req.url().endsWith('/oauth/token')
        )
        await page.reload()

        await refresh
        await expect(row(page, 'Code review')).toBeVisible({ timeout: 10000 })
        expect(await page.evaluate(() => localStorage.getItem('access_token'))).toContain(
            'mock-refreshed-access-token'
        )
    })
})

test.describe('Running timer sync', () => {
    test('picks up a timer started and stopped in another app', async ({ page, mockState }) => {
        await expect(page.getByText(/no timer running/i)).toBeVisible({ timeout: 10000 })

        mockState.activeTimeEntry = createTimeEntry(mockState.organization.id, mockState.user.id, {
            description: 'Started on the web',
            start: new Date(Date.now() - 5 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
            end: null,
            duration: null,
        })
        // Focusing the window refetches the running entry
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        const description = page
            .getByTestId('dashboard_timer')
            .getByTestId('time_entry_description')
        await expect(description).toHaveValue('Started on the web', { timeout: 10000 })

        mockState.activeTimeEntry = null
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        await expect(description).toHaveValue('', { timeout: 10000 })
        await expect(page.getByText(/no timer running/i)).toBeVisible()
    })
})
