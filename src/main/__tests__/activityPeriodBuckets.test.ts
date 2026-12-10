import { describe, expect, it } from 'vitest'
import { bucketizeActivityPeriods, type RawWindowActivity } from '../activityPeriodBuckets'

const MIN = 60 * 1000

function activity(
    timestamp: string,
    durationSeconds: number,
    appName: string,
    windowTitle: string | null = 'Doc',
    url: string | null = null
): RawWindowActivity {
    return { timestamp, durationSeconds, appName, url, windowTitle }
}

describe('bucketizeActivityPeriods', () => {
    const now = new Date('2026-07-14T12:00:00.000Z')

    it('decides idle state by majority overlap and skips gaps', () => {
        const result = bucketizeActivityPeriods(
            [
                {
                    start: '2026-07-14T09:00:00.000Z',
                    end: '2026-07-14T09:10:00.000Z',
                    isIdle: false,
                },
                {
                    start: '2026-07-14T09:10:00.000Z',
                    end: '2026-07-14T09:15:00.000Z',
                    isIdle: true,
                },
                {
                    start: '2026-07-14T09:20:00.000Z',
                    end: '2026-07-14T09:28:00.000Z',
                    isIdle: true,
                },
                // gap 09:30 - 09:45
                {
                    start: '2026-07-14T09:45:00.000Z',
                    end: '2026-07-14T10:00:00.000Z',
                    isIdle: false,
                },
            ],
            [],
            now,
            15 * MIN
        )
        expect(result.map((b) => [b.start.slice(11, 16), b.isIdle])).toEqual([
            ['09:00', false],
            ['09:15', true],
            ['09:45', false],
        ])
    })

    it('aggregates the top 5 activities per bucket, counting boundary starts in both buckets', () => {
        const activities = [
            activity('2026-07-14T09:01:00.000Z', 60, 'Code', 'a.ts'),
            activity('2026-07-14T09:02:00.000Z', 30, 'Code', 'a.ts'),
            activity('2026-07-14T09:03:00.000Z', 120, 'Chrome', 'PR', 'https://github.com/x'),
            activity('2026-07-14T09:04:00.000Z', 10, 'Chrome', 'Tab', 'chrome://newtab'),
            activity('2026-07-14T09:05:00.000Z', 5, 'Slack', 'Untitled'),
            activity('2026-07-14T09:06:00.000Z', 4, 'Mail'),
            activity('2026-07-14T09:07:00.000Z', 3, 'Notes'),
            // exactly on the 09:15 boundary: inclusive end, so it counts for both buckets
            activity('2026-07-14T09:15:00.000Z', 1, 'Terminal'),
        ]
        const result = bucketizeActivityPeriods(
            [{ start: '2026-07-14T09:00:00.000Z', end: '2026-07-14T09:30:00.000Z', isIdle: false }],
            // unsorted input must not matter
            [...activities].reverse(),
            now,
            15 * MIN
        )
        expect(result[0]!.windowActivities).toEqual([
            { appName: 'github.com', label: 'PR', count: 120 },
            { appName: 'Code', label: 'a.ts', count: 90 },
            { appName: 'Chrome', label: 'Tab', count: 10 },
            { appName: 'Slack', label: null, count: 5 },
            { appName: 'Mail', label: 'Doc', count: 4 },
        ])
        expect(result[1]!.windowActivities).toEqual([
            { appName: 'Terminal', label: 'Doc', count: 1 },
        ])
    })

    it('caps the last bucket at now', () => {
        const result = bucketizeActivityPeriods(
            [{ start: '2026-07-14T11:50:00.000Z', end: '2026-07-14T12:00:00.000Z', isIdle: false }],
            [activity('2026-07-14T11:59:00.000Z', 30, 'Code')],
            now,
            15 * MIN
        )
        expect(result).toEqual([
            {
                start: '2026-07-14T11:45:00.000Z',
                end: '2026-07-14T12:00:00.000Z',
                isIdle: false,
                windowActivities: [{ appName: 'Code', label: 'Doc', count: 30 }],
            },
        ])
    })
})
