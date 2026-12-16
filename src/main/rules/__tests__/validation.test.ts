import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
vi.mock('../../db/client', () => ({ db: {} }))
vi.mock('../../activityTracker', () => ({ getCurrentActivity: () => null }))
vi.mock('../../idlePeriods', () => ({ getIdleIntervals: async () => [] }))
vi.mock('../../logger', () => ({ logger: { error: vi.fn(), info: vi.fn() } }))

const { sanitizeRuleInput, validateRuleInput } = await import('../index')
type Input = Parameters<typeof validateRuleInput>[0]

const valid: Input = {
    name: 'Writing',
    enabled: true,
    priority: 0,
    appPattern: 'LibreOffice',
    appMatch: 'equals',
    titlePattern: null,
    titleMatch: 'contains',
    urlPattern: null,
    urlMatch: 'contains',
    organizationId: 'org',
    projectId: null,
    taskId: null,
    description: null,
    billable: false,
    mergeGapMinutes: 5,
    minDurationMinutes: 10,
}

describe('validateRuleInput', () => {
    it('accepts a valid rule', () => {
        expect(validateRuleInput(valid)).toBeNull()
    })

    it('requires a name and at least one condition', () => {
        expect(validateRuleInput({ ...valid, name: '  ' })).toMatch(/name/)
        expect(validateRuleInput({ ...valid, appPattern: ' ' })).toMatch(/at least one condition/)
    })

    it('reports an unknown match type with the field name', () => {
        expect(
            validateRuleInput({
                ...valid,
                titlePattern: 'invoice',
                titleMatch: 'regex' as Input['titleMatch'],
            })
        ).toMatch(/^Window title: Unknown match type/)
    })

    it('checks threshold bounds', () => {
        expect(validateRuleInput({ ...valid, mergeGapMinutes: 0 })).toBeNull()
        expect(validateRuleInput({ ...valid, mergeGapMinutes: -1 })).toMatch(/Merge gap/)
        expect(validateRuleInput({ ...valid, minDurationMinutes: 0 })).toMatch(/Minimum duration/)
    })
})

describe('sanitizeRuleInput', () => {
    it('trims patterns and drops a task without project', () => {
        expect(
            sanitizeRuleInput({ ...valid, appPattern: ' Writer ', titlePattern: '', taskId: 't' })
        ).toMatchObject({ appPattern: 'Writer', titlePattern: null, taskId: null })
    })
})
