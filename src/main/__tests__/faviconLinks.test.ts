import { describe, expect, it } from 'vitest'
import { findIconUrl } from '../faviconLinks'

const page = 'https://thephp.foundation/'

describe('findIconUrl', () => {
    it('resolves a relative icon link against the page', () => {
        const html = '<head><link rel="icon" href="/assets/icon.png"></head>'
        expect(findIconUrl(html, page)).toBe('https://thephp.foundation/assets/icon.png')
    })

    it('accepts "shortcut icon" and single-quoted or unquoted attributes', () => {
        expect(findIconUrl("<link rel='shortcut icon' href='/a.ico'>", page)).toBe(
            'https://thephp.foundation/a.ico'
        )
        expect(findIconUrl('<link href=/b.png rel=icon>', page)).toBe(
            'https://thephp.foundation/b.png'
        )
    })

    it('prefers an SVG, then the largest size', () => {
        const html = `
            <link rel="icon" sizes="16x16" href="/16.png">
            <link rel="icon" sizes="32x32 64x64" href="/64.png">
            <link rel="icon" type="image/svg+xml" href="/icon.svg">`
        expect(findIconUrl(html, page)).toBe('https://thephp.foundation/icon.svg')
        expect(findIconUrl(html.replace(/<link[^>]*svg[^>]*>/, ''), page)).toBe(
            'https://thephp.foundation/64.png'
        )
    })

    it('prefers rel="icon" over apple-touch-icon and falls back to it', () => {
        const touch = '<link rel="apple-touch-icon" sizes="180x180" href="/touch.png">'
        expect(findIconUrl(touch + '<link rel="icon" href="/small.png">', page)).toBe(
            'https://thephp.foundation/small.png'
        )
        expect(findIconUrl(touch, page)).toBe('https://thephp.foundation/touch.png')
    })

    it('ignores other links, links in the body and non-web URLs', () => {
        const html = `
            <link rel="stylesheet" href="/style.css">
            <link rel="mask-icon" href="/mask.svg">
            <link rel="icon" href="javascript:alert(1)">
            </head><body><link rel="icon" href="/body.png"></body>`
        expect(findIconUrl(html, page)).toBeNull()
    })

    it('keeps inline data icons and decodes entities in links', () => {
        expect(findIconUrl('<link rel="icon" href="data:image/png;base64,AAAA">', page)).toBe(
            'data:image/png;base64,AAAA'
        )
        expect(findIconUrl('<link rel="icon" href="/i.png?a=1&amp;b=2">', page)).toBe(
            'https://thephp.foundation/i.png?a=1&b=2'
        )
    })
})
