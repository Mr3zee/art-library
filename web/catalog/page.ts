import type { Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { launch, prepare } from '../scale/silent.ts'
import { readAudit, readShared } from './audit.ts'
import { compareShoots, filesOf, type Shoot } from './compare.ts'
import { ELEMENTS } from './elements.ts'
import { motionKey, writePage, type Build, type Entry, type Region, type Sheet } from './html.ts'
import { nextLook, type Look } from './look.ts'
import { stillKey } from './markup.ts'
import { currentCommit, dateOf, OUT, readResult, shotOf, type Result } from './results.ts'
import { joinSheets, layoutSheet } from './sheet.ts'
import { compose, openDesk, type Tile } from './shots.ts'
import { STAGED } from './staged.ts'
import { TERMS } from './terms.ts'

const HELP = `Builds the page of the catalog from the pictures of pnpm catalog:shoot.

Usage: pnpm catalog:page [--from DIRECTORY] [--to DIRECTORY]

  --from  The pictures. The default is web/catalog/out.
  --to    The page. The default is web/catalog/out/page.

Build into the directory of the last page. Its directory look has the pictures of the last stamps, and an element gets a new
stamp only when it looks different now, with its ground, its shadow, and the things around it. The command prints these elements. When only the catalog shows one in another way, write it into
catalog/staged.ts, and build again from a copy of the same last page. Publish index.html and the files of "files" in build.json, and not the directory look.
The page uses nothing from another host. An element without pictures, or with an error, is red on the page, and the command ends with code 1.
`
/** The published files must be fewer and smaller than that. `build.json` isn't one of them. */
const MOST = { files: 240, bytes: 60 * 1024 * 1024 }
const QUALITY = 0.8

/** The still pictures of an element with their places on its own sheet. `sheet` gets the name of its file and the places there later. */
interface Draft { sheet: Sheet; tiles: Tile[]; width: number; height: number }

/**
 * Finds the places of all pictures of an element on one sheet, and gives each motion the file with its frames. Equal pictures of two states have one place.
 *
 * @param write keeps a file, and returns its name on the page
 */
function draw(from: string, result: Result, write: (name: string, file: Buffer) => string): Draft {
  const { stills, motions, id } = result
  const read = (name: string) => readFileSync(`${from}/${id}/${name}`)
  const pictures = stills.map((still) => ({ still, file: read(still.file) }))
  const own = pictures.filter(({ file }, index) => pictures.findIndex((each) => each.file.equals(file)) === index)
  const layout = layoutSheet(own.map(({ still }) => still))
  const tiles = own.map(({ file }, index) => ({ file, ...(layout.stills[index] ?? NOWHERE) }))
  const sheet: Sheet = { name: `${id}.webp`, width: layout.width, height: layout.height, stills: {}, motions: {} }
  for (const { still, file } of pictures) sheet.stills[stillKey(still)] = layout.stills[own.findIndex((each) => each.file.equals(file))] ?? NOWHERE
  for (const [index, motion] of motions.entries()) {
    const file = write(`${id}-${String(index + 1)}.webp`, read(motion.sheet))
    sheet.motions[motionKey(motion)] = { file, width: motion.width, height: motion.height, frames: motion.frames }
  }
  return { sheet, tiles, width: layout.width, height: layout.height }
}

/** Compresses the still pictures. Each draft gets the file with its sheet, and the places of its pictures there. */
async function writeSheets(desk: Page, drafts: readonly Draft[], write: (name: string, file: Buffer) => string) {
  for (const { width, height, parts } of joinSheets(drafts)) {
    const tiles = parts.flatMap(({ sheet, top }) => sheet.tiles.map((tile) => ({ ...tile, y: tile.y + top })))
    const name = write(parts[0]?.sheet.sheet.name ?? '', await compose(desk, tiles, width, height, QUALITY))
    for (const { sheet: { sheet }, top } of parts) {
      Object.assign(sheet, { name, width, height })
      for (const [key, region] of Object.entries(sheet.stills)) sheet.stills[key] = { ...region, y: region.y + top }
    }
  }
}

const NOWHERE: Region = { x: 0, y: 0, width: 0, height: 0 }
/** The last page keeps the pictures of the shoot that gave each element its stamp. They are only for the next build, and nobody publishes them. */
const LOOKS = 'look'

/** Keeps the pictures of a shoot for the comparison in the next builds. */
function keepShoot(to: string, { directory, result }: Shoot) {
  const own = `${to}/${LOOKS}/${result.id}`
  mkdirSync(own, { recursive: true })
  const files = new Set(filesOf(result))
  for (const name of readdirSync(own)) if (!files.has(name)) unlinkSync(`${own}/${name}`)
  for (const name of files) copyFileSync(`${directory}/${name}`, `${own}/${name}`)
  writeFileSync(`${own}/result.json`, JSON.stringify(result))
}

const NO_CHANGE = { changed: [], added: [], hasOtherView: false, isOnlyAround: false }
/** If the last step of the history is only another staging. */
const isSameSince = ({ history }: Look) => history.at(-1)?.changed.length === 0 && history.at(-1)?.added.length === 0

async function build(from: string, to: string): Promise<{ red: string[]; changed: string[]; staged: string[]; files: number; bytes: number }> {
  mkdirSync(to, { recursive: true })
  const memory = `${to}/build.json`
  const last = existsSync(memory) ? (JSON.parse(readFileSync(memory, 'utf8')) as Build) : null
  const audit = readAudit()
  const entries: Entry[] = []
  const written = new Set<string>()
  const drafts: Draft[] = []
  const changed: string[] = []
  const staged: string[] = []
  const date = new Date().toISOString()
  const now = `${currentCommit()}, ${dateOf(date)}`
  const elements: Build['elements'] = {}
  const names = new Map<string, string>()
  /** Two elements can have the same recording, and then the page has it one time. */
  const write = (name: string, file: Buffer | string) => {
    const hash = createHash('sha256').update(file).digest('hex')
    const own = names.get(hash) ?? name
    names.set(hash, own)
    if (own === name) writeFileSync(`${to}/${name}`, file)
    written.add(own)
    return own
  }
  const browser = await launch('firefox')
  try {
    const desk = await openDesk(await prepare(await browser.newContext()))
    for (const element of ELEMENTS) {
      const result = readResult(from, element.id)
      const row = audit.get(element.id)
      if (!row) throw new Error(`docs/visual-audit.md has no row for ${element.id}.`)
      if (!result || result.stills.length + result.motions.length === 0) {
        entries.push({ element, audit: row, result, sheet: null, look: null })
        continue
      }
      const draft = draw(from, result, write)
      drafts.push(draft)
      const shoot = { directory: `${from}/${element.id}`, result }
      const kept = last?.elements[element.id]
      const shot = shotOf(result)
      const old = readResult(`${to}/${LOOKS}`, element.id)
      if (kept && !old) throw new Error(`${to}/${LOOKS} has no pictures of ${element.id}. Copy the complete directory of the last page.`)
      const found = kept && old && kept.shot !== shot ? await compareShoots(desk, element, { directory: `${to}/${LOOKS}/${element.id}`, result: old }, shoot) : NO_CHANGE
      const look = nextLook(kept, shot, now, found, STAGED.filter(({ id }) => id === element.id))
      if (look.stamp !== kept?.stamp) {
        // The comparison is always with the shoot of the stamp, so many small differences never add up to a large one without a new stamp.
        keepShoot(to, shoot)
        if (last && look.history.at(-1)?.note !== undefined && isSameSince(look)) staged.push(element.id)
        else if (last) changed.push(element.id)
      }
      elements[element.id] = look
      entries.push({ element, audit: row, result, sheet: draft.sheet, look })
    }
    await writeSheets(desk, drafts, write)
  } finally {
    await browser.close()
  }
  const page: Build = { commit: currentCommit(), date, files: [], elements, changed: last ? changed : null, before: last && { commit: last.commit, date: last.date } }
  write('index.html', writePage(entries, readShared(), page, TERMS))
  // The pictures of an element that is gone stay from the last build. build.json names the files of the build, so only those go.
  for (const name of last?.files ?? []) if (!written.has(name) && existsSync(`${to}/${name}`)) unlinkSync(`${to}/${name}`)
  writeFileSync(memory, JSON.stringify({ ...page, files: [...written] }))
  const bytes = [...written].reduce((sum, name) => sum + statSync(`${to}/${name}`).size, 0)
  return { red: entries.filter(({ result, sheet }) => !sheet || (result?.errors.length ?? 0) > 0).map(({ element }) => element.id), changed, staged, files: written.size, bytes }
}

const args = process.argv.slice(2)
if (args.includes('--help')) console.log(HELP)
else {
  const option = (name: string) => {
    const at = args.indexOf(name)
    return at < 0 ? undefined : args[at + 1]
  }
  const to = option('--to') ?? `${OUT}page`
  const { red, changed, staged, files, bytes } = await build(option('--from') ?? OUT, to)
  console.log(`${to}/index.html: ${String(files)} files, ${(bytes / 1024 / 1024).toFixed(1)} MiB`)
  if (changed.length > 0) console.log(`Another look: ${changed.join(', ')}`)
  if (staged.length > 0) console.log(`Only another staging, see catalog/staged.ts: ${staged.join(', ')}`)
  if (red.length > 0) console.error(`Without complete pictures: ${red.join(', ')}`)
  if (files > MOST.files || bytes > MOST.bytes) console.error(`The page is too large. The limits are ${String(MOST.files)} files and ${String(MOST.bytes / 1024 / 1024)} MiB.`)
  process.exitCode = red.length > 0 || files > MOST.files || bytes > MOST.bytes ? 1 : 0
}
