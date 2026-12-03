/**
 * Derives a dominant color per app from its icon so chart segments match the
 * icon next to them. Falls back to the hashed palette color while the icon
 * loads or when it has no usable color.
 */

import { computed, ref, watch, type Ref } from 'vue'
import { appColor } from './appColors.ts'
import { useAppIcons } from './appIcons.ts'

// Icons are sampled at this size; small enough to be cheap, large enough for a stable histogram
const SAMPLE_SIZE = 24
// Hue buckets used to find the most common colorful hue
const HUE_BUCKETS = 12
// Pixels below these thresholds are treated as background, outline or shadow
const MIN_ALPHA = 128
const MIN_SATURATION = 0.25
const MIN_LIGHTNESS = 0.15
const MAX_LIGHTNESS = 0.9

// Module-level cache so switching chart variants or ranges never re-samples an icon
const colorCache = new Map<string, string>()
const pending = new Map<string, Promise<string | null>>()

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
    const rn = r / 255
    const gn = g / 255
    const bn = b / 255
    const max = Math.max(rn, gn, bn)
    const min = Math.min(rn, gn, bn)
    const l = (max + min) / 2
    if (max === min) return [0, 0, l]
    const d = max - min
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    let h: number
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6
    else if (max === gn) h = ((bn - rn) / d + 2) / 6
    else h = ((rn - gn) / d + 4) / 6
    return [h, s, l]
}

function toHex(value: number): string {
    return Math.round(Math.min(255, Math.max(0, value)))
        .toString(16)
        .padStart(2, '0')
}

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image()
        image.onload = () => resolve(image)
        image.onerror = () => reject(new Error('Icon failed to load'))
        image.src = src
    })
}

/**
 * Picks the most common colorful hue in the icon and returns the average color
 * of the pixels in that hue bucket. Returns null for icons without any colorful pixels.
 */
async function dominantColor(dataUrl: string): Promise<string | null> {
    const image = await loadImage(dataUrl)
    const canvas = document.createElement('canvas')
    canvas.width = SAMPLE_SIZE
    canvas.height = SAMPLE_SIZE
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null
    context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
    const { data } = context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE)

    const buckets = Array.from({ length: HUE_BUCKETS }, () => ({
        weight: 0,
        r: 0,
        g: 0,
        b: 0,
    }))

    for (let i = 0; i < data.length; i += 4) {
        const alpha = data[i + 3]
        if (alpha < MIN_ALPHA) continue
        const r = data[i]
        const g = data[i + 1]
        const b = data[i + 2]
        const [h, s, l] = rgbToHsl(r, g, b)
        if (s < MIN_SATURATION || l < MIN_LIGHTNESS || l > MAX_LIGHTNESS) continue
        // Saturated pixels count more so a vivid brand color beats a large pastel area
        const weight = s
        const bucket = buckets[Math.min(HUE_BUCKETS - 1, Math.floor(h * HUE_BUCKETS))]
        bucket.weight += weight
        bucket.r += r * weight
        bucket.g += g * weight
        bucket.b += b * weight
    }

    const best = buckets.reduce((a, b) => (b.weight > a.weight ? b : a))
    if (best.weight === 0) return null
    return `#${toHex(best.r / best.weight)}${toHex(best.g / best.weight)}${toHex(best.b / best.weight)}`
}

function resolveColor(appName: string, dataUrl: string): Promise<string | null> {
    let promise = pending.get(appName)
    if (!promise) {
        promise = dominantColor(dataUrl)
            .catch(() => null)
            .then((color) => {
                if (color) colorCache.set(appName, color)
                pending.delete(appName)
                return color
            })
        pending.set(appName, promise)
    }
    return promise
}

/**
 * Reactive map of app name to chart color. Every requested app always has a
 * color; icon-derived colors replace the hashed fallback as they resolve.
 */
export function useAppIconColors(appNames: Ref<string[]>) {
    const { icons } = useAppIcons(appNames)
    // Bumped whenever a new icon color resolves so `colors` recomputes
    const version = ref(0)

    watch(
        icons,
        (loaded) => {
            for (const [appName, dataUrl] of Object.entries(loaded)) {
                if (!dataUrl || colorCache.has(appName)) continue
                void resolveColor(appName, dataUrl).then((color) => {
                    if (color) version.value++
                })
            }
        },
        { immediate: true }
    )

    const colors = computed<Record<string, string>>(() => {
        void version.value
        const result: Record<string, string> = {}
        for (const appName of appNames.value) {
            result[appName] = colorCache.get(appName) ?? appColor(appName)
        }
        return result
    })

    return { colors, icons }
}
