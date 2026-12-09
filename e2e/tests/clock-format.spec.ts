import { test, expect } from '../fixtures/electron-test'

test('overrides the organization clock format locally and can restore its default', async ({
    page,
    mockState,
}) => {
    const row = page.getByTestId('time_entry_row').filter({ hasText: 'Code review' })
    const time24 = row.getByRole('button', { name: '14:00 - 15:00' })
    const time12 = row.getByRole('button', { name: '02:00 PM - 03:00 PM' })
    const clockFormat = page.getByRole('combobox', { name: 'Clock format' })

    async function chooseFormat(name: string) {
        await page.evaluate(() => (window.location.hash = '#/settings'))
        await clockFormat.click()
        await page.getByRole('option', { name, exact: true }).click()
        await page.evaluate(() => (window.location.hash = '#/time'))
    }

    await expect(time24).toBeVisible()

    await chooseFormat('12-hour (AM/PM)')
    await expect(time12).toBeVisible()
    expect(mockState.organization.time_format).toBe('24-hours')
    await page.reload()
    await expect(time12).toBeVisible()

    mockState.organization.time_format = '12-hours'
    await page.reload()
    await chooseFormat('24-hour')
    await expect(time24).toBeVisible()

    await chooseFormat('Organization default')
    await expect(time12).toBeVisible()
})
