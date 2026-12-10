import { app, BrowserWindow } from 'electron'

export function registerDeeplinkListeners(mainWindow: BrowserWindow) {
    // handle linux and windows deeplinks
    app.on('second-instance', (_, commandLine) => {
        // Someone tried to run a second instance, we should focus our window.
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore()
            mainWindow.show()
            mainWindow.focus()
        }
        // Search rather than take the last argument: launch wrappers such as
        // Flatpak's zypak can append flags after the URL.
        const url = commandLine.find((arg) => arg.startsWith('solidtime://'))
        if (url) {
            mainWindow.webContents.send('openDeeplink', url)
        }
    })
    // handle mac os deeplinks
    app.on('open-url', (_, url) => {
        mainWindow.webContents.send('openDeeplink', url)
    })
}
