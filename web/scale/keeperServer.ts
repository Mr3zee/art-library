import type { Page, Route } from '@playwright/test'
import { rest } from './room.ts'

/** The answer of `GET /admin/federation`, as far as the card of the library shows it. */
export type Settings = Record<'domain' | 'endpoint' | 'proxy', string> & { endpointsVersion: number }

export type Mode = 'OPEN' | 'INVITE' | 'CLOSED'

/**
 * A server for one account. The test changes its role, ends its session, or holds the answers to the calls below `/admin` back.
 *
 * `turns` tells what a change of the registration mode does: the server stores it, stores it and its answer gets lost, or loses the call.
 */
export async function serve(page: Page, role = 'ADMINISTRATOR', mode: Mode = 'INVITE') {
  const server = { role, hasSession: true, requests: [] as string[], admin: Promise.resolve(), mode, turns: 'stored' as 'stored' | 'answer lost' | 'call lost', asked: [] as Mode[], settings: null as Settings | null }
  const instance = () => ({ name: 'Home', registrationMode: server.mode, hasAccounts: true })
  const account = () => ({ id: 'a1', userName: 'ann', displayName: 'Ann Lee', role: server.role })
  const library = (wing: string) => ({ wing, shelves: [{ id: 's1', name: 'Shelf', itemIds: [] }], cart: [], items: [], customStatuses: [], editions: [], revision: 1, accountId: 'a1' })
  const answer = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  const refuse = (route: Route, status: number, code: string) => answer(route, status, { code, message: 'No.' })
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/^.*\/api\/v1\//, '')
    server.requests.push(path)
    if (path === 'instance') return answer(route, 200, instance())
    if (!server.hasSession) return refuse(route, 401, 'UNAUTHORIZED')
    if (path === 'auth/logout') {
      server.hasSession = false
      return route.fulfill({ status: 204 })
    }
    if (path.startsWith('admin/')) await server.admin
    if (path === 'admin/registration' && server.role === 'ADMINISTRATOR') {
      const { registrationMode } = route.request().postDataJSON() as { registrationMode: Mode }
      server.asked.push(registrationMode)
      if (server.turns !== 'call lost') server.mode = registrationMode
      return server.turns === 'stored' ? answer(route, 200, instance()) : route.abort('connectionreset')
    }
    if (path === 'admin/federation' && server.role === 'ADMINISTRATOR' && server.settings) return answer(route, 200, server.settings)
    if (path.startsWith('admin/')) return server.role === 'ADMINISTRATOR' ? refuse(route, 503, 'UNAVAILABLE') : refuse(route, 403, 'FORBIDDEN')
    if (path === 'auth/me') return answer(route, 200, account())
    if (path === 'library') return answer(route, 200, library(url.searchParams.get('wing') ?? 'BOOKS'))
    if (path === 'library/wings') return answer(route, 200, { opened: ['BOOKS'], openable: [] })
    return refuse(route, 404, 'NOT_FOUND')
  })
  await page.goto('/?http=1')
  await page.waitForFunction(() => 'desk' in window)
  await rest(page)
  return server
}
