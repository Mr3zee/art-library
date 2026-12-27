import type { Page } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { launch, prepare } from '../scale/silent.ts'
import { readAudit, readShared } from './audit.ts'
import { ELEMENTS } from './elements.ts'
import { motionKey, stillKey, writePage, type Build, type Entry, type Region, type Sheet } from './html.ts'
import { groupFrames } from './frames.ts'
import { hasSameShape, isSameMotion, isSamePicture, stampOf, type Pixels, type Timed } from './look.ts'
import { currentCommit, OUT, readResult, shotOf, type Result } from './results.ts'
import { layoutSheet } from './sheet.ts'
import { compose, openDesk } from './shots.ts'

const HELP = `Builds the page of the catalog from the pictures of pnpm catalog:shoot.

Usage: pnpm catalog:page [--from DIRECTORY] [--to DIRECTORY]

  --from  The pictures. The default is web/catalog/out.
  --to    The page. The default is web/catalog/out/page.

Build into the directory of the last page. It has the last pictures, and an element gets a new stamp only when it looks different now.
The page uses nothing from another host. An element without pictures, or with an error, is red on the page, and the command ends with code 1.
`
/** The page must have fewer files and bytes than that. */
const MOST = { files: 240, bytes: 60 * 1024 * 1024 }
const QUALITY = 0.8

/** The pictures of an element with their files, before they are on the page. */
interface Draft { sheet: Sheet; files: Map<string, Buffer> }
/** The draft of now also has the still pictures of the shoot, by the names of `stillKey`. */
interface NewDraft extends Draft { shots: Map<string, Buffer> }

/** Puts all pictures of an element on one sheet, and gives each motion the file with its frames. Equal pictures of two states have one place. */
async function draw(desk: Page, from: string, result: Result): Promise<NewDraft> {
  const { stills, motions, id } = result
  const read = (name: string) => readFileSync(`${from}/${id}/${name}`)
  const pictures = stills.map((still) => ({ still, file: read(still.file) }))
  const own = pictures.filter(({ file }, index) => pictures.findIndex((each) => each.file.equals(file)) === index)
  const layout = layoutSheet(own.map(({ still }) => still))
  const tiles = own.map(({ file }, index) => ({ file, ...(layout.stills[index] ?? NOWHERE) }))
  const name = `${id}.webp`
  const files = new Map([[name, await compose(desk, tiles, layout.width, layout.height, QUALITY)]])
  const sheet: Sheet = { name, width: layout.width, height: layout.height, stills: {}, motions: {} }
  for (const { still, file } of pictures) sheet.stills[stillKey(still)] = layout.stills[own.findIndex((each) => each.file.equals(file))] ?? NOWHERE
  for (const [index, motion] of motions.entries()) {
    const file = `${id}-${String(index + 1)}.webp`
    files.set(file, read(motion.sheet))
    sheet.motions[motionKey(motion)] = { file, width: motion.width, height: motion.height, frames: motion.frames }
  }
  return { sheet, files, shots: new Map(pictures.map(({ still, file }) => [stillKey(still), file])) }
}

const NOWHERE: Region = { x: 0, y: 0, width: 0, height: 0 }
/** The pictures are compared at this part of their size, see `TOLERANCE`. */
const SHARE = { still: 1 / 2, motion: 1 / 4 }
/** The shortest time of a frame in a motion, in milliseconds. */
const STEP_MS = 50

const pixelsOf = ({ width, height, data }: { width: number; height: number; data: string }): Pixels => ({ width, height, data: Buffer.from(data, 'base64') })

interface Size { width: number; height: number }

/**
 * Reads pictures out of a file.
 *
 * @param size the size of a picture in the file
 * @param wanted the size of the result
 * @param pictures the parts of each picture, and each picture lies on the one before it
 */
async function readPixels(desk: Page, file: Buffer, size: Size, wanted: Size, pictures: readonly (readonly (Region & { left: number; top: number })[])[]): Promise<Pixels[]> {
  const found = await desk.evaluate(async ({ url, size, wanted, pictures }) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), wanted)
    const whole = Object.assign(document.createElement('canvas'), size).getContext('2d')
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context || !whole) throw new Error('No canvas')
    context.imageSmoothingQuality = 'high'
    return pictures.map((parts) => {
      for (const { x, y, width, height, left, top } of parts) whole.drawImage(image, left, top, width, height, x, y, width, height)
      context.drawImage(whole.canvas, 0, 0, canvas.width, canvas.height)
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
      let text = ''
      for (let at = 0; at < data.length; at += 0x8000) text += String.fromCharCode(...data.subarray(at, at + 0x8000))
      return { width: canvas.width, height: canvas.height, data: btoa(text) }
    })
  }, { url: `data:image/webp;base64,${file.toString('base64')}`, size, wanted, pictures })
  return found.map(pixelsOf)
}

const partOf = ({ width, height }: Size, share: number): Size => ({ width: Math.ceil(width * share), height: Math.ceil(height * share) })

/** @returns the names of the pictures and motions that look as in the last build */
async function findSame(desk: Page, before: Draft, after: NewDraft): Promise<ReadonlySet<string>> {
  const same = new Set<string>()
  const fileOf = ({ files }: Draft, name: string) => files.get(name) ?? Buffer.alloc(0)
  const readStill = async (file: Buffer, { x, y, width, height }: Region) => (await readPixels(desk, file, { width, height }, partOf({ width, height }, SHARE.still), [[{ x: 0, y: 0, width, height, left: x, top: y }]]))[0]
  // A sheet with more pictures makes them smaller. Then the new picture gets the size of the last one from the shoot, because another size is another sharpness.
  const readNew = async (key: string, last: Region, place: Region) => {
    if (last.width === place.width && last.height === place.height) return readStill(fileOf(after, after.sheet.name), place)
    const size = { width: last.width, height: last.height }
    return readStill(await compose(desk, [{ file: after.shots.get(key) ?? Buffer.alloc(0), x: 0, y: 0, ...size }], size.width, size.height, QUALITY), { x: 0, y: 0, ...size })
  }
  const isSameSheet = fileOf(before, before.sheet.name).equals(fileOf(after, after.sheet.name))
  for (const [key, place] of Object.entries(after.sheet.stills)) {
    const last = before.sheet.stills[key]
    if (!last || !hasSameShape(last, place)) continue
    const [old, now] = isSameSheet ? [] : [await readStill(fileOf(before, before.sheet.name), last), await readNew(key, last, place)]
    if (isSameSheet || (old && now && isSamePicture(old, now))) same.add(key)
  }
  const readMotion = async (draft: Draft, { file, width, height, frames }: Sheet['motions'][string]): Promise<Timed[]> => {
    const pictures = groupFrames(frames)
    return (await readPixels(desk, fileOf(draft, file), { width, height }, partOf({ width, height }, SHARE.motion), pictures)).map((pixels, index) => ({ pixels, milliseconds: pictures[index]?.at(-1)?.milliseconds ?? 0 }))
  }
  for (const [key, motion] of Object.entries(after.sheet.motions)) {
    const last = before.sheet.motions[key]
    if (!last) continue
    if (fileOf(before, last.file).equals(fileOf(after, motion.file)) || isSameMotion(await readMotion(before, last), await readMotion(after, motion), STEP_MS)) same.add(key)
  }
  return same
}

const picturesOf = ({ stills, motions }: Sheet) => [...Object.keys(stills), ...Object.keys(motions)]

/** If the pictures have the same places, so the files of one build are no larger than the ones of the other. */
const hasSamePlaces = (a: Sheet, b: Sheet) => a.width === b.width && a.height === b.height && Object.entries(a.stills).every(([key, { x, y }]) => b.stills[key]?.x === x && b.stills[key].y === y)

/** The files of an element from the last build, or `undefined` when one of them is gone. */
function readDraft(to: string, sheet: Sheet): Draft | undefined {
  const names = [sheet.name, ...Object.values(sheet.motions).map(({ file }) => file)]
  return names.every((name) => existsSync(`${to}/${name}`)) ? { sheet, files: new Map(names.map((name) => [name, readFileSync(`${to}/${name}`)])) } : undefined
}

async function build(from: string, to: string): Promise<{ red: string[]; files: number; bytes: number }> {
  mkdirSync(to, { recursive: true })
  const memory = `${to}/build.json`
  const last = existsSync(memory) ? (JSON.parse(readFileSync(memory, 'utf8')) as Build) : null
  const audit = readAudit()
  const entries: Entry[] = []
  const written = new Set<string>()
  const changed: string[] = []
  const elements: Build['elements'] = {}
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
        entries.push({ element, audit: row, result, sheet: null, stamp: null })
        continue
      }
      const draft = await draw(desk, from, result)
      const kept = last?.elements[element.id]
      const before = kept && readDraft(to, kept.sheet)
      const pictures = picturesOf(draft.sheet)
      const same = before ? await findSame(desk, before, draft) : new Set<string>()
      const stamp = stampOf(before && kept, shotOf(result), pictures, same)
      if (last && stamp !== kept?.stamp) changed.push(element.id)
      // The same look keeps its files too. So many small differences never add up to a large one without a new stamp.
      const isKept = before !== undefined && same.size === pictures.length && picturesOf(before.sheet).length === pictures.length && hasSamePlaces(before.sheet, draft.sheet)
      const { sheet, files } = isKept ? before : draft
      for (const [name, file] of files) write(name, file)
      elements[element.id] = { stamp, shot: shotOf(result), sheet }
      entries.push({ element, audit: row, result, sheet, stamp })
    }
  } finally {
    await browser.close()
  }
  const now: Build = { commit: currentCommit(), date: new Date().toISOString(), files: [], elements, changed: last ? changed : null, before: last && { commit: last.commit, date: last.date } }
  write('index.html', writePage(entries, readShared(), now))
  // The pictures of an element that is gone stay from the last build. build.json names the files of the build, so only those go.
  for (const name of last?.files ?? []) if (!written.has(name) && existsSync(`${to}/${name}`)) unlinkSync(`${to}/${name}`)
  writeFileSync(memory, JSON.stringify({ ...now, files: [...written] }))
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
