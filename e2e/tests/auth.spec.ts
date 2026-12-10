import { unauthenticatedTest, test, expect } from '../fixtures/electron-test'

unauthenticatedTest.describe('Login page (unauthenticated)', () => {
    unauthenticatedTest('shows the login button when not authenticated', async ({ page }) => {
        const loginButton = page.getByText(/log in with solidtime/i)
        await expect(loginButton).toBeVisible()
    })

    unauthenticatedTest('shows the welcome text on the login page', async ({ page }) => {
        const welcomeText = page.getByText(/welcome to the solidtime desktop client/i)
        await expect(welcomeText).toBeVisible()
    })

    unauthenticatedTest(
        'offers the in-app browser after clicking log in',
        async ({ electronApp, page }) => {
            // Record window.open calls instead of opening a browser or login window
            await electronApp.evaluate(({ BrowserWindow }) => {
                const opened: { url: string; frameName: string }[] = []
                ;(globalThis as Record<string, unknown>).openedLoginWindows = opened
                for (const win of BrowserWindow.getAllWindows()) {
                    win.webContents.setWindowOpenHandler(({ url, frameName }) => {
                        opened.push({ url, frameName })
                        return { action: 'deny' }
                    })
                }
            })
            const openedWindows = () =>
                electronApp.evaluate(
                    () =>
                        (globalThis as Record<string, unknown>).openedLoginWindows as {
                            url: string
                            frameName: string
                        }[]
                )

            const hint = page.getByTestId('in-app-login-hint')
            await expect(hint).toHaveCount(0)

            await page.getByText(/log in with solidtime/i).click()
            await expect(hint).toContainText('Browser not opening?')
            await expect.poll(openedWindows).toHaveLength(1)

            await hint.getByRole('button').click()
            await expect.poll(openedWindows).toHaveLength(2)
            const [first, second] = await openedWindows()
            expect(first.url).toContain('/oauth/authorize')
            expect(first.frameName).toBe('')
            expect(second.url).toBe(first.url)
            expect(second.frameName).toBe('solidtime-in-app-login')
        }
    )

    unauthenticatedTest('can open instance settings modal', async ({ page }) => {
        const settingsButton = page.getByText(/instance settings/i)
        await expect(settingsButton).toBeVisible()
        await settingsButton.click()

        const modal = page.getByRole('dialog')
        await expect(modal).toBeVisible({ timeout: 5000 })
    })
})

test.describe('Authenticated state', () => {
    test('shows the main app when authenticated', async ({ page }) => {
        // The footer shows "No timer running" when authenticated with no active timer
        const footer = page.getByText(/no timer running/i)
        await expect(footer).toBeVisible({ timeout: 10000 })
    })

    test('shows the time page by default', async ({ page }) => {
        await page.waitForURL(/#\/time/, { timeout: 5000 })
        expect(page.url()).toContain('#/time')
    })

    test('shows the sidebar navigation', async ({ page }) => {
        // The sidebar contains navigation buttons (4 icon buttons)
        const sidebarButtons = page.locator(
            '[data-testid="sidebar-navigation"] button, [data-testid="sidebar-navigation"] [role="button"]'
        )
        await expect(sidebarButtons.first()).toBeVisible({ timeout: 5000 })
    })
})
