import { apiClient } from './api.ts'
import { useQuery } from '@tanstack/vue-query'
import { computed, ref, watch } from 'vue'
import type { MyMembership, MyMemberships } from '@solidtime/api'
import { useStorage } from '@vueuse/core'

export function getMyMemberships() {
    return apiClient.value.getMyMemberships({})
}

export const currentMembershipId = useStorage<string | null>('currentMembershipId', null)

// Kept outside the component so the SolidtimeComposables plugin can read the
// current organization, filled by useMyMemberships
const memberships = ref<MyMemberships>([])

export const currentMembership = computed(() =>
    memberships.value.find(
        (membership: MyMembership) => membership.id === currentMembershipId.value
    )
)

export const currentOrganizationId = computed(
    () => currentMembership.value?.organization?.id ?? null
)

export function selectOrganization(organizationId: string) {
    const membershipId = memberships.value.find(
        (membership) => membership.organization.id === organizationId
    )?.id
    if (membershipId) {
        currentMembershipId.value = membershipId
    }
}

export function useMyMemberships() {
    const query = useQuery({
        queryKey: ['myMemberships'],
        queryFn: getMyMemberships,
        gcTime: Infinity,
    })

    watch(
        () => query.data.value?.data,
        (data) => {
            if (!data) {
                return
            }
            memberships.value = data
            if (
                currentMembershipId.value === null ||
                !data.some((membership) => membership.id === currentMembershipId.value)
            ) {
                currentMembershipId.value = data[0]?.id ?? null
            }
        },
        { immediate: true }
    )

    return { query, memberships, currentOrganizationId, currentMembership }
}
