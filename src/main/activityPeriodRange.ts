export interface ClippablePeriod {
    start: string
    end: string
    isIdle: boolean
}

/**
 * Clips periods to [rangeStart, rangeEnd], all UTC ISO strings (which compare in time
 * order). Periods outside the range are dropped, so work across midnight or the edge of
 * the week only counts inside the requested range.
 */
export function clipPeriodsToRange<T extends ClippablePeriod>(
    periods: T[],
    rangeStart: string,
    rangeEnd: string
): ClippablePeriod[] {
    return periods
        .filter((period) => period.end > rangeStart && period.start < rangeEnd)
        .map((period) => ({
            start: period.start < rangeStart ? rangeStart : period.start,
            end: period.end > rangeEnd ? rangeEnd : period.end,
            isIdle: period.isIdle,
        }))
}
