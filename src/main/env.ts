export function isE2ETesting(): boolean {
    return process.env.E2E_TESTING === 'true'
}

/** True inside a Flatpak sandbox, where Flathub delivers updates instead of electron-updater. */
export function isFlatpak(): boolean {
    return Boolean(process.env.FLATPAK_ID)
}
