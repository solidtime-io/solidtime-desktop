import { describe, expect, it } from 'vitest'
import { compileMatcher, type RuleConditions } from '../matcher'

const none: RuleConditions = {
    appPattern: null,
    appMatch: 'equals',
    titlePattern: null,
    titleMatch: 'contains',
    urlPattern: null,
    urlMatch: 'contains',
}

const activity = (
    appName: string,
    windowTitle: string | null = null,
    url: string | null = null
) => ({
    appName,
    windowTitle,
    url,
})

describe('compileMatcher', () => {
    it('matches nothing without conditions', () => {
        expect(compileMatcher(none)(activity('LibreOffice'))).toBe(false)
    })

    it('compares app names case-insensitively with equals', () => {
        const matches = compileMatcher({ ...none, appPattern: 'libreoffice' })
        expect(matches(activity('LibreOffice'))).toBe(true)
        expect(matches(activity('LibreOffice Calc'))).toBe(false)
    })

    it('supports contains case-insensitively', () => {
        expect(
            compileMatcher({ ...none, titlePattern: 'INVOICE', titleMatch: 'contains' })(
                activity('Writer', 'Invoice 2026.odt')
            )
        ).toBe(true)
    })

    it('requires every set condition to match', () => {
        const matches = compileMatcher({
            ...none,
            appPattern: 'Google Chrome',
            urlPattern: 'github.com',
        })
        expect(matches(activity('Google Chrome', 'x', 'https://github.com'))).toBe(true)
        expect(matches(activity('Google Chrome', 'x', 'https://gitlab.com'))).toBe(false)
        expect(matches(activity('Firefox', 'x', 'https://github.com'))).toBe(false)
    })

    it('never matches a missing URL', () => {
        const matches = compileMatcher({ ...none, urlPattern: 'a' })
        expect(matches(activity('Writer', 'a', null))).toBe(false)
    })
})
