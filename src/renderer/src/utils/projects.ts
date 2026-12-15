import { fetchAllPages } from '@solidtime/composables'
import { apiClient } from './api.ts'
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import type { CreateProjectBody } from '@solidtime/api'
import { useMyMemberships } from './myMemberships.ts'

/** All projects of an organization other than the current one, e.g. a running entry's */
export async function getAllProjects(organizationId: string) {
    const data = await fetchAllPages((page) =>
        apiClient.value.getProjects({
            params: { organization: organizationId },
            queries: { archived: 'all', page },
        })
    )
    return { data }
}

export function useProjectCreateMutation() {
    const queryClient = useQueryClient()
    const { currentOrganizationId } = useMyMemberships()

    return useMutation({
        mutationFn: (project: CreateProjectBody) => {
            if (currentOrganizationId.value) {
                return apiClient.value.createProject(project, {
                    params: {
                        organization: currentOrganizationId.value,
                    },
                })
            }
            throw new Error('No current organization id - create project')
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['projects'] })
        },
    })
}
