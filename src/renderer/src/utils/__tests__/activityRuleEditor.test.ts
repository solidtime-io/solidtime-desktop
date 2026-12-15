import { describe, expect, it, vi } from 'vitest'

vi.mock('../theme.ts', async () => {
    const { ref } = await import('vue')
    return { theme: ref('light') }
})

const { isDomain } = await import('../appIcons.ts')
const { prefillFromActivity } = await import('../activityRuleEditor.ts')

describe('isDomain', () => {
    it('accepts host names', () => {
        expect(isDomain('github.com')).toBe(true)
        expect(isDomain('docs.google.com')).toBe(true)
        expect(isDomain('news.example.co.uk')).toBe(true)
    })

    it('rejects app names that only look like host names', () => {
        expect(isDomain('Code.exe')).toBe(false)
        expect(isDomain('Node.js')).toBe(false)
        expect(isDomain('Safari.app')).toBe(false)
        expect(isDomain('LibreOffice')).toBe(false)
        expect(isDomain('Google Chrome')).toBe(false)
        expect(isDomain('192.168.0.1')).toBe(false)
    })
})

describe('prefillFromActivity', () => {
    it('uses a URL condition for websites and an app condition otherwise', () => {
        expect(prefillFromActivity({ appName: 'github.com' })).toMatchObject({
            urlPattern: 'github.com',
            urlMatch: 'contains',
        })
        expect(prefillFromActivity({ appName: 'Code.exe' })).toMatchObject({
            appPattern: 'Code.exe',
            appMatch: 'equals',
        })
    })
})
