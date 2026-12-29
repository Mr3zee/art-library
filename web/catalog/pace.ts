import { writeFileSync } from 'node:fs'
import { launch } from '../scale/silent.ts'
import { serveRoom } from '../scripts/serveRoom.ts'
import { grantedSlots } from '../scripts/slots.ts'
import { ELEMENTS } from './elements.ts'
import { paceOf, STEPS_IN_SECOND, tableOf, type Pace, type Trail } from './paceOf.ts'
import { play, startMotion, STILL_FRAMES } from './shots.ts'
import type { Motion, WorldElement } from './types.ts'

const HELP = `Measures how the change of each motion of the catalog is spread over its length. It takes no pictures.

Usage: pnpm catalog:pace [ID...] [--json FILE] [--lines N]

  ID...        The elements, see catalog/elements.ts. Without an ID, it measures all of them.
  --json FILE  Writes the numbers of all motions, also with the speed of each frame.
  --lines N    The length of the table. The default is 40.

"80% in" is the share of the time in which 80 percent of the movement on the window happens. "still end" is the share of the time after the last visible
movement. "fastest" is the longest way of a thing in one frame of 1/60 s, in CSS pixels. The worst motions come first.
`
interface Row extends Pace { id: string; motion: string }

const args = process.argv.slice(2)
const take = (name: string): string | undefined => {
  const at = args.indexOf(name)
  return at < 0 ? undefined : args.splice(at, 2)[1]
}
const [json, lines] = [take('--json'), take('--lines')]
const ids = args.filter((each) => !each.startsWith('--'))
const unknown = ids.filter((id) => !ELEMENTS.some((element) => element.id === id))

async function measure(browser: Awaited<ReturnType<typeof launch>>, server: string, element: WorldElement, motion: Motion): Promise<Row> {
  const page = await startMotion(browser, server, element, motion, 'day')
  try {
    const trails: Trail[] = []
    const length = await play(page, motion, async () => { trails.push(await page.evaluate(() => window.stand.trail)) }, 1)
    const frames = motion.frames === undefined ? Math.max(1, length - STILL_FRAMES) : length
    return { id: element.id, motion: motion.name, ...paceOf(trails.slice(0, frames + 1)) }
  } finally {
    await page.context().close()
  }
}

async function measureAll(): Promise<number> {
  const chosen = ELEMENTS.filter(({ id }) => ids.length === 0 || ids.includes(id))
  // A page isn't in the room, so the stand knows no places of it.
  const pages = chosen.filter(({ isPage, motions }) => isPage && motions.length > 0)
  const waiting = chosen.filter(({ isPage }) => !isPage).flatMap((element) => element.motions.map((motion) => ({ element, motion })))
  const rows: Row[] = []
  const failed: string[] = []
  const server = await serveRoom()
  const work = async () => {
    const browser = await launch('firefox', { isSteady: true })
    try {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const { element, motion } = next
        try {
          rows.push(await measure(browser, server.url, element, motion))
        } catch (error) {
          failed.push(`${element.id}, ${motion.name}: ${error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error)}`)
        }
      }
    } finally {
      await browser.close()
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(grantedSlots(), waiting.length) }, work))
  } finally {
    server.stop()
  }
  if (json !== undefined) writeFileSync(json, JSON.stringify(rows))
  console.log(tableOf(rows, Number(lines ?? 40)))
  console.log(`${String(rows.length)} motions, ${String(STEPS_IN_SECOND)} frames in a second.${pages.length > 0 ? ` Not measured, because they are pages: ${pages.map(({ id }) => id).join(', ')}.` : ''}`)
  for (const each of failed) console.error(`FAILED ${each}`)
  return failed.length > 0 ? 1 : 0
}

if (args.includes('--help')) console.log(HELP)
else if (unknown.length > 0) {
  console.error(`Unknown element: ${unknown.join(', ')}. See pnpm catalog:shoot --list.`)
  process.exitCode = 2
} else process.exitCode = await measureAll()
