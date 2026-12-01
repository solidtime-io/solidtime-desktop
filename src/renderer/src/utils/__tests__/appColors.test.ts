import { describe, expect, it } from 'vitest'
import { appColor } from '../appColors'

describe('appColor', () => {
    it('returns the same color for the same app every time', () => {
        expect(appColor('Visual Studio Code')).toBe(appColor('Visual Studio Code'))
    })

    it('returns a hex color for any name, including an empty one', () => {
        for (const name of ['', 'Code', 'Google Chrome', 'Slack', 'ターミナル']) {
            expect(appColor(name)).toMatch(/^#[0-9a-f]{6}$/)
        }
    })

    it('spreads common apps across more than one color', () => {
        const names = ['Code', 'Google Chrome', 'Slack', 'Terminal', 'Figma', 'Finder', 'Mail']
        expect(new Set(names.map(appColor)).size).toBeGreaterThan(1)
    })
})
