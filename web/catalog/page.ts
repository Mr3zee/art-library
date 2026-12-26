import type { Page } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { launch, prepare } from '../scale/silent.ts'
import { readAudit, readShared } from './audit.ts'
import { ELEMENTS } from './elements.ts'
import { writePage, type Build, type Entry } from './html.ts'
import { currentCommit, OUT, readResult, type Result } from './results.ts'
import { layoutSheet, type Layout } from './sheet.ts'
import { compose, openDesk } from './shots.ts'

const HELP = `Builds the page of the catalog from the pictures of pnpm catalog:shoot.

Usage: pnpm catalog:page [--from DIRECTORY] [--to DIRECTORY]

  --from  The pictures. The default is web/catalog/out.
  --to    The page. The default is web/catalog/out/page.

The page uses nothing from another host. An element without pictures, or with an error, is red on the page, and the command ends with code 1.
`
/** The page must have fewer files and bytes than that. */
const MOST = { files: 200, bytes: 50 * 1024 * 1024 }
const QUALITY = 0.8

/** Puts all pictures of an element on one sheet. */
async function buildSheet(desk: Page, from: string, result: Result): Promise<Layout & { file: Buffer }> {
  const layout = layoutSheet(result)
  const names = [...result.stills.map(({ file }) => file), ...result.motions.map(({ strip }) => strip)]
  const tiles = [...layout.stills, ...layout.strips].map((place, index) => ({ file: readFileSync(`${from}/${result.id}/${names[index] ?? ''}`), ...place }))
  return { ...layout, file: await compose(desk, tiles, layout.width, layout.height, QUALITY) }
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
  write('index.html', writePage(entries, readShared(), now))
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
