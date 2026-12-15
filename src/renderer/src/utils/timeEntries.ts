import { apiClient } from './api.ts'

/** A page of the current member's time entries that started before `endDate` */
export function getTimeEntriesPage(
    currentOrganizationId: string | null,
    membershipId: string | null,
    endDate?: string
) {
    if (currentOrganizationId === null) {
        throw new Error('No current organization id - all time entries')
    }
    if (membershipId === null) {
        throw new Error('No current member id - all time entries')
    }

    const queries: {
        only_full_dates: 'true' | 'false'
        member_id: string
        end?: string
    } = {
        only_full_dates: 'true',
        member_id: membershipId,
    }

    if (endDate) {
        queries.end = endDate
    }

    return apiClient.value.getTimeEntries({
        params: {
            organization: currentOrganizationId,
        },
        queries,
    })
}
