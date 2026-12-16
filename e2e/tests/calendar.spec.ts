import { test, expect } from '../fixtures/electron-test'
import { createTimeEntry } from '../mocks/data'
import type { Page } from '@playwright/test'
import type { MockState } from '../mocks/api-handler'

function todayAt(hour: number): string {
    const now = new Date()
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, 0, 0, 0)
    return date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

async function openCalendarWithEntry(page: Page, mockState: MockState, description: string) {
    mockState.timeEntries.unshift(
        createTimeEntry(mockState.organization.id, mockState.user.id, {
            description,
            start: todayAt(9),
            end: todayAt(10),
            duration: 3600,
        })
    )
    await page.reload()
    await page.evaluate(() => (window.location.hash = '#/calendar'))
    const event = page.locator('.fc-event').filter({ hasText: description }).first()
    await expect(event).toBeVisible({ timeout: 10000 })
    return event
}

test.describe('Calendar', () => {
    test('editing an entry in the modal saves it', async ({ page, mockState }) => {
        const event = await openCalendarWithEntry(page, mockState, 'Calendar entry')
        await event.click()
        const dialog = page.getByRole('dialog')
        await expect(dialog).toBeVisible()

        await dialog.getByPlaceholder('What did you work on?').fill('Edited in the calendar')
        await dialog.getByRole('button', { name: 'Update Time Entry' }).click()

        await expect(
            page.locator('.fc-event').filter({ hasText: 'Edited in the calendar' })
        ).toBeVisible()
        await expect
            .poll(() => mockState.timeEntries.map((timeEntry) => timeEntry.description))
            .toContain('Edited in the calendar')
    })

    test('duplicating an entry from the context menu creates a copy', async ({
        page,
        mockState,
    }) => {
        const event = await openCalendarWithEntry(page, mockState, 'Entry to copy')
        await event.click({ button: 'right' })
        await page.getByRole('menuitem', { name: 'Duplicate' }).click()

        await expect(page.locator('.fc-event').filter({ hasText: 'Entry to copy' })).toHaveCount(2)
        await expect
            .poll(
                () =>
                    mockState.timeEntries.filter(
                        (timeEntry) => timeEntry.description === 'Entry to copy'
                    ).length
            )
            .toBe(2)
    })

    test('deleting an entry in the modal removes it', async ({ page, mockState }) => {
        const event = await openCalendarWithEntry(page, mockState, 'Entry to delete')
        await event.click()
        await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()

        await expect(page.locator('.fc-event').filter({ hasText: 'Entry to delete' })).toHaveCount(
            0
        )
        await expect
            .poll(() => mockState.timeEntries.map((timeEntry) => timeEntry.description))
            .not.toContain('Entry to delete')
    })
})
