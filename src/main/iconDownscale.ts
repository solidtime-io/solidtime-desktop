import { nativeImage } from 'electron'

/**
 * App icons are only ever shown at 16-20px, but macOS hands out 1024x1024
 * PNGs (several hundred KB each). Shrinking them keeps the icon IPC payload
 * and the decoded bitmaps in the renderer small.
 */
export const MAX_ICON_SIZE = 64

/** Returns a PNG buffer no larger than MAX_ICON_SIZE, or null if it is already small enough or unreadable. */
export function downscaleIconPng(buffer: Buffer): Buffer | null {
    try {
        const image = nativeImage.createFromBuffer(buffer)
        if (image.isEmpty()) return null
        const { width, height } = image.getSize()
        if (width <= MAX_ICON_SIZE && height <= MAX_ICON_SIZE) return null
        const scale = MAX_ICON_SIZE / Math.max(width, height)
        return image
            .resize({
                width: Math.max(1, Math.round(width * scale)),
                height: Math.max(1, Math.round(height * scale)),
                quality: 'best',
            })
            .toPNG()
    } catch {
        return null
    }
}

/** Data URL variant of downscaleIconPng; returns the input unchanged when no resize is needed. */
export function downscaleIconDataUrl(dataUrl: string): string {
    const match = /^data:image\/png;base64,(.*)$/.exec(dataUrl)
    if (!match) return dataUrl
    const resized = downscaleIconPng(Buffer.from(match[1]!, 'base64'))
    return resized ? `data:image/png;base64,${resized.toString('base64')}` : dataUrl
}
