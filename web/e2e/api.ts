import { appendFileSync } from 'node:fs'
import { request, type APIRequestContext } from '@playwright/test'

/** The part of the answer of `GET /library` that the stories look at. */
export interface Library {
  shelves: { id: string; name: string; itemIds: string[] }[]
  cart: string[]
  items: {
    id: string
    recordId: string
    stackId?: string | null
    faceOut?: boolean
    status?: { type: string; status?: string } | null
    reads: { id: string; date?: string | null; ratingQuarters?: number | null; review?: string | null }[]
    opinion?: { ratingQuarters?: number | null; review?: string | null } | null
    hidden?: boolean
    privateNotes?: string | null; crossedOut?: { kind: string; text?: string | null }[]
  }[]
  /** The books in the crate. The server leaves an empty list out. */
  crate?: { item: { id: string; recordId: string } }[]
  /** The lists of new books that wait for their places. The server leaves an empty list out. */
  deliveries?: { ready: boolean; lines: { state: string }[] }[]
  editions: { id: string; title: string; authors: string[]; isbn13: string | null; cover?: { coverUrl: string } | null }[]
  revision: number
  accountId: string
}

export interface Reader {
  userName: string
  password: string
  displayName: string
}

/** The first account of the instance, so it is the administrator. */
export const KEEPER: Reader = { userName: 'keeper', password: 'the keeper of the keys', displayName: 'Kim Keeper' }

const url = process.env['E2E_URL'] ?? ''

/**
 * An address of the network for benchmarks. The instance trusts `X-Forwarded-For` of this computer, so each reader has an own address, and
 * the limits for one address don't stop a run.
 */
export function newAddress() {
  const part = () => Math.floor(Math.random() * 254) + 1
  return `198.18.${String(part())}.${String(part())}`
}

/** The gateway without a browser: what the server has, and what another device does. */
export class Api {
  readonly context: APIRequestContext

  constructor(context: APIRequestContext) {
    this.context = context
  }

  /** A device without a session. */
  static async create() {
    return new Api(await request.newContext({ baseURL: url, extraHTTPHeaders: { 'X-Forwarded-For': newAddress() } }))
  }

  static async signedIn(reader: Reader) {
    const api = await Api.create()
    await api.signIn(reader)
    return api
  }

  async send<T>(method: string, path: string, data?: unknown): Promise<T> {
    const response = await this.context.fetch(`/api/v1/${path}`, { method, ...(data === undefined ? {} : { data }) })
    const text = await response.text()
    if (!response.ok()) throw new Error(`${method} ${path}: ${String(response.status())} ${text}`)
    return (text ? JSON.parse(text) : null) as T
  }

  signIn({ userName, password }: Reader) {
    return this.send('POST', 'auth/login', { userName, password })
  }

  /** Registers and opens the room of the books, so the story starts without the question for the first room. */
  async register(reader: Reader, inviteCode?: string) {
    await this.send('POST', 'auth/register', { ...reader, inviteCode })
    await this.send('PUT', 'library/wings/BOOKS')
  }

  library() {
    return this.send<Library>('GET', 'library?wing=BOOKS')
  }

  /** The titles on each shelf and on the cart. */
  async places(): Promise<Record<string, string[]>> {
    const { shelves, cart, items, editions } = await this.library()
    const titleOf = (id: string) => editions.find((edition) => edition.id === items.find((item) => item.id === id)?.recordId)?.title ?? '?'
    return Object.fromEntries([...shelves.map(({ name, itemIds }) => [name, itemIds.map(titleOf)] as const), ['cart', cart.map(titleOf)]])
  }

  /** The titles in the crate, from the oldest to the newest book. */
  async crate(): Promise<string[]> {
    const { crate = [], editions } = await this.library()
    return crate.map(({ item }) => editions.find(({ id }) => id === item.recordId)?.title ?? '?')
  }

  /** For each list that waits: is its search over, and the states of its lines. */
  async deliveries() {
    return ((await this.library()).deliveries ?? []).map(({ ready, lines }) => ({ ready, states: lines.map(({ state }) => state) }))
  }

  /** Puts a book into the crate, as another device does. The server wants the books that this device saw in the crate. */
  async giveAway(title: string) {
    const { crate = [] } = await this.library()
    await this.send('POST', 'library/crate/items', { itemId: (await this.itemOf(title)).id, expectedCrateIds: crate.map(({ item }) => item.id) })
  }

  /** Lets all books in the crate fall, for good. The server deletes only the books that this device saw. */
  async emptyCrate() {
    const { crate = [] } = await this.library()
    await this.send('POST', 'library/crate/empty', { itemIds: crate.map(({ item }) => item.id) })
  }

  async itemOf(title: string) {
    const { items, editions } = await this.library()
    const item = items.find((each) => editions.find(({ id }) => id === each.recordId)?.title === title)
    if (!item) throw new Error(`The server has no book "${title}".`)
    return item
  }

  /** @param shelf the name of a shelf, or `null` for the cart */
  async addBook(title: string, shelf: string | null, author = 'Test Author') {
    const { edition } = await this.send<{ edition: { id: string } }>('POST', 'books/manual', { title, authors: [author] })
    const { shelves } = await this.library()
    const shelfId = shelves.find(({ name }) => name === shelf)?.id
    if (shelf !== null && !shelfId) throw new Error(`The server has no shelf "${shelf}".`)
    const place = shelfId ? { type: 'SHELF', shelfId } : { type: 'CART' }
    const { itemId } = await this.send<{ itemId: string }>('POST', 'library/items?wing=BOOKS', { recordId: edition.id, target: { place, index: 10_000 } })
    return itemId
  }

  addShelf(name: string) {
    return this.send('POST', 'library/shelves?wing=BOOKS', { name, index: 1000 })
  }
}

/** The administrator. On a new instance without the first story, it registers now. */
export async function keeper(): Promise<Api> {
  const api = await Api.create()
  const { hasAccounts } = await api.send<{ hasAccounts: boolean }>('GET', 'instance')
  if (!hasAccounts) {
    try {
      await api.register(KEEPER)
      return api
    } catch {
      // Another story registered the account at the same time.
    }
  }
  await api.signIn(KEEPER)
  return api
}

/** An invite code of the administrator, for one new reader. */
export async function invite(): Promise<string> {
  const { code } = await (await keeper()).send<{ code: string }>('POST', 'auth/invites')
  noteSecret(code)
  return code
}

/** `tools/e2e.sh` looks for this text in the logs of the instance. */
export function noteSecret(text: string) {
  const file = process.env['E2E_SECRETS']
  if (file) appendFileSync(file, `${text}\n`)
}

let count = 0
export const newReader = (): Reader => {
  const id = `${process.pid.toString(36)}-${Date.now().toString(36)}-${String(++count)}`
  const password = `secret words of ${id}`
  noteSecret(password)
  return { userName: `reader-${id}`, password, displayName: `Robin ${String(count)}` }
}
