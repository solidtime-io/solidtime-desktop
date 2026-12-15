/**
 * Picks a site's icon from the <link> tags of its page, for sites without /favicon.ico.
 * Prefers rel="icon" over apple-touch-icon, and among those an SVG, then the largest size.
 */
export function findIconUrl(html: string, pageUrl: string): string | null {
    // Icons are declared in the head; the body can be large and isn't needed
    const headEnd = html.search(/<\/head>/i)
    const head = headEnd === -1 ? html : html.slice(0, headEnd)

    let best: { url: string; score: number } | null = null
    for (const [tag] of head.matchAll(/<link\b[^>]*>/gi)) {
        const attributes = parseAttributes(tag)
        const rel = (attributes.rel ?? '').toLowerCase().split(/\s+/)
        const href = attributes.href?.trim()
        if (!href) continue

        let score: number
        if (rel.includes('icon')) score = 2000
        else if (rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed'))
            score = 1000
        else continue

        const type = (attributes.type ?? '').toLowerCase()
        if (type === 'image/svg+xml' || /\.svg(\?|#|$)/i.test(href)) score += 999
        else score += Math.min(largestSize(attributes.sizes), 998)

        const url = resolveIconUrl(href, pageUrl)
        if (url && (!best || score > best.score)) best = { url, score }
    }
    return best?.url ?? null
}

function parseAttributes(tag: string): Record<string, string> {
    const attributes: Record<string, string> = {}
    for (const match of tag.matchAll(/([a-z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
        attributes[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '')
    }
    return attributes
}

function decodeEntities(value: string): string {
    return value
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
}

/** The largest width in a sizes attribute such as "16x16 32x32", or 0 */
function largestSize(sizes: string | undefined): number {
    if (!sizes) return 0
    return Math.max(0, ...[...sizes.matchAll(/(\d+)x\d+/gi)].map((match) => Number(match[1])))
}

function resolveIconUrl(href: string, pageUrl: string): string | null {
    if (/^data:image\//i.test(href)) return href
    try {
        const url = new URL(href, pageUrl)
        return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null
    } catch {
        return null
    }
}
