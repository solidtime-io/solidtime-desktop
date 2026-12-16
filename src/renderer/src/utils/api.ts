import { createApiClient } from '@solidtime/api'
import { withAuthentication } from '@solidtime/composables'
import { computed } from 'vue'
import { accessToken, endpoint, refreshAccessToken, refreshToken } from './oauth'

export const apiClient = computed(() =>
    withAuthentication(createApiClient(endpoint.value + '/api', { validate: 'none' }), {
        getAccessToken: () => accessToken.value,
        canRefresh: () => !!refreshToken.value,
        refreshAccessToken,
    })
)
