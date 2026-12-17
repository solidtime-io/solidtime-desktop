import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, ipcMain: { handle: vi.fn() } }))
vi.mock('../db/client', () => ({ client: {}, db: {} }))
vi.mock('@sentry/electron/main', () => ({}))

const { updateChannelToPersist } = await import('../settings')

describe('update channel setting', () => {
    it('saves the beta channel when a beta build starts without a stored channel', () => {
        expect(updateChannelToPersist(null, '0.4.1-beta.1')).toBe('beta')
    })

    it('leaves a stored channel and stable builds alone', () => {
        expect(updateChannelToPersist('stable', '0.4.1-beta.1')).toBeNull()
        expect(updateChannelToPersist('beta', '0.4.1-beta.1')).toBeNull()
        expect(updateChannelToPersist(null, '0.4.1')).toBeNull()
    })
})
