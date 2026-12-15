import type { ActivityRuleInput } from '../../../preload/interface'
import { isDomain } from './appIcons.ts'

/** Values to start a new activity rule with, e.g. from an activity in the calendar. */
export type RuleEditorPrefill = Partial<
    Pick<
        ActivityRuleInput,
        | 'name'
        | 'appPattern'
        | 'appMatch'
        | 'titlePattern'
        | 'titleMatch'
        | 'urlPattern'
        | 'urlMatch'
    >
>

/**
 * Builds a rule for an activity as the calendar shows it: websites appear under
 * their domain, everything else under the app name.
 */
export function prefillFromActivity(activity: { appName: string }): RuleEditorPrefill {
    return isDomain(activity.appName)
        ? { name: activity.appName, urlPattern: activity.appName, urlMatch: 'contains' }
        : { name: activity.appName, appPattern: activity.appName, appMatch: 'equals' }
}
