interface FormatSecondsOptions {
    /** Drop the seconds once the duration reaches an hour, e.g. "2h 5m" instead of "2h 5m 30s". */
    compact?: boolean
}

/** Formats a duration in seconds as a human-readable string, e.g. "2h 5m 30s". */
export function formatSeconds(seconds: number, options: FormatSecondsOptions = {}): string {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    const secs = seconds % 60

    if (hours > 0) {
        return options.compact ? `${hours}h ${minutes}m` : `${hours}h ${minutes}m ${secs}s`
    } else if (minutes > 0) {
        return `${minutes}m ${secs}s`
    } else {
        return `${secs}s`
    }
}
