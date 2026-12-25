import { loadavg } from 'node:os'
import { parseArgs } from 'node:util'
import { copiesFor, measureCard } from './graphicsCard.ts'
import { FILM_MOTIONS, MOTIONS } from './motions.ts'
import { countCommits, installRecorder, percentile, record, slowGraphics } from './recorder.ts'
import { rest } from './room.ts'
import { launch, prepare } from './silent.ts'
import { ENGINES } from '../scripts/browserArgs.ts'
import { serveRoom } from '../scripts/serveRoom.ts'

const HELP = `Measures the frames of each motion in a real browser and prints a table. It opens no window.

Usage: pnpm frames [options]

  --url URL        A server of the built app. Without it, the script builds and serves this worktree.
  --browser NAME   chromium, firefox, or webkit. The default is chromium.
  --software       Chromium without a graphics card.
  --slow N         Chromium runs the scripts N times slower. The stand-in for a laptop from 2015 has 6.
  --graphics N     A graphics card that is N times slower than an Apple M4 Max at its full speed. The stand-in for a laptop from 2015 has
                   30, and the one for Iris Xe has 7. The script measures the card first, so the number of drawings fits its speed now.
  --size WxH       The size of the window. The default is 1440x900.
  --density N      The pixels for one CSS pixel. The default is 2.
  --books N        The default is 2000. In the room of the films, it is the number of films.
  --room NAME      books or films. The default is books.
  --only TEXTS     Only the motions whose names have one of these texts, with commas between them. The motions before them run too, but the
                   table doesn't show them.
  --json           Prints all frames.

pnpm frames waits for the other heavy runs, and it refuses when the load of the machine is high.
Without a window, Chromium and WebKit draw at most 60 frames in a second, and Firefox as many as the screen has.`

const { values } = parseArgs({
  options: {
    url: { type: 'string' }, browser: { type: 'string', default: 'chromium' }, software: { type: 'boolean', default: false }, slow: { type: 'string', default: '1' }, graphics: { type: 'string', default: '1' }, size: { type: 'string', default: '1440x900' },
    density: { type: 'string', default: '2' }, books: { type: 'string', default: '2000' }, room: { type: 'string', default: 'books' }, only: { type: 'string', default: '' }, json: { type: 'boolean', default: false }, help: { type: 'boolean', default: false },
  },
})

async function main() {
  const { software: isSoftware } = values
  const name = ENGINES.find((each) => each === values.browser)
  if (!name) throw new Error(`--browser is one of ${ENGINES.join(', ')}.`)
  const motions = { books: MOTIONS, films: FILM_MOTIONS }[values.room]
  if (!motions) throw new Error('--room is books or films.')
  const slow = Number(values.slow)
  const [width = 1440, height = 900] = values.size.split('x').map(Number)
  const server = values.url === undefined ? await serveRoom() : { url: values.url, stop: () => undefined }
  const browser = await launch(name, { software: isSoftware })
  try {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: Number(values.density) })
    await prepare(context)
    await context.addInitScript(countCommits)
    const before = Number(values.graphics) > 1 ? await measureCard(browser) : null
    if (before) {
      const copies = copiesFor(Number(values.graphics), before)
      await slowGraphics(context, copies)
      console.log(`card at ${(before.share * 100).toFixed(0)}% of its full speed${before.isBusy ? ': other programs use it, so repeat the measurement' : ''} | each thing is drawn ${String(copies)} times`)
    }
    const page = await context.newPage()
    page.setDefaultTimeout(isSoftware ? 180_000 : 60_000)
    if (slow > 1) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow })
    const start = performance.now()
    await page.goto(`${server.url}/?room=${values.room}&books=${values.books}`)
    await page.waitForFunction(() => document.documentElement.dataset['opened'] !== undefined || ('room' in window && !document.getElementById('first')))
    console.log(`load ${loadavg()[0]?.toFixed(1) ?? ''} | ${name}${isSoftware ? ' software' : ''} | ${values.size} x${values.density} | script ${values.slow}x, graphics ${values.graphics}x slower | the shutter was gone after ${((performance.now() - start) / 1000).toFixed(2)} s`)
    await rest(page)
    await installRecorder(page, { hasTimer: name === 'chromium' && !isSoftware })
    const rows: string[][] = [['motion', 'frames', 'median', 'p95', 'p99', 'worst', '>18', '>33', 'script med', 'p95', 'worst', 'gpu med', 'p95', 'input', 'draws', 'share', 'whole', 'shadows', 'buffer KB', 'texture KB', 'commits', 'ratio']]
    const all: Record<string, unknown> = {}
    const texts = values.only.split(',')
    const isWanted = ({ name }: { name: string }) => texts.some((text) => name.includes(text))
    const ends = motions.findLastIndex(isWanted)
    for (const motion of motions.slice(0, ends + 1)) {
      await motion.prepare?.(page)
      const { frames, graphics, inputDelay } = await record(page, () => motion.start(page), rest)
      if (!isWanted(motion)) continue
      all[motion.name] = { frames, graphics, inputDelay }
      const intervals = frames.flatMap(({ interval }) => interval ?? [])
      const scripts = frames.map(({ script }) => script)
      const number = (value: number) => value.toFixed(1)
      const most = (key: 'drawCalls' | 'shadows' | 'bufferBytes' | 'textureBytes') => Math.max(0, ...frames.map((frame) => frame[key]))
      rows.push([
        motion.name, String(frames.length), ...[0.5, 0.95, 0.99].map((share) => number(percentile(intervals, share))), number(Math.max(0, ...intervals)),
        String(intervals.filter((each) => each > 18).length), String(intervals.filter((each) => each > 33.4).length),
        number(percentile(scripts, 0.5)), number(percentile(scripts, 0.95)), number(Math.max(0, ...scripts)), number(percentile(graphics, 0.5)), number(percentile(graphics, 0.95)),
        inputDelay === null ? '-' : number(inputDelay), String(most('drawCalls')), number(frames.reduce((sum, { share }) => sum + share, 0) / Math.max(1, frames.length) * 100), String(frames.filter(({ share }) => share === 1).length), String(most('shadows')), number(most('bufferBytes') / 1024), number(most('textureBytes') / 1024),
        String(frames.reduce((sum, { commits }) => sum + commits, 0)), String(Math.min(...frames.map(({ ratio }) => ratio))),
      ])
    }
    if (values.json) console.log(JSON.stringify(all))
    const widths = rows[0]?.map((_, column) => Math.max(...rows.map((row) => row[column]?.length ?? 0))) ?? []
    for (const row of rows) console.log(row.map((cell, column) => (column === 0 ? cell.padEnd(widths[column] ?? 0) : cell.padStart(widths[column] ?? 0))).join('  '))
    const after = before && (await measureCard(browser))
    console.log(`load ${loadavg()[0]?.toFixed(1) ?? ''}${after ? ` | card at ${(after.share * 100).toFixed(0)}% of its full speed` : ''}`)
  } finally {
    await browser.close()
    server.stop()
  }
}

if (values.help) console.log(HELP)
else await main()
