import type { Page } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { launch, prepare } from '../scale/silent.ts'
import { readAudit } from './audit.ts'
import { ELEMENTS } from './elements.ts'
import { writePage, type Build, type Entry, type Region } from './html.ts'
import { currentCommit, OUT, readResult, type Result } from './results.ts'
import { compose, openDesk, type Tile } from './shots.ts'

const HELP = `Builds the page of the catalog from the pictures of pnpm catalog:shoot.

Usage: pnpm catalog:page [--from DIRECTORY] [--to DIRECTORY]

  --from  The pictures. The default is web/catalog/out.
  --to    The page. The default is web/catalog/out/page.

The page uses nothing from another host. An element without pictures, or with an error, is red on the page, and the command ends with code 1.
`
/** The page must have fewer files and bytes than that. */
const MOST = { files: 200, bytes: 50 * 1024 * 1024 }
/** The width of a picture on a sheet. The pictures of the shoot have 1600 pixels or more, and the page keeps them. */
const TILE = 1600
const GAP = 16
const STRIP_WIDTH = 2400
/** A WebP has at most 16383 pixels in each direction. */
const HIGHEST = 16_000
const QUALITY = 0.8

interface Sheet { file: Buffer; width: number; height: number; stills: Region[]; strips: Region[] }

/** Puts all pictures of an element on one sheet: day at the left, night at the right, and the strips below them. */
async function buildSheet(desk: Page, from: string, { id, stills, motions }: Result): Promise<Sheet> {
  const read = (name: string) => readFileSync(`${from}/${id}/${name}`)
  const tiles: Tile[] = []
  const regions: { stills: Region[]; strips: Region[] } = { stills: [], strips: [] }
  const rows = new Map<string, typeof stills>()
  for (const still of stills) rows.set(`${still.state} ${still.view}`, [...(rows.get(`${still.state} ${still.view}`) ?? []), still])
  let y = 0
  for (const row of rows.values()) {
    for (const still of row) {
      const place = { x: still.light === 'day' ? 0 : TILE + GAP, y, width: TILE, height: Math.round((still.height * TILE) / still.width) }
      tiles.push({ file: read(still.file), ...place })
      regions.stills.push(place)
    }
    y += Math.max(...regions.stills.slice(-row.length).map(({ height }) => height)) + GAP
  }
  for (const motion of motions) {
    const place = { x: 0, y, width: STRIP_WIDTH, height: Math.round((motion.stripHeight * STRIP_WIDTH) / motion.stripWidth) }
    tiles.push({ file: read(motion.strip), ...place })
    regions.strips.push(place)
    y += place.height + GAP
  }
  const width = Math.max(...tiles.map((tile) => tile.x + tile.width))
  // The browser makes no higher WebP, so a very long sheet gets smaller pictures.
  const share = Math.min(1, HIGHEST / y)
  const fit = <T extends Region>(region: T): T => ({ ...region, x: Math.round(region.x * share), y: Math.round(region.y * share), width: Math.round(region.width * share), height: Math.round(region.height * share) })
  const size = { width: Math.round(width * share), height: Math.round(y * share) }
  return { file: await compose(desk, tiles.map(fit), size.width, size.height, QUALITY), ...size, stills: regions.stills.map(fit), strips: regions.strips.map(fit) }
}

/** Two shoots of the same thing differ by a few bytes. A change is a number of pixels with another color. */
const isOther = (desk: Page, before: Buffer, after: Buffer) => desk.evaluate(async ([before, after]) => {
  const read = async (url: string) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = new OffscreenCanvas(Math.ceil(image.naturalWidth / 2), Math.ceil(image.naturalHeight / 2))
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('No canvas')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return context.getImageData(0, 0, canvas.width, canvas.height)
  }
  const [old, now] = [await read(before), await read(after)]
  if (old.width !== now.width || old.height !== now.height) return true
  let count = 0
  for (let at = 0; at < now.data.length; at += 4) {
    if (Math.max(Math.abs((old.data[at] ?? 0) - (now.data[at] ?? 0)), Math.abs((old.data[at + 1] ?? 0) - (now.data[at + 1] ?? 0)), Math.abs((old.data[at + 2] ?? 0) - (now.data[at + 2] ?? 0))) > 16) count++
  }
  return count > 60
}, [`data:image/webp;base64,${before.toString('base64')}`, `data:image/webp;base64,${after.toString('base64')}`] as const)

async function build(from: string, to: string): Promise<{ red: string[]; files: number; bytes: number }> {
  mkdirSync(to, { recursive: true })
  const stamp = `${to}/build.json`
  const last = existsSync(stamp) ? (JSON.parse(readFileSync(stamp, 'utf8')) as Build) : null
  const audit = readAudit()
  const entries: Entry[] = []
  const written = new Set<string>()
  const changed: string[] = []
  const write = (name: string, file: Buffer | string) => {
    writeFileSync(`${to}/${name}`, file)
    written.add(name)
  }
  const browser = await launch('firefox')
  try {
    const desk = await openDesk(await prepare(await browser.newContext()))
    for (const element of ELEMENTS) {
      const result = readResult(from, element.id)
      const row = audit.get(element.id)
      if (!row) throw new Error(`docs/visual-audit.md has no row for ${element.id}.`)
      if (!result || result.stills.length + result.motions.length === 0) {
        entries.push({ element, audit: row, result, sheet: null })
        continue
      }
      const sheet = await buildSheet(desk, from, result)
      const name = `${element.id}.webp`
      const before = existsSync(`${to}/${name}`) ? readFileSync(`${to}/${name}`) : null
      if (last && (!before || (!before.equals(sheet.file) && (await isOther(desk, before, sheet.file))))) changed.push(element.id)
      write(name, sheet.file)
      const animated = result.motions.map((motion, index) => {
        const file = `${element.id}-${String(index + 1)}.webp`
        write(file, readFileSync(`${from}/${element.id}/${motion.animated}`))
        return file
      })
      entries.push({ element, audit: row, result, sheet: { name, width: sheet.width, height: sheet.height, stills: sheet.stills, strips: sheet.strips, animated } })
    }
  } finally {
    await browser.close()
  }
  const now: Build = { commit: currentCommit(), date: new Date().toISOString(), files: [], changed: last ? changed : null, before: last && { commit: last.commit, date: last.date } }
  write('index.html', writePage(entries, now))
  // The pictures of an element that is gone stay from the last build. The stamp names the files of the build, so only those go.
  for (const name of last?.files ?? []) if (!written.has(name) && existsSync(`${to}/${name}`)) unlinkSync(`${to}/${name}`)
  writeFileSync(stamp, JSON.stringify({ ...now, files: [...written] }))
  const bytes = [...written, 'build.json'].reduce((sum, name) => sum + statSync(`${to}/${name}`).size, 0)
  return { red: entries.filter(({ result, sheet }) => !sheet || (result?.errors.length ?? 0) > 0).map(({ element }) => element.id), files: written.size + 1, bytes }
}

const args = process.argv.slice(2)
if (args.includes('--help')) console.log(HELP)
else {
  const option = (name: string) => {
    const at = args.indexOf(name)
    return at < 0 ? undefined : args[at + 1]
  }
  const to = option('--to') ?? `${OUT}page`
  const { red, files, bytes } = await build(option('--from') ?? OUT, to)
  console.log(`${to}/index.html: ${String(files)} files, ${(bytes / 1024 / 1024).toFixed(1)} MiB`)
  if (red.length > 0) console.error(`Without complete pictures: ${red.join(', ')}`)
  if (files > MOST.files || bytes > MOST.bytes) console.error(`The page is too large. The limits are ${String(MOST.files)} files and ${String(MOST.bytes / 1024 / 1024)} MiB.`)
  process.exitCode = red.length > 0 || files > MOST.files || bytes > MOST.bytes ? 1 : 0
}
