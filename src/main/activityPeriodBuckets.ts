/**
 * Pure bucketing of activity periods and window activities into the
 * clock-aligned slots the calendar renders. Kept free of Electron and DB
 * imports so it can be unit tested and benchmarked.
 */

// Type definitions for activity period responses
export interface WindowActivityInPeriod {
    appName: string
    label: string | null
    count: number
}

export interface ActivityPeriodResponse {
    start: string
    end: string
    isIdle: boolean
    windowActivities?: WindowActivityInPeriod[]
}

export const DEFAULT_BUCKET_INTERVAL_MS = 10 * 60 * 1000 // 10 minutes in milliseconds

/**
 * Rounds a timestamp down to the nearest bucket boundary.
 */
function floorToInterval(date: Date, intervalMs: number): Date {
    const ms = date.getTime()
    return new Date(ms - (ms % intervalMs))
}

/**
 * Rounds a timestamp up to the nearest bucket boundary.
 */
function ceilToInterval(date: Date, intervalMs: number): Date {
    const ms = date.getTime()
    const remainder = ms % intervalMs
    return remainder === 0 ? new Date(ms) : new Date(ms + (intervalMs - remainder))
}

export interface RawWindowActivity {
    timestamp: string
    durationSeconds: number
    appName: string
    url: string | null
    windowTitle: string | null
}

export interface RawPeriod {
    start: string
    end: string
    isIdle: boolean
}

/**
 * Transforms variable-length activity periods into clock-aligned buckets.
 * Each bucket's idle/active state is determined by majority overlap.
 * Window activities are aggregated per bucket with top 5 by duration.
 */
export function bucketizeActivityPeriods(
    rawPeriods: RawPeriod[],
    allWindowActivities: RawWindowActivity[],
    now: Date,
    bucketIntervalMs: number
): ActivityPeriodResponse[] {
    if (rawPeriods.length === 0) {
        return []
    }

    // Pre-parse period timestamps to avoid repeated Date parsing
    const parsedPeriods = rawPeriods.map((period) => ({
        start: new Date(period.start).getTime(),
        end: new Date(period.end).getTime(),
        isIdle: period.isIdle,
    }))

    // Find the overall time range from all periods
    let minTime = Infinity
    let maxTime = -Infinity
    for (const period of parsedPeriods) {
        if (period.start < minTime) minTime = period.start
        if (period.end > maxTime) maxTime = period.end
    }

    // Generate clock-aligned bucket boundaries
    const bucketStart = floorToInterval(new Date(minTime), bucketIntervalMs).getTime()
    const bucketEnd = ceilToInterval(new Date(maxTime), bucketIntervalMs).getTime()

    const nowMs = now.getTime()
    const bucketCount = Math.max(0, Math.ceil((bucketEnd - bucketStart) / bucketIntervalMs))

    // Distribute each period's overlap onto the buckets it spans, so the cost
    // is O(periods + buckets) instead of O(periods * buckets)
    const activeMs = new Float64Array(bucketCount)
    const idleMs = new Float64Array(bucketCount)
    for (const period of parsedPeriods) {
        if (period.end <= period.start) continue
        const first = Math.max(0, Math.floor((period.start - bucketStart) / bucketIntervalMs))
        const last = Math.min(
            bucketCount - 1,
            Math.floor((period.end - 1 - bucketStart) / bucketIntervalMs)
        )
        for (let i = first; i <= last; i++) {
            const bStart = bucketStart + i * bucketIntervalMs
            const overlap =
                Math.min(bStart + bucketIntervalMs, period.end) - Math.max(bStart, period.start)
            if (overlap > 0) {
                if (period.isIdle) idleMs[i] += overlap
                else activeMs[i] += overlap
            }
        }
    }

    // Sort window activities by start once and sweep them alongside the
    // buckets instead of filtering the full list for every bucket
    const sortedActivities = allWindowActivities
        .map((activity, index) => {
            const start = Date.parse(activity.timestamp)
            return { activity, index, start, end: start + activity.durationSeconds * 1000 }
        })
        .filter((entry) => entry.end > entry.start)
        .sort((a, b) => a.start - b.start || a.index - b.index)
    const domainCache = new Map<string, string | null>()
    let cursor = 0

    const result: ActivityPeriodResponse[] = []

    for (let i = 0; i < bucketCount; i++) {
        // Skip buckets with no overlap (gaps in tracking)
        if (activeMs[i] === 0 && idleMs[i] === 0) {
            continue
        }

        const bStart = bucketStart + i * bucketIntervalMs
        const bEnd = bStart + bucketIntervalMs

        // Determine state: majority wins, active on tie
        const isIdle = idleMs[i] > activeMs[i]

        // Determine the actual end of this bucket (cap at now for in-progress periods)
        const effectiveEnd = Math.min(bEnd, nowMs)

        // Count each window activity in every bucket it overlaps, weighted by the
        // overlapping part, so long sessions show up across their whole span.
        // Activities don't overlap each other, so their ends grow with their starts.
        while (cursor < sortedActivities.length && sortedActivities[cursor]!.end <= bStart) {
            cursor++
        }
        const inBucket: { activity: RawWindowActivity; index: number }[] = []
        for (let j = cursor; j < sortedActivities.length; j++) {
            const entry = sortedActivities[j]!
            if (entry.start >= bEnd) break
            const overlap = Math.min(bEnd, entry.end) - Math.max(bStart, entry.start)
            if (overlap > 0) {
                inBucket.push({
                    activity: { ...entry.activity, durationSeconds: overlap / 1000 },
                    index: entry.index,
                })
            }
        }
        // Keep the original row order so ties in duration resolve as before
        inBucket.sort((a, b) => a.index - b.index)

        const bucketActivities = aggregateWindowActivitiesFromList(
            inBucket.map((entry) => entry.activity),
            domainCache
        )

        result.push({
            start: new Date(bStart).toISOString(),
            end: new Date(effectiveEnd).toISOString(),
            isIdle,
            windowActivities: bucketActivities.length > 0 ? bucketActivities : undefined,
        })
    }

    return result
}

/**
 * Extracts the hostname from a URL, or returns null if invalid.
 */
function extractDomain(url: string | null): string | null {
    if (!url) return null
    try {
        const parsed = new URL(url)
        // Only extract domains from real web URLs, not internal browser pages
        // (e.g. chrome://newtab, about:blank, edge://settings)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return null
        }
        return parsed.hostname
    } catch {
        return null
    }
}

/**
 * Aggregates a pre-filtered list of window activities for a bucket.
 * Groups by display name + window title. For websites, the display name is
 * the domain (e.g. "github.com - Pull Request #42"). For regular apps, it's
 * the app name (e.g. "VS Code - myproject/file.ts"). Returns top 5 activities
 * by total duration.
 */
function aggregateWindowActivitiesFromList(
    activities: RawWindowActivity[],
    domainCache: Map<string, string | null>
): WindowActivityInPeriod[] {
    if (activities.length === 0) {
        return []
    }

    const aggregated = new Map<
        string,
        { appName: string; label: string | null; totalDuration: number }
    >()

    for (const activity of activities) {
        let domain: string | null = null
        if (activity.url) {
            const cached = domainCache.get(activity.url)
            if (cached !== undefined) {
                domain = cached
            } else {
                domain = extractDomain(activity.url)
                domainCache.set(activity.url, domain)
            }
        }
        const windowTitle = activity.windowTitle === 'Untitled' ? null : activity.windowTitle
        const displayName = domain || activity.appName
        const label = windowTitle
        const key = `${displayName}::${label ?? ''}`
        const existing = aggregated.get(key)
        if (existing) {
            existing.totalDuration += activity.durationSeconds
        } else {
            aggregated.set(key, {
                appName: displayName,
                label,
                totalDuration: activity.durationSeconds,
            })
        }
    }

    // Sort by duration descending and take top 5
    return Array.from(aggregated.values())
        .sort((a, b) => b.totalDuration - a.totalDuration)
        .slice(0, 5)
        .map((a) => ({
            appName: a.appName,
            label: a.label,
            count: a.totalDuration,
        }))
}
