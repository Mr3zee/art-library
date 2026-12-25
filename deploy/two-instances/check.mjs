// The steps of deploy/two-instances-test.sh. It runs outside the containers, so each request goes through a reverse proxy, except for the first accounts.
// Usage: node check.mjs accounts|instances|friends CA_FILE, and then four ports for a.test and four for b.test: gateway, 80, 443, 8443
import assert from "node:assert/strict"
import { randomInt } from "node:crypto"
import { readFileSync } from "node:fs"
import { connect } from "node:http2"
import http from "node:http"
import https from "node:https"
import { setTimeout as sleep } from "node:timers/promises"
import { crc32, deflateSync } from "node:zlib"

const [step, caFile, ...ports] = process.argv.slice(2)
const ca = readFileSync(caFile)
const PASSWORD = "two-instances-password"
const WINGS = ["BOOKS", "VIDEO", "GAMES"]
// One page of a visit has at most 500 books.
const BOOKS = 520
const SWITCHES = { showRatings: true, showDates: true, showReviews: true, showWishlist: true, showProgress: true }

class Instance {
  constructor(name, user, displayName, [gateway, web, open, app]) {
    Object.assign(this, { host: `${name}.test`, user, displayName, gateway: +gateway, web: +web, open: +open, app: +app, cookies: new Map() })
  }

  get address() {
    return `${this.user}@${this.host}`
  }

  /** Sends a request to one port of the proxy. The name and the certificate are the real ones, only the port of the test is another one. */
  send(port, method, path, { body, type = "application/json", headers = {} } = {}) {
    const isPlain = port === this.gateway || port === this.web
    const host = port === this.app ? `${this.host}:8443` : this.host
    const options = { host: "127.0.0.1", port, method, path, servername: this.host, ca, timeout: 60_000, headers: { host, ...headers } }
    if (body !== undefined) Object.assign(options.headers, { "content-type": type, "content-length": body.length })
    return new Promise((resolve, reject) => {
      const request = (isPlain ? http : https).request(options, (response) => {
        const parts = []
        response.on("data", (part) => parts.push(part)).on("error", reject)
        response.on("end", () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(parts) }))
      })
      request.on("timeout", () => request.destroy(new Error(`No answer to ${method} ${path}`))).on("error", reject)
      request.end(body)
    })
  }

  /** Calls the API of the web app as the user, and returns the JSON. */
  async api(method, path, json, { port = this.app, raw = false } = {}) {
    const headers = { cookie: [...this.cookies].map((pair) => pair.join("=")).join("; ") }
    const isImage = Buffer.isBuffer(json)
    const body = json === undefined || isImage ? json : Buffer.from(JSON.stringify(json))
    const answer = await this.send(port, method, path.startsWith("/api/") ? path : `/api/v1${path}`, { body, headers, type: isImage ? "image/png" : undefined })
    for (const cookie of answer.headers["set-cookie"] ?? []) {
      const [name, value] = cookie.split(";")[0].split("=")
      this.cookies.set(name, value)
    }
    assert.ok(answer.status >= 200 && answer.status < 300, `${this.host}: ${method} ${path} has the status ${answer.status}: ${answer.body}`)
    if (raw) return answer
    return answer.body.length === 0 ? null : JSON.parse(answer.body)
  }
}

const a = new Instance("a", "ann", "Ann", ports.slice(0, 4))
const b = new Instance("b", "kim", "Kim", ports.slice(4, 8))
const both = [a, b]

/** The release before the rooms for films and games has another name for it. */
const recordOf = (item) => item.record ?? item.edition

function say(text) {
  console.log(text)
}

async function waitFor(what, read) {
  const end = Date.now() + 60_000
  for (;;) {
    const value = await read()
    if (value) return value
    assert.ok(Date.now() < end, `No ${what} after 60 seconds`)
    await sleep(300)
  }
}

/** A picture that doesn't compress, so the answer has more than one message. */
function picture(width, height) {
  const chunk = (type, data) => {
    const text = Buffer.concat([Buffer.from(type), data])
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(text))
    return Buffer.concat([size, text, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  const rows = Buffer.alloc(height * (1 + width * 3))
  for (let index = 0; index < rows.length; index++) rows[index] = index % (1 + width * 3) === 0 ? 0 : randomInt(256)
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))])
}

async function addBook(instance, title, target, coverKey) {
  const { edition } = await instance.api("POST", "/books/manual", { title, authors: ["Nobody"], coverKey })
  return instance.api("POST", "/library/items?wing=BOOKS", { recordId: edition.id, target: { place: target, index: 100_000 } })
}

/** Adds a manual film, series, or game to the first shelf of its room. Returns the ID of the item. */
async function addRecord(instance, wing, title, coverKey, details, copy) {
  const { record } = await instance.api("POST", "/records/manual", { title, year: 1984, coverKey, details })
  const shelfId = (await instance.api("GET", `/library?wing=${wing}`)).shelves[0].id
  const added = { recordId: record.id, target: { place: { type: "SHELF", shelfId }, index: 100_000 }, edition: copy }
  return (await instance.api("POST", `/library/items?wing=${wing}`, added)).itemId
}

/** Loads all pages of one room of a friend. A release without rooms ignores the wing and has only the books. */
async function visit(instance, friendId, wing = "BOOKS") {
  const items = []
  const unknown = []
  let room
  let pages = 0
  let page
  do {
    page = await instance.api("GET", `/friends/${friendId}/library?wing=${wing}${page ? `&page=${encodeURIComponent(page.nextPage)}` : ""}`)
    room ??= page.room
    items.push(...page.items)
    unknown.push(...(page.unknownItems ?? []))
    pages++
  } while (page.nextPage)
  return { items, pages, room, unknown }
}

/** The first call after a start or a new key can fail, because an instance loads the document of the other one after it. */
const visitSoon = (instance, friendId) => waitFor(`visit from ${instance.host}`, () => visit(instance, friendId).catch((error) => {
  if (!error.message.includes("FRIEND_OFFLINE")) throw error
}))

async function selfTest(instance, expected) {
  const { results } = await instance.api("POST", "/admin/federation/self-test")
  say(`  ${instance.host}: ${results.map((it) => `${it.check} ${it.outcome}${it.reason ? ` (${it.reason})` : ""}`).join(", ")}`)
  const found = Object.fromEntries(results.map((it) => [it.check, it.reason ?? it.outcome]))
  for (const [check, result] of Object.entries(expected)) assert.equal(found[check], result, `${instance.host}: ${check}`)
}

const CALL = "/artlibrary.federation.v1.InstanceService/GetCapabilities"

/** Opens a connection to the port for other instances. */
function openConnection(instance) {
  const session = connect(`https://${instance.host}`, {
    ca, createConnection: undefined, host: "127.0.0.1", port: instance.open, servername: instance.host, maxSendHeaderBlockLength: 1 << 20,
  })
  session.on("error", () => {})
  return session
}

/** Sends one call and returns its result: the HTTP status, the gRPC status, and `error` when the proxy ended the stream or the connection. */
function call(session, instance, { path = CALL, headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const result = {}
    const stream = session.request(
      { ":method": "POST", ":path": path, ":authority": instance.host, "content-type": "application/grpc", te: "trailers", ...headers },
      { endStream: false },
    )
    const read = (values) => {
      if (values[":status"]) result.status = values[":status"]
      if (values["grpc-status"] !== undefined) result.grpc = +values["grpc-status"]
    }
    stream.on("response", read).on("trailers", read).on("error", (error) => (result.error = error.code)).on("close", () => resolve(result))
    stream.setTimeout(30_000, () => stream.close())
    stream.resume()
    if (body !== undefined) stream.end(body)
  })
}

/** An empty message of gRPC. */
const EMPTY = Buffer.alloc(5)
const DEADLINE_EXCEEDED = 4
/** The status of a call with too large headers, and of `RATE_LIMITED`. */
const RESOURCE_EXHAUSTED = 8

async function checkProxy(instance, isWebAppPublic) {
  const status = async (port, method, path) => (await instance.send(port, method, path)).status
  assert.equal(await status(instance.open, "GET", "/.well-known/art-library"), 200)
  assert.equal(await status(instance.open, "GET", "/api/v1/instance"), isWebAppPublic ? 200 : 404)
  assert.equal(await status(instance.app, "GET", "/api/v1/instance"), 200)
  for (const port of [instance.open, instance.app]) assert.equal(await status(port, "GET", "/api/v1/ready"), 404)
  const redirect = await instance.send(instance.web, "GET", "/")
  assert.ok([301, 302, 308].includes(redirect.status), `Port 80 has the status ${redirect.status}`)
  assert.match(redirect.headers.location, new RegExp(`^https://${instance.host}(:443)?/$`))

  // The document only for the name of the instance. Traefik and nginx have an error, and Caddy has an empty answer.
  const other = await instance.send(instance.open, "GET", "/.well-known/art-library", { headers: { host: "other.test" } })
  assert.equal(other.body.includes(instance.host), false, `${instance.host}: another host name gets the document`)

  const session = openConnection(instance)
  for (const path of ["/artlibrary.friends.v1.InstanceSettingsService/GetInstanceSettings", "/grpc.health.v1.Health/Check"]) {
    const result = await call(session, instance, { path, body: EMPTY })
    assert.ok(result.status >= 400 && result.grpc === undefined, `${instance.host}: ${path} is open: ${JSON.stringify(result)}`)
  }

  // Another caller waits while the large headers come. The proxy can use one connection to `federation` for both.
  const waiting = call(session, instance)
  const attacker = openConnection(instance)
  const large = []
  for (const size of [12_000, 50_000]) {
    const headers = {}
    for (let index = 0; index * 1000 < size; index++) headers[`x-large-${index}`] = "a".repeat(980)
    large.push(await call(attacker.destroyed || attacker.closed ? openConnection(instance) : attacker, instance, { headers, body: EMPTY }))
  }
  say(`  ${instance.host}: 12 KB of headers ${JSON.stringify(large[0])}, 50 KB ${JSON.stringify(large[1])}`)
  assert.equal(large[0].grpc, RESOURCE_EXHAUSTED)
  // 502 comes from `federation`, or from a proxy that only follows its limit. The own limit of the proxy ends the connection or gives 431.
  assert.ok([undefined, 400, 431].includes(large[1].status), `${instance.host}: the proxy has no limit for headers`)
  const waited = await waiting
  assert.equal(waited.grpc, DEADLINE_EXCEEDED, `${instance.host}: the large headers ended the call of another caller: ${JSON.stringify(waited)}`)
  attacker.destroy()

  // The service counts the bad calls of one source. A client that could select its address would never reach the limit.
  let last
  for (let index = 0; index < 80 && last !== RESOURCE_EXHAUSTED; index++) {
    const address = [10, randomInt(256), randomInt(256), randomInt(256)].join(".")
    last = (await call(session, instance, { headers: { "x-forwarded-for": address, forwarded: `for=${address}`, "x-real-ip": address }, body: EMPTY })).grpc
  }
  assert.equal(last, RESOURCE_EXHAUSTED, `${instance.host}: a client can select its source address`)
  session.destroy()
}

async function accounts() {
  for (const instance of both) {
    const account = { userName: instance.user, password: PASSWORD, displayName: instance.displayName }
    const { role } = await instance.api("POST", "/auth/register", account, { port: instance.gateway })
    assert.equal(role, "ADMINISTRATOR")
  }
}

async function instances() {
  say("Each administrator runs the self-test, switches the contact on, and runs the self-test again.")
  for (const instance of both) {
    await waitFor(`answer of the proxy of ${instance.host}`, async () => (await instance.send(instance.app, "GET", "/api/v1/instance").catch(() => null))?.status === 200)
    await instance.api("POST", "/auth/login", { userName: instance.user, password: PASSWORD })
    const { domain, mode, key } = await instance.api("GET", "/admin/federation")
    assert.deepEqual([domain, mode], [instance.host, "OFF"])
    // A new account has no room. The app opens the books.
    for (const wing of WINGS) await instance.api("PUT", `/library/wings/${wing}`)
    assert.equal((await instance.send(instance.open, "GET", "/.well-known/art-library")).status, 404)
    await selfTest(instance, { DOCUMENT: "MODE_OFF", CERTIFICATE: "OK", HTTP2: "OK" })
    await instance.api("PUT", "/admin/federation/key/backup", { keyId: key.id })
    await instance.api("PUT", "/admin/federation/mode", { mode: "OPEN" })
    await selfTest(instance, {
      DNS: "OK", DOCUMENT: "OK", CERTIFICATE: "OK", HTTP2: "OK", SIGNED_CALL: "OK", INTERNAL_PORT_CLOSED: "OK", SOURCE_ADDRESS: "OK", CLOCK: "OK",
      // In this test, port 8443 is on the public address of both instances, and only b.test has it on purpose.
      CAA_RECORD: "OK", WEB_APP_PRIVATE: instance === a ? "WEB_APP_PUBLIC" : "OK",
    })
  }

  say(`${b.displayName} has ${BOOKS} books, one with a cover.`)
  const shelfId = (await b.api("GET", "/library?wing=BOOKS")).shelves[0].id
  const cover = await b.api("POST", "/covers", picture(400, 600))
  await addBook(b, "With a cover", { type: "SHELF", shelfId }, cover.key)
  for (let index = 1; index < BOOKS; index++) await addBook(b, `Book ${index}`, { type: "SHELF", shelfId })

  // Friends see no room before the user confirmed the card "What friends see".
  await b.api("PUT", "/library/sharing", SWITCHES)

  say("A request by address, and a letter that the other user accepts.")
  await a.api("POST", "/friends/requests", { address: b.address })
  const letter = await waitFor("letter", async () => (await b.api("GET", "/friends")).letters[0])
  assert.equal(letter.address, a.address)
  await b.api("POST", `/friends/letters/${letter.id}/accept`, {})
  const friendOf = (instance) =>
    waitFor(`open friendship on ${instance.host}`, async () => (await instance.api("GET", "/friends")).friends.find((it) => it.condition === "OPEN"))
  const [kim, ann] = [await friendOf(a), await friendOf(b)]
  assert.deepEqual([kim.address, ann.address], [b.address, a.address])

  say("A visit in pages, a cover, and a copy on the own wishlist.")
  const { items, pages } = await visit(a, kim.id)
  assert.equal(items.length, BOOKS)
  assert.ok(pages > 1, `${pages} page`)
  const book = items.find((it) => recordOf(it).title === "With a cover")
  const small = await a.api("GET", recordOf(book).cover.smallUrl, undefined, { raw: true })
  assert.match(small.headers["content-type"], /^image\//)
  assert.ok(small.body.length > 1000)
  const large = await a.api("GET", recordOf(book).cover.largeUrl, undefined, { raw: true })
  assert.ok(large.body.length > small.body.length)
  const copy = await a.api("POST", `/friends/${kim.id}/items/${book.id}/cover/copy`)
  await addBook(a, recordOf(book).title, { type: "CART" }, copy.key)
  const own = await a.api("GET", "/library?wing=BOOKS")
  assert.deepEqual([own.cart.length, own.editions[0].title, own.editions[0].cover.key], [1, "With a cover", copy.key])

  say("The rooms of films and games.")
  await checkRooms(kim.id, ann.id, cover.key)

  // An unknown key makes an instance load the document of the domain, at most once in 5 minutes. For a.test, b.test did it a moment ago: the
  // request of Ann came first. So b.test gets the new key, and a.test follows at once.
  say(`A new key of ${b.host}, and ${a.host} follows.`)
  const old = (await b.api("GET", "/admin/federation")).key.id
  await b.api("POST", "/admin/federation/key/rotation", { keyId: old })
  await waitFor("new key", async () => {
    const { key } = await b.api("GET", "/admin/federation")
    return key.id !== old && !key.rotationWaits
  })
  const room = await visitSoon(b, ann.id)
  assert.equal(room.items.length, 1)
  assert.equal((await visit(a, kim.id)).items.length, BOOKS)
  for (const [instance, other] of [[a, b], [b, a]]) {
    const [friend] = (await instance.api("GET", "/friends")).friends
    assert.deepEqual([friend.condition, friend.newLock ?? null], ["OPEN", null])
    // A visit never changes this state (P-049). The next message does, some seconds after the failed one.
    const known = await waitFor(`contact of ${instance.host} with ${other.host}`, async () => {
      const [only, ...more] = (await instance.api("GET", "/admin/federation")).knownInstances
      assert.deepEqual([only.domain, more], [other.host, []])
      return only.reachability === "REACHABLE" && only
    })
    assert.equal(known.newLock ?? false, false)
  }

  say("Closed paths, large headers, and wrong source addresses.")
  for (const instance of both) await checkProxy(instance, instance === b)
  // The attack changed nothing for the friends.
  assert.equal((await visit(a, kim.id)).items.length, BOOKS)
}

const FILM = { type: "FILM", directors: ["Somebody"], runtimeMinutes: 116 }
const SERIES = { type: "SERIES", creators: ["Somebody"], seasons: [{ number: 1, episodes: 8 }] }
const GAME = { type: "GAME", developers: ["Studio"], editions: [{ platform: "PC", case: "BIG_BOX" }] }
const COPY = { edition: GAME.editions[0] }

/** `--b-from`: b.test runs another release. */
const isMixed = process.env.OTHER_BUILD !== undefined && process.env.OTHER_BUILD !== ""

async function checkRooms(kim, ann, coverKey) {
  await addRecord(b, "VIDEO", "Film", coverKey, FILM)
  const series = await addRecord(b, "VIDEO", "Series", undefined, SERIES)
  const game = await addRecord(b, "GAMES", "Game", undefined, GAME, COPY)
  await b.api("PUT", `/library/items/${series}/seasons/1/episodes`, { episodes: 3, shown: 0 })
  await b.api("PUT", `/library/items/${game}/total-minutes`, { minutes: 90 })
  await addRecord(a, "VIDEO", "Film of Ann", undefined, FILM)
  await a.api("PUT", "/library/sharing", SWITCHES)

  const [videos, games] = [await visit(a, kim, "VIDEO"), await visit(a, kim, "GAMES")]
  if (isMixed) {
    // The other release has these rooms, but no records of films for another instance. It treats such an item as absent, so it sends nothing of it.
    say(`  Another release on ${b.host}: ${JSON.stringify([videos, games].map((it) => [it.room.wings, it.items.length, it.unknown]))}`)
    assert.deepEqual([videos, games].map((it) => [it.items, it.unknown]), [[[], []], [[], []]])
    assert.deepEqual((await visit(b, ann)).items.map((it) => recordOf(it).title), ["With a cover"])
    return
  }
  assert.deepEqual([videos.room.wings, games.room.wings], [WINGS, WINGS])
  assert.deepEqual([...videos.items, ...games.items].map((it) => it.record.title), ["Film", "Series", "Game"])
  assert.deepEqual(videos.items[1].seasons.map((it) => [it.season, it.episodes]), [[1, 3]])
  assert.equal(games.items[0].ownTotalMinutes, 90)
  const image = await a.api("GET", videos.items[0].record.cover.smallUrl, undefined, { raw: true })
  assert.match(image.headers["content-type"], /^image\//)
  assert.deepEqual((await visit(b, ann, "VIDEO")).items.map((it) => it.record.title), ["Film of Ann"])

  // A closed room looks like one that the friend's instance doesn't know.
  await b.api("PUT", "/library/sharing/wings/VIDEO", { shared: false })
  const closed = await visit(a, kim, "VIDEO")
  assert.deepEqual([closed.items, closed.room.shelves, closed.room.wings], [[], [], ["BOOKS", "GAMES"]])
  assert.deepEqual(closed.room, (await visit(a, kim, "MUSIC")).room)
  await b.api("PUT", "/library/sharing/wings/VIDEO", { shared: true })
}

/** After a restart or a restore, the friends visit each other again. */
async function friends() {
  for (const instance of both) {
    await waitFor(`answer of the proxy of ${instance.host}`, async () => (await instance.send(instance.app, "GET", "/api/v1/instance").catch(() => null))?.status === 200)
    await instance.api("POST", "/auth/login", { userName: instance.user, password: PASSWORD })
  }
  for (const [instance, count] of [[a, BOOKS], [b, 1]]) {
    const [friend] = (await instance.api("GET", "/friends")).friends
    assert.deepEqual([friend.condition, friend.newLock ?? null], ["OPEN", null])
    assert.equal((await visitSoon(instance, friend.id)).items.length, count)
    if (!isMixed) assert.equal((await visit(instance, friend.id, "VIDEO")).items.length, instance === a ? 2 : 1)
  }
}

await { accounts, instances, friends }[step]()
