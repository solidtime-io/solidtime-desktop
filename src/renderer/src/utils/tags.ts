import { apiClient } from './api.ts'
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import type { CreateTagBody } from '@solidtime/api'
import { useMyMemberships } from './myMemberships.ts'

export function useTagCreateMutation() {
    const queryClient = useQueryClient()
    const { currentOrganizationId } = useMyMemberships()

    return useMutation({
        mutationFn: async (tag: CreateTagBody) => {
            if (currentOrganizationId.value === null) {
                throw new Error('No current organization id - create time entry')
            }
            return await apiClient.value.createTag(tag, {
                params: {
                    organization: currentOrganizationId.value,
                },
            })
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['tags'] })
        },
    })
}
