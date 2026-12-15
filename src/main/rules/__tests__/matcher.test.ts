import { describe, expect, it } from 'vitest'
import { compileMatcher, validatePattern, type RuleConditions } from '../matcher'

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

    it('supports contains and regex', () => {
        expect(
            compileMatcher({ ...none, titlePattern: 'INVOICE', titleMatch: 'contains' })(
                activity('Writer', 'Invoice 2026.odt')
            )
        ).toBe(true)
        expect(
            compileMatcher({
                ...none,
                urlPattern: '^https://github\\.com/acme/',
                urlMatch: 'regex',
            })(activity('Chrome', 'PR', 'https://github.com/acme/app/pull/1'))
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

    it('matches regexes case-insensitively, including character classes', () => {
        const matches = compileMatcher({
            ...none,
            titlePattern: '^[A-Z]+ report\\b',
            titleMatch: 'regex',
        })
        expect(matches(activity('Writer', 'quarterly Report.odt'))).toBe(true)
        expect(matches(activity('Writer', 'QUARTERLY REPORT'))).toBe(true)
        expect(matches(activity('Writer', 'reports'))).toBe(false)
    })

    it('keeps escapes like \\S intact when ignoring case', () => {
        const matches = compileMatcher({ ...none, titlePattern: '^\\S+$', titleMatch: 'regex' })
        expect(matches(activity('Writer', 'NoSpaces'))).toBe(true)
        expect(matches(activity('Writer', 'has spaces'))).toBe(false)
    })

    it('runs patterns that would backtrack catastrophically in linear time', () => {
        const matches = compileMatcher({
            ...none,
            titlePattern: '(.*\\s)*invoice',
            titleMatch: 'regex',
        })
        const started = performance.now()
        expect(matches(activity('Writer', 'a '.repeat(240) + '!'))).toBe(false)
        expect(
            compileMatcher({ ...none, titlePattern: '(\\w+)*$x', titleMatch: 'regex' })(
                activity('Writer', 'a'.repeat(400) + '!')
            )
        ).toBe(false)
        expect(performance.now() - started).toBeLessThan(200)
    })

    it('treats an invalid regex as no match', () => {
        const matches = compileMatcher({ ...none, appPattern: '(', appMatch: 'regex' })
        expect(matches(activity('('))).toBe(false)
    })
})

describe('validatePattern', () => {
    it('rejects invalid regular expressions only', () => {
        expect(validatePattern('(', 'regex')).not.toBeNull()
        expect(validatePattern('(', 'contains')).toBeNull()
        expect(validatePattern('a+', 'regex')).toBeNull()
    })

    it('rejects lookarounds and backreferences', () => {
        expect(validatePattern('(?=a)b', 'regex')).toMatch(/not supported/)
        expect(validatePattern('(a)\\1', 'regex')).toMatch(/not supported/)
    })

    it('rejects overly long regular expressions', () => {
        expect(validatePattern('a'.repeat(201), 'regex')).not.toBeNull()
        expect(validatePattern('a'.repeat(201), 'contains')).toBeNull()
    })
})
