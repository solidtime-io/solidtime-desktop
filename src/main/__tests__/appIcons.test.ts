import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs/promises'
import * as os from 'os'
import * as path from 'path'

const mocks = vi.hoisted(() => ({
    userData: '',
    openWindowsAsync: vi.fn(),
}))

vi.mock('electron', () => ({
    app: { getPath: () => mocks.userData },
    ipcMain: { handle: vi.fn() },
    net: { fetch: vi.fn() },
    BrowserWindow: { getAllWindows: () => [] },
}))
vi.mock('@miniben90/x-win', () => ({ openWindowsAsync: mocks.openWindowsAsync }))
vi.mock('../activity/linuxAppIcon', () => ({ resolveLinuxAppIconDataUrl: vi.fn() }))
vi.mock('../iconDownscale', () => ({
    downscaleIconPng: () => null,
    downscaleIconDataUrl: (dataUrl: string) => dataUrl,
}))

// The 8-byte PNG signature is all the cache checks
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01])
const DAY_MS = 24 * 60 * 60 * 1000

mocks.userData = await fs.mkdtemp(path.join(os.tmpdir(), 'app-icons-test-'))
const { captureAppIcon, getAppIcon } = await import('../appIcons')

async function writeCachedIcon(fileName: string, ageDays: number): Promise<void> {
    const dir = path.join(mocks.userData, 'app-icons')
    await fs.mkdir(dir, { recursive: true })
    const file = path.join(dir, fileName)
    await fs.writeFile(file, PNG)
    const mtime = new Date(Date.now() - ageDays * DAY_MS)
    await fs.utimes(file, mtime, mtime)
}

async function flush(): Promise<void> {
    for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve))
}

beforeEach(() => {
    mocks.openWindowsAsync.mockReset().mockResolvedValue([])
})

afterAll(async () => {
    await fs.rm(mocks.userData, { recursive: true, force: true })
})

describe('captureAppIcon', () => {
    it('refreshes a stale icon even after a view has loaded it', async () => {
        await writeCachedIcon('stale.png', 10)
        expect(await getAppIcon('Stale')).toMatch(/^data:image\/png;base64,/)

        captureAppIcon('Stale')
        await flush()

        expect(mocks.openWindowsAsync).toHaveBeenCalledTimes(1)
    })

    it('leaves a recent icon alone', async () => {
        await writeCachedIcon('fresh.png', 1)
        await getAppIcon('Fresh')

        captureAppIcon('Fresh')
        await flush()

        expect(mocks.openWindowsAsync).not.toHaveBeenCalled()
    })
})
