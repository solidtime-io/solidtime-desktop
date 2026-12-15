import { fetchAllPages } from '@solidtime/composables'
import { apiClient } from './api.ts'

/** All tasks of an organization other than the current one, e.g. a running entry's */
export async function getAllTasks(organizationId: string) {
    const data = await fetchAllPages((page) =>
        apiClient.value.getTasks({
            params: { organization: organizationId },
            queries: { done: 'all', page },
        })
    )
    return { data }
}
