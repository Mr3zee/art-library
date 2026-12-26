import { parseArgs } from 'node:util'
import { ENGINES } from '../scripts/browserArgs.ts'
import { serveRoom } from '../scripts/serveRoom.ts'
import { openBook, press, rest } from './room.ts'
import { launch, prepare } from './silent.ts'

const HELP = `Takes a picture of the room at rest, with the real graphics card. It opens no window.

Usage: pnpm look [URL] --out FILE.png [options]

  URL              A page of a dev server, for example http://localhost:5173/?books=2000. Without it, the script builds and serves this worktree.
  --out FILE       The picture. A path from the directory web/, or a complete path.
  --size WxH       The size of the window. The default is 1150x650.
  --scale N        The pixels for one CSS pixel. The default is 2.
  --lamp on|off    The default is on.
  --press NAME     Presses an object of the room and waits for its motion, for example desk-call, or drawer-2. You can give it more than one time.
  --open TITLE     Opens the book with this title, or with a title that contains it.
  --browser NAME   firefox, webkit, or chromium. The default is firefox.`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' }, size: { type: 'string', default: '1150x650' }, scale: { type: 'string', default: '2' }, lamp: { type: 'string', default: 'on' },
    press: { type: 'string', multiple: true, default: [] }, open: { type: 'string' }, browser: { type: 'string', default: 'firefox' }, help: { type: 'boolean', default: false },
  },
})

async function look(path: string) {
  const engine = ENGINES.find((each) => each === values.browser)
  if (!engine) throw new Error(`--browser is one of ${ENGINES.join(', ')}.`)
  const [, width, height] = (/^(\d+)x(\d+)$/.exec(values.size) ?? []).map(Number)
  if (!width || !height) throw new Error('--size needs a width and a height, for example 1150x650.')
  if (!(Number(values.scale) > 0)) throw new Error('--scale needs a number, for example 2.')
  if (!['on', 'off'].includes(values.lamp)) throw new Error('--lamp is on or off.')
  const [url] = positionals
  const server = url === undefined ? await serveRoom() : { url, stop: () => undefined }
  try {
    const browser = await launch(engine)
    try {
      const context = await prepare(await browser.newContext({ viewport: { width, height }, deviceScaleFactor: Number(values.scale) }))
      const page = await context.newPage()
      await page.goto(server.url)
      await page.waitForFunction(() => 'room' in window, null, { timeout: 60_000 }).catch((error: unknown) => {
        throw new Error('The page shows no room. It needs the test hook, so use a dev server or a build with demo data.', { cause: error })
      })
      await page.evaluate(() => document.fonts.ready)
      await rest(page)
      if ((await page.evaluate(() => window.room.isLampOn)) !== (values.lamp === 'on')) await press(page, 'lamp')
      for (const name of values.press) {
        await rest(page)
        await press(page, name)
      }
      if (values.open !== undefined) await openBook(page, values.open)
      // The pointer changes the thing below it.
      await page.mouse.move(3, 3)
      await rest(page)
      await page.screenshot({ path })
      console.log(`${path}: ${engine}, ${values.size} x${values.scale}, lamp ${values.lamp}`)
    } finally {
      await browser.close()
    }
  } finally {
    server.stop()
  }
}

if (values.help) console.log(HELP)
else if (values.out) await look(values.out)
else {
  console.error(HELP)
  process.exitCode = 2
}
