/**
 * Centralized API route handler for E2E tests.
 * Intercepts all API requests from the Electron renderer and returns mock data.
 *
 * Uses a single catch-all route to avoid glob pattern issues with query parameters.
 */

import type { Page, Route } from '@playwright/test'
import {
    createDefaultMockData,
    createTimeEntry,
    createProject,
    createClient,
    createTag,
} from './data'

const API_TIME_FORMAT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/

export interface MockState {
    user: ReturnType<typeof createDefaultMockData>['user']
    organization: ReturnType<typeof createDefaultMockData>['organization']
    membership: ReturnType<typeof createDefaultMockData>['membership']
    projects: ReturnType<typeof createDefaultMockData>['projects']
    tags: ReturnType<typeof createDefaultMockData>['tags']
    tasks: ReturnType<typeof createDefaultMockData>['tasks']
    clients: ReturnType<typeof createDefaultMockData>['clients']
    timeEntries: ReturnType<typeof createDefaultMockData>['timeEntries']
    activeTimeEntry: ReturnType<typeof createTimeEntry> | null
    /** Page size of the project, task, tag and client lists, like the server's PAGINATION_PER_PAGE_DEFAULT */
    perPage: number
    /** Access tokens the API answers with 401, e.g. to test the token refresh */
    expiredAccessTokens: string[]
}

function jsonResponse(route: Route, data: unknown, status = 200) {
    return route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(data),
    })
}

/**
 * Responds with one page of a list, like the paginated list endpoints of the API.
 */
function paginatedResponse(route: Route, url: string, items: unknown[], perPage: number) {
    const page = Number(new URL(url).searchParams.get('page') ?? '1')
    const lastPage = Math.max(1, Math.ceil(items.length / perPage))
    return jsonResponse(route, {
        data: items.slice((page - 1) * perPage, page * perPage),
        meta: { current_page: page, last_page: lastPage, per_page: perPage, total: items.length },
    })
}

/**
 * Extract the pathname from a URL (without query params).
 */
function getPathname(url: string): string {
    try {
        return new URL(url).pathname
    } catch {
        return url
    }
}

/**
 * Register API route handlers on a Playwright page.
 * Returns a mutable state object that tests can modify to change mock responses.
 * Pass an existing state to share it across windows (main + mini).
 */
export async function setupApiMocks(page: Page, sharedState?: MockState): Promise<MockState> {
    const state: MockState = sharedState ?? {
        ...createDefaultMockData(),
        activeTimeEntry: null,
        perPage: 500,
        expiredAccessTokens: [],
    }

    // Single catch-all handler for all API and OAuth requests.
    // This avoids glob pattern issues with query parameters.
    await page.route('**/*', (route) => {
        const url = route.request().url()
        const method = route.request().method()
        const pathname = getPathname(url)

        // Only intercept API and OAuth requests
        if (!pathname.includes('/api/v1/') && !pathname.includes('/oauth/')) {
            return route.fallback()
        }

        const authorization = route.request().headers()['authorization'] ?? ''
        if (
            pathname.includes('/api/v1/') &&
            state.expiredAccessTokens.some((token) => authorization === `Bearer ${token}`)
        ) {
            return jsonResponse(route, { message: 'Unauthenticated.' }, 401)
        }

        // POST /oauth/token (token refresh)
        if (pathname.endsWith('/oauth/token') && method === 'POST') {
            return jsonResponse(route, {
                access_token: 'mock-refreshed-access-token',
                refresh_token: 'mock-refreshed-refresh-token',
                token_type: 'Bearer',
                expires_in: 3600,
            })
        }

        // GET /api/v1/users/me/time-entries/active
        if (pathname.endsWith('/users/me/time-entries/active') && method === 'GET') {
            if (state.activeTimeEntry) {
                return jsonResponse(route, { data: state.activeTimeEntry })
            }
            return jsonResponse(route, {
                data: {
                    id: '',
                    description: null,
                    user_id: '',
                    start: '',
                    end: null,
                    duration: null,
                    task_id: null,
                    project_id: null,
                    tags: [],
                    billable: false,
                    type: 'work',
                    organization_id: '',
                },
            })
        }

        // GET /api/v1/users/me/memberships
        if (pathname.endsWith('/users/me/memberships') && method === 'GET') {
            return jsonResponse(route, { data: [state.membership] })
        }

        // GET /api/v1/users/me
        if (pathname.endsWith('/users/me') && method === 'GET') {
            return jsonResponse(route, { data: state.user })
        }

        // GET /api/v1/organizations/:org
        if (pathname.match(/\/organizations\/[^/]+$/) && method === 'GET') {
            return jsonResponse(route, { data: state.organization })
        }

        // /api/v1/organizations/:org/time-entries/:id (specific entry)
        const timeEntryMatch = pathname.match(/\/organizations\/[^/]+\/time-entries\/([^/]+)$/)
        if (timeEntryMatch && timeEntryMatch[1] !== 'active') {
            const id = timeEntryMatch[1]
            const isActive = state.activeTimeEntry?.id === id
            if (method === 'PUT') {
                const body = route.request().postDataJSON()
                const existing = isActive
                    ? state.activeTimeEntry
                    : state.timeEntries.find((entry) => entry.id === id)
                const updatedEntry = { ...existing, ...body, id }
                if (body.end) {
                    // A stopped or finished entry
                    if (isActive) {
                        state.activeTimeEntry = null
                    }
                    const rest = state.timeEntries.filter((entry) => entry.id !== id)
                    state.timeEntries = isActive
                        ? [updatedEntry, ...rest]
                        : state.timeEntries.map((entry) => (entry.id === id ? updatedEntry : entry))
                } else {
                    // In-place edit of the running entry (e.g. changing its start time)
                    state.activeTimeEntry = updatedEntry
                }
                return jsonResponse(route, { data: updatedEntry })
            }
            if (method === 'DELETE') {
                if (isActive) {
                    state.activeTimeEntry = null
                }
                state.timeEntries = state.timeEntries.filter((entry) => entry.id !== id)
                return route.fulfill({ status: 204 })
            }
            return route.fallback()
        }

        // /api/v1/organizations/:org/time-entries (collection)
        if (pathname.match(/\/organizations\/[^/]+\/time-entries$/)) {
            if (method === 'GET') {
                // The real API returns entries newest-first and pages via the `end`
                // param; without honoring both, the infinite query re-fetches
                // overlapping windows and entries duplicate
                const end = new URL(url).searchParams.get('end')
                const data = state.timeEntries
                    .filter((entry) => !end || entry.start < end)
                    .sort((a, b) => (a.start < b.start ? 1 : -1))
                return jsonResponse(route, { data })
            }
            if (method === 'POST') {
                // The real server generates its own id — ignore any id sent by the client
                const { id: _ignored, ...body } = route.request().postDataJSON()
                void _ignored
                // Like the real API: UTC without milliseconds, e.g. 2026-01-01T09:00:00Z
                const invalid = (['start', 'end'] as const).find(
                    (field) => body[field] && !API_TIME_FORMAT.test(body[field])
                )
                if (invalid) {
                    const message = `The ${invalid} field must match the format Y-m-d\\TH:i:s\\Z.`
                    return jsonResponse(route, { message, errors: { [invalid]: [message] } }, 422)
                }
                if (body.end) {
                    // A finished entry, e.g. an accepted suggestion
                    const entry = createTimeEntry(state.organization.id, state.user.id, {
                        ...body,
                        duration: (Date.parse(body.end) - Date.parse(body.start)) / 1000,
                    })
                    state.timeEntries = [entry, ...state.timeEntries]
                    return jsonResponse(route, { data: entry }, 201)
                }
                const newEntry = createTimeEntry(state.organization.id, state.user.id, {
                    ...body,
                    end: null,
                    duration: null,
                })
                state.activeTimeEntry = newEntry
                return jsonResponse(route, { data: newEntry }, 201)
            }
            if (method === 'PATCH') {
                const { ids, changes } = route.request().postDataJSON() as {
                    ids: string[]
                    changes: Record<string, unknown>
                }
                state.timeEntries = state.timeEntries.map((entry) =>
                    ids.includes(entry.id) ? { ...entry, ...changes } : entry
                )
                return jsonResponse(route, { success: ids, error: [] })
            }
            if (method === 'DELETE') {
                const params = new URL(url).searchParams
                const ids = [...params.getAll('ids[]'), ...params.getAll('ids')]
                state.timeEntries = state.timeEntries.filter((entry) => !ids.includes(entry.id))
                return jsonResponse(route, { success: ids, error: [] })
            }
            return route.fallback()
        }

        // /api/v1/organizations/:org/projects
        if (pathname.match(/\/organizations\/[^/]+\/projects$/)) {
            if (method === 'GET') {
                return paginatedResponse(route, url, state.projects, state.perPage)
            }
            if (method === 'POST') {
                const body = route.request().postDataJSON()
                const newProject = createProject(state.organization.id, { ...body })
                state.projects.push(newProject)
                return jsonResponse(route, { data: newProject }, 201)
            }
            return route.fallback()
        }

        // /api/v1/organizations/:org/tags
        if (pathname.match(/\/organizations\/[^/]+\/tags$/)) {
            if (method === 'GET') {
                return paginatedResponse(route, url, state.tags, state.perPage)
            }
            if (method === 'POST') {
                const body = route.request().postDataJSON()
                const newTag = createTag({ ...body })
                state.tags.push(newTag)
                return jsonResponse(route, { data: newTag }, 201)
            }
            return route.fallback()
        }

        // GET /api/v1/organizations/:org/tasks
        if (pathname.match(/\/organizations\/[^/]+\/tasks$/) && method === 'GET') {
            return paginatedResponse(route, url, state.tasks, state.perPage)
        }

        // /api/v1/organizations/:org/clients
        if (pathname.match(/\/organizations\/[^/]+\/clients$/)) {
            if (method === 'GET') {
                return paginatedResponse(route, url, state.clients, state.perPage)
            }
            if (method === 'POST') {
                const body = route.request().postDataJSON()
                const newClient = createClient({ ...body })
                state.clients.push(newClient)
                return jsonResponse(route, { data: newClient }, 201)
            }
            return route.fallback()
        }

        // Unhandled API request — let it through (will likely fail with net error)
        console.warn(`Unhandled API request: ${method} ${url}`)
        return route.fallback()
    })

    return state
}
