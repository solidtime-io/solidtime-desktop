/** Deterministic per-app chart colors, stable across ranges and sessions. */

const PALETTE = [
    '#0ea5e9', // sky
    '#10b981', // emerald
    '#f59e0b', // amber
    '#8b5cf6', // violet
    '#f43f5e', // rose
    '#06b6d4', // cyan
    '#84cc16', // lime
    '#f97316', // orange
    '#d946ef', // fuchsia
    '#14b8a6', // teal
]

/** Neutral fallback for merged remainder segments */
export const OTHER_SEGMENT_COLOR = '#a1a1aa'

export function appColor(appName: string): string {
    let hash = 0
    for (let i = 0; i < appName.length; i++) {
        hash = (hash * 31 + appName.charCodeAt(i)) | 0
    }
    return PALETTE[Math.abs(hash) % PALETTE.length]
}
