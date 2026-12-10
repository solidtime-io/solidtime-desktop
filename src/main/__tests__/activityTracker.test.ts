import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WindowChangeHandler, WindowInfo } from '../activity/backend'

const mocks = vi.hoisted(() => ({
    insertValues: vi.fn().mockResolvedValue(undefined),
    updateSet: vi.fn(),
    backendStart: vi.fn(),
    captureAppIcon: vi.fn(),
}))

vi.mock('electron', () => ({
    ipcMain: { handle: vi.fn() },
    powerMonitor: { on: vi.fn() },
}))
vi.mock('../appIcons', () => ({
    captureAppIcon: mocks.captureAppIcon,
}))
vi.mock('../db/client', () => ({
    db: {
        insert: () => ({ values: mocks.insertValues }),
        update: () => ({
            set: (values: unknown) => {
                mocks.updateSet(values)
                return { where: () => Promise.resolve() }
            },
        }),
    },
}))
vi.mock('../db/schema', () => ({
    windowActivities: { timestamp: 'timestamp', appName: 'appName' },
    validateNewWindowActivity: (activity: unknown) => activity,
}))
vi.mock('../settings', () => ({
    getAppSettings: async () => ({ activityTrackingEnabled: true }),
}))
vi.mock('../permissions', () => ({
    hasScreenRecordingPermission: () => true,
}))
vi.mock('../activity/xWinBackend', () => ({
    XWinBackend: class {
        async start(onChange: WindowChangeHandler) {
            mocks.backendStart(onChange)
        }

        async getActive() {
            return null
        }

        async stop() {
            return
        }
    },
}))

import { initializeActivityTracker, stopActivityTracking } from '../activityTracker'

function makeWindow(id: number, title: string): WindowInfo {
    return {
        id,
        title,
        os: 'darwin',
        info: { execName: 'app', name: 'App', path: '/', processId: 100 },
        position: { x: 0, y: 0, width: 1920, height: 1050, isFullScreen: false },
        usage: { memory: 1 },
    }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    mocks.insertValues.mockClear()
    mocks.updateSet.mockClear()
    mocks.backendStart.mockClear()
    mocks.captureAppIcon.mockClear()
})

afterEach(async () => {
    await stopActivityTracking()
    vi.useRealTimers()
})

describe('handleWindowChange overlay guard', () => {
    it('keeps one activity across an unresolved untitled overlay event', async () => {
        vi.setSystemTime(new Date('2026-09-01T10:00:00Z'))
        await initializeActivityTracker()
        const onChange: WindowChangeHandler = mocks.backendStart.mock.calls[0][0]

        onChange(makeWindow(1, 'Doc'))
        await flush()

        // Overlay event the backend could not resolve (e.g. a fullscreen
        // space transition). Without the guard this splits the activity.
        vi.setSystemTime(new Date('2026-09-01T10:00:05Z'))
        onChange(makeWindow(2, ''))
        await flush()

        vi.setSystemTime(new Date('2026-09-01T10:00:10Z'))
        onChange(makeWindow(3, 'Other doc'))
        await flush()

        expect(mocks.insertValues).toHaveBeenCalledTimes(1)
        const saved = mocks.insertValues.mock.calls[0][0]
        expect(saved.windowTitle).toBe('Doc')
        expect(saved.durationSeconds).toBe(10)
    })
})

describe('handleWindowChange unidentified windows', () => {
    function lockScreenWindow(): WindowInfo {
        return {
            ...makeWindow(99, ''),
            info: { execName: '', name: '', path: '', processId: 0 },
        }
    }

    it('closes the current activity and never records the lock screen', async () => {
        vi.setSystemTime(new Date('2026-09-07T10:00:00Z'))
        await initializeActivityTracker()
        const onChange: WindowChangeHandler = mocks.backendStart.mock.calls[0][0]

        onChange(makeWindow(1, 'Doc'))
        await flush()

        vi.setSystemTime(new Date('2026-09-07T10:00:05Z'))
        onChange(lockScreenWindow())
        await flush()

        // Unlock four minutes later; that time must not land anywhere.
        vi.setSystemTime(new Date('2026-09-07T10:04:05Z'))
        onChange(makeWindow(3, 'Other doc'))
        await flush()

        vi.setSystemTime(new Date('2026-09-07T10:04:15Z'))
        onChange(makeWindow(4, 'Third doc'))
        await flush()

        expect(mocks.insertValues).toHaveBeenCalledTimes(2)
        const [first, second] = mocks.insertValues.mock.calls.map((call) => call[0])
        expect(first.windowTitle).toBe('Doc')
        expect(first.durationSeconds).toBe(5)
        expect(second.windowTitle).toBe('Other doc')
        expect(second.durationSeconds).toBe(10)
        expect(mocks.insertValues.mock.calls.some((call) => call[0].appName === 'Unknown')).toBe(
            false
        )
    })

    it('ignores a lock screen arriving before any identified window', async () => {
        vi.setSystemTime(new Date('2026-09-07T10:00:00Z'))
        await initializeActivityTracker()
        const onChange: WindowChangeHandler = mocks.backendStart.mock.calls[0][0]

        onChange(lockScreenWindow())
        await flush()

        vi.setSystemTime(new Date('2026-09-07T10:02:00Z'))
        onChange(makeWindow(1, 'Doc'))
        await flush()

        vi.setSystemTime(new Date('2026-09-07T10:02:07Z'))
        onChange(makeWindow(2, 'Other'))
        await flush()

        expect(mocks.insertValues).toHaveBeenCalledTimes(1)
        expect(mocks.insertValues.mock.calls[0][0].windowTitle).toBe('Doc')
        expect(mocks.insertValues.mock.calls[0][0].durationSeconds).toBe(7)
    })
})

describe('sub-second focus flicker', () => {
    it('extends the previous row instead of splitting the same window in two', async () => {
        vi.setSystemTime(new Date('2026-09-08T10:00:00.000Z'))
        await initializeActivityTracker()
        const onChange: WindowChangeHandler = mocks.backendStart.mock.calls[0][0]

        onChange(makeWindow(1, 'Doc'))
        await flush()

        vi.setSystemTime(new Date('2026-09-08T10:00:05.000Z'))
        onChange(makeWindow(2, 'Popup'))
        await flush()

        // Popup lasts 0.5s so it floors to 0s and is not stored.
        vi.setSystemTime(new Date('2026-09-08T10:00:05.500Z'))
        onChange(makeWindow(1, 'Doc'))
        await flush()

        vi.setSystemTime(new Date('2026-09-08T10:00:12.000Z'))
        onChange(makeWindow(3, 'Other'))
        await flush()

        expect(mocks.insertValues).toHaveBeenCalledTimes(1)
        expect(mocks.updateSet).toHaveBeenCalledTimes(1)
        expect(mocks.updateSet.mock.calls[0][0]).toEqual({
            durationSeconds: 12,
            end: '2026-09-08T10:00:12.000Z',
        })
    })

    it('does not merge when the other window was visible for a second or more', async () => {
        vi.setSystemTime(new Date('2026-09-08T11:00:00.000Z'))
        await initializeActivityTracker()
        const onChange: WindowChangeHandler = mocks.backendStart.mock.calls[0][0]

        onChange(makeWindow(1, 'Doc'))
        await flush()
        vi.setSystemTime(new Date('2026-09-08T11:00:05.000Z'))
        onChange(makeWindow(2, 'Popup'))
        await flush()
        vi.setSystemTime(new Date('2026-09-08T11:00:07.000Z'))
        onChange(makeWindow(1, 'Doc'))
        await flush()
        vi.setSystemTime(new Date('2026-09-08T11:00:12.000Z'))
        onChange(makeWindow(3, 'Other'))
        await flush()

        expect(mocks.insertValues).toHaveBeenCalledTimes(3)
        expect(mocks.updateSet).not.toHaveBeenCalled()
    })
})

describe('handleWindowChange icon capture', () => {
    it('captures the icon of each newly focused app', async () => {
        vi.setSystemTime(new Date('2026-09-01T10:00:00Z'))
        await initializeActivityTracker()
        const onChange: WindowChangeHandler = mocks.backendStart.mock.calls[0][0]

        onChange(makeWindow(1, 'Doc'))
        await flush()

        expect(mocks.captureAppIcon).toHaveBeenCalledWith('App')
    })
})
