import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('../../logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock('os', async (importOriginal) => {
    const actual = await importOriginal<typeof import('os')>()
    return { ...actual, homedir: () => '/home/tester' }
})

import { getXdgDataDirs, getXdgDataHome } from '../linuxDesktopEntries'

describe('host XDG data dirs', () => {
    afterEach(() => {
        vi.unstubAllEnvs()
    })

    it('uses the session XDG variables outside Flatpak', () => {
        vi.stubEnv('FLATPAK_ID', '')
        vi.stubEnv('XDG_DATA_HOME', '/home/tester/data')
        vi.stubEnv('XDG_DATA_DIRS', '/usr/share:/opt/share')

        expect(getXdgDataHome()).toBe('/home/tester/data')
        expect(getXdgDataDirs()).toEqual(['/usr/share', '/opt/share'])
    })

    it('reads the host dirs instead of the sandbox runtime inside Flatpak', () => {
        vi.stubEnv('FLATPAK_ID', 'io.solidtime.Solidtime')
        vi.stubEnv('XDG_DATA_HOME', '/home/tester/.var/app/io.solidtime.Solidtime/data')
        vi.stubEnv('XDG_DATA_DIRS', '/app/share:/usr/share')
        vi.stubEnv('HOST_XDG_DATA_HOME', '')

        expect(getXdgDataHome()).toBe('/home/tester/.local/share')
        expect(getXdgDataDirs()).toEqual([
            '/run/host/usr/local/share',
            '/run/host/usr/share',
            '/run/host/share',
        ])
    })

    it('honours the host data home Flatpak passes through', () => {
        vi.stubEnv('FLATPAK_ID', 'io.solidtime.Solidtime')
        vi.stubEnv('HOST_XDG_DATA_HOME', '/home/tester/custom-data')

        expect(getXdgDataHome()).toBe('/home/tester/custom-data')
    })
})
