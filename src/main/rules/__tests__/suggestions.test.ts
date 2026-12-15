import { describe, expect, it } from 'vitest'
import {
    computeRuleSuggestions,
    type ActivityInterval,
    type ComputeSuggestionsInput,
    type SuggestionRule,
} from '../suggestions'

const BASE = Date.parse('2026-12-01T08:00:00.000Z')
const min = (minutes: number) => BASE + minutes * 60_000
const iso = (minutes: number) => new Date(min(minutes)).toISOString()

function rule(overrides: Partial<SuggestionRule> = {}): SuggestionRule {
    return {
        id: 1,
        name: 'Writing',
        priority: 0,
        appPattern: 'LibreOffice',
        appMatch: 'equals',
        titlePattern: null,
        titleMatch: 'contains',
        urlPattern: null,
        urlMatch: 'contains',
        projectId: 'project-x',
        taskId: null,
        description: null,
        billable: true,
        mergeGapMinutes: 5,
        minDurationMinutes: 10,
        ...overrides,
    }
}

function act(
    startMin: number,
    endMin: number,
    appName = 'LibreOffice',
    windowTitle = 'Report.odt',
    url: string | null = null
): ActivityInterval {
    return { start: min(startMin), end: min(endMin), appName, windowTitle, url }
}

function compute(overrides: Partial<ComputeSuggestionsInput>) {
    return computeRuleSuggestions({
        rules: [rule()],
        activities: [],
        idle: [],
        occupied: [],
        dismissals: new Map(),
        now: min(24 * 60),
        range: { start: min(0), end: min(24 * 60) },
        ...overrides,
    })
}

describe('computeRuleSuggestions', () => {
    it('bridges gaps up to the merge gap into one suggestion', () => {
        const suggestions = compute({
            activities: [act(0, 10), act(10, 13, 'Slack'), act(13, 30)],
        })
        expect(suggestions).toHaveLength(1)
        expect(suggestions[0]).toMatchObject({
            ruleId: 1,
            start: iso(0),
            end: iso(30),
            activeSeconds: 27 * 60,
            projectId: 'project-x',
            description: '',
            billable: true,
            ongoing: false,
            evidence: ['Report.odt'],
        })
    })

    it('splits on gaps longer than the merge gap', () => {
        const suggestions = compute({ activities: [act(0, 15), act(25, 40)] })
        expect(suggestions.map((s) => [s.start, s.end])).toEqual([
            [iso(0), iso(15)],
            [iso(25), iso(40)],
        ])
    })

    it('drops blocks with less active time than the minimum duration', () => {
        // 9 minutes active spread over a 13 minute block
        const suggestions = compute({ activities: [act(0, 4), act(8, 13)] })
        expect(suggestions).toEqual([])
    })

    it('bridges a short idle break into one suggestion, without counting it as active', () => {
        const suggestions = compute({
            activities: [act(0, 30), act(39, 60)],
            idle: [{ start: min(31), end: min(38) }],
        })
        expect(suggestions.map((s) => [s.start, s.end, s.activeSeconds])).toEqual([
            [iso(0), iso(60), 51 * 60],
        ])
    })

    it('does not bridge an idle break longer than 15 minutes', () => {
        // Same shape as the short break above, but the 18 min idle is too long to bridge
        const suggestions = compute({
            activities: [act(0, 30), act(50, 80)],
            idle: [{ start: min(31), end: min(49) }],
        })
        expect(suggestions.map((s) => [s.start, s.end])).toEqual([
            [iso(0), iso(30)],
            [iso(50), iso(80)],
        ])
    })

    it('leaves idle time out', () => {
        const suggestions = compute({
            activities: [act(0, 60)],
            idle: [{ start: min(20), end: min(50) }],
        })
        expect(suggestions.map((s) => [s.start, s.end])).toEqual([
            [iso(0), iso(20)],
            [iso(50), iso(60)],
        ])
    })

    it('leaves out time already covered by time entries', () => {
        const suggestions = compute({
            activities: [act(0, 60)],
            occupied: [{ start: min(0), end: min(45) }],
        })
        expect(suggestions.map((s) => [s.start, s.end])).toEqual([[iso(45), iso(60)]])
    })

    it('gives each activity to the highest-priority matching rule', () => {
        const suggestions = compute({
            rules: [
                rule({ id: 1, name: 'Any browser', appPattern: 'Chrome', priority: 1 }),
                rule({
                    id: 2,
                    name: 'Client A',
                    appPattern: null,
                    urlPattern: 'client-a.com',
                    priority: 0,
                }),
            ],
            activities: [
                act(0, 30, 'Chrome', 'Dashboard', 'https://client-a.com'),
                act(40, 60, 'Chrome', 'News', 'https://news.example'),
            ],
        })
        expect(suggestions.map((s) => [s.ruleName, s.start, s.end])).toEqual([
            ['Client A', iso(0), iso(30)],
            ['Any browser', iso(40), iso(60)],
        ])
    })

    it('keeps lower-priority suggestions out of time a higher-priority one bridged', () => {
        const suggestions = compute({
            rules: [
                rule({ id: 1, name: 'Writing', priority: 0, mergeGapMinutes: 10 }),
                rule({
                    id: 2,
                    name: 'Mail',
                    appPattern: 'Mail',
                    priority: 1,
                    minDurationMinutes: 1,
                }),
            ],
            // Mail sits inside a gap the writing rule bridges
            activities: [act(0, 20), act(20, 25, 'Mail'), act(25, 40)],
        })
        expect(suggestions.map((s) => s.ruleName)).toEqual(['Writing'])
    })

    it('hides a dismissed suggestion of the same rule', () => {
        const suggestions = compute({
            activities: [act(0, 30), act(60, 90)],
            dismissals: new Map([[1, [{ start: min(0), end: min(30) }]]]),
        })
        expect(suggestions.map((s) => s.start)).toEqual([iso(60)])
    })

    it('still suggests time added to a block after it was dismissed', () => {
        const suggestions = compute({
            activities: [act(0, 45)],
            dismissals: new Map([[1, [{ start: min(0), end: min(20) }]]]),
        })
        expect(suggestions.map((s) => [s.start, s.end])).toEqual([[iso(20), iso(45)]])
    })

    it('drops what is left of a dismissed block when it is under the minimum', () => {
        const suggestions = compute({
            activities: [act(0, 30)],
            dismissals: new Map([[1, [{ start: min(0), end: min(25) }]]]),
        })
        expect(suggestions).toEqual([])
    })

    it('marks a block with recent activity as ongoing', () => {
        const suggestions = compute({ activities: [act(0, 30)], now: min(32) })
        expect(suggestions[0].ongoing).toBe(true)
    })

    it('marks a block as ongoing when the rule allows no gap', () => {
        const suggestions = compute({
            rules: [rule({ mergeGapMinutes: 0 })],
            activities: [act(0, 30)],
            now: min(30.5),
        })
        expect(suggestions[0].ongoing).toBe(true)
        const later = compute({
            rules: [rule({ mergeGapMinutes: 0 })],
            activities: [act(0, 30)],
            now: min(40),
        })
        expect(later[0].ongoing).toBe(false)
    })

    it('only returns suggestions overlapping the range', () => {
        const suggestions = compute({
            activities: [act(0, 30), act(120, 150)],
            range: { start: min(100), end: min(200) },
        })
        expect(suggestions.map((s) => s.start)).toEqual([iso(120)])
    })

    it('leaves the description empty when the rule has none', () => {
        const suggestions = compute({
            rules: [rule({ description: null })],
            activities: [act(0, 30)],
        })
        expect(suggestions[0].description).toBe('')
    })

    it('uses the rule description when set', () => {
        const suggestions = compute({
            rules: [rule({ description: 'Quarterly report' })],
            activities: [act(0, 30)],
        })
        expect(suggestions[0].description).toBe('Quarterly report')
    })
})
