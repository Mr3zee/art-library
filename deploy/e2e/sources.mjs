// A stand-in for openlibrary.org and covers.openlibrary.org, for tools/e2e.sh. It has the few answers that the catalog asks for.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { crc32, deflateSync } from 'node:zlib'

const directory = process.env.TLS_DIRECTORY

/** The number of a book is in its keys: `OL<number>M` for the edition, and `OL<number>W` for the work. */
const BOOKS = [
  { number: 7353617, isbn: '9780140328721', title: 'Fantastic Mr. Fox', author: 'Roald Dahl', year: 1988, pages: 96, cover: 15152634 },
  { number: 45846, isbn: '9780142410370', title: 'Matilda', author: 'Roald Dahl', year: 2007, pages: 240, cover: 45846 },
  { number: 61982, isbn: '9780140449112', title: 'The Odyssey', author: 'Homer', year: 1997, pages: 541 },
  { number: 85892, isbn: '9780141439846', title: 'Dracula', author: 'Bram Stoker', year: 2003, pages: 454, cover: 85892 },
]
/** The source is down for this ISBN. */
const DOWN = '9780306406157'

const LISTED = /^9798(\d{8})\d$/
/** Each ISBN that starts with 9798 is a book, so a test can add a long list. */
function byIsbn(isbn) {
  const listed = LISTED.exec(isbn)
  if (!listed) return BOOKS.find((book) => book.isbn === isbn)
  const index = Number(listed[1])
  return { number: 50_000_000 + index, isbn, title: `Listed book ${index}`, author: `Author ${index % 40}`, year: 1950 + (index % 70), pages: 100 + ((index * 37) % 700) }
}
const known = new Map(BOOKS.map((book) => [book.number, book]))
function find(isbn) {
  const book = byIsbn(isbn)
  if (book) known.set(book.number, book)
  return book
}

const recordOf = ({ number, isbn, title, year, pages, cover }) => ({
  key: `/books/OL${number}M`,
  type: { key: '/type/edition' },
  title,
  isbn_13: [isbn],
  works: [{ key: `/works/OL${number}W` }],
  publish_date: String(year),
  number_of_pages: pages,
  ...(cover ? { covers: [cover] } : {}),
})
const workOf = ({ number, isbn, title, author, year }) => ({
  key: `/works/OL${number}W`,
  title,
  author_name: [author],
  editions: { docs: [{ key: `/books/OL${number}M`, title, isbn: [isbn], publish_date: [String(year)] }] },
})

function search(query, limit) {
  const works = [...query.matchAll(/\/works\/OL(\d+)W/g)].map(([, number]) => known.get(Number(number))).filter(Boolean)
  const words = query.toLowerCase().split(/\s+/)
  const found = works.length > 0 ? works
    : query.startsWith('isbn:') ? BOOKS.filter(({ isbn }) => query.includes(isbn))
      : BOOKS.filter(({ title, author }) => words.every((word) => `${title} ${author}`.toLowerCase().includes(word)))
  return { docs: found.slice(0, limit).map(workOf) }
}

/** A cover: a PNG with one color and a lighter band, 200 x 300 pixels. */
function picture(number) {
  const [width, height] = [200, 300]
  const color = [40 + (number % 120), 40 + ((number >> 3) % 120), 40 + ((number >> 6) % 120)]
  const rows = Buffer.concat(Array.from({ length: height }, (_, y) => {
    const isBand = y > 40 && y < 110
    return Buffer.concat([Buffer.from([0]), Buffer.concat(Array(width).fill(Buffer.from(color.map((each) => each + (isBand ? 90 : 0)))))])
  }))
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

function answer({ pathname, searchParams }, send) {
  const [, isbn] = /^\/isbn\/(\d{13})\.json$/.exec(pathname) ?? []
  if (isbn === DOWN) return send(503)
  const book = isbn ? find(isbn) : known.get(Number(/^\/books\/OL(\d+)M\.json$/.exec(pathname)?.[1]))
  if (isbn && book) return send(302, '', { location: `/books/OL${book.number}M.json` })
  if (book) return send(200, recordOf(book))
  if (pathname === '/search.json') return send(200, search(searchParams.get('q') ?? '', Number(searchParams.get('limit'))))
  if (pathname === '/api/books') {
    const found = (searchParams.get('bibkeys') ?? '').split(',').flatMap((key) => find(key.replace('ISBN:', '')) ?? [])
    return send(200, Object.fromEntries(found.map((each) => [`ISBN:${each.isbn}`, { bib_key: `ISBN:${each.isbn}`, details: recordOf(each) }])))
  }
  const cover = /^\/b\/id\/(\d+)-L\.jpg$/.exec(pathname)?.[1]
  if (cover) return send(200, picture(Number(cover)), { 'content-type': 'image/png' })
  return send(404)
}

const options = { key: readFileSync(`${directory}/privkey.pem`), cert: readFileSync(`${directory}/fullchain.pem`) }
createServer(options, (request, response) => {
  answer(new URL(request.url ?? '/', 'https://openlibrary.org'), (status, body = '', headers = {}) => {
    const isJson = typeof body === 'object' && !Buffer.isBuffer(body)
    response.writeHead(status, { 'content-type': isJson ? 'application/json' : 'text/plain', ...headers })
    response.end(isJson ? JSON.stringify(body) : body)
  })
}).listen(443, () => { console.log('The stand-in for the book sources listens.') })
process.once('SIGTERM', () => process.exit(0))
