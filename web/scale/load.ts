import { mkdtempSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium, firefox, webkit, type BrowserContext, type Page } from '@playwright/test'
import { CARD_ARGS, SOFTWARE_ARGS } from '../scripts/browserArgs.ts'
import { serveRoom } from '../scripts/serveRoom.ts'
import { installLoadRecorder, type LoadRecording } from './loadRecorder.ts'
import { prepare } from './silent.ts'

const HELP = `Measures the first visit: the time until the shutter goes up, and what the browser does until then.

Usage: node scale/load.ts [options]

  --url URL        A server of the built app. Without it, the script builds and serves this worktree.
  --browser NAME   firefox, chromium, or webkit. The default is firefox.
  --runs N         The number of cold and warm pairs. The default is 1.
  --slow N         Chromium runs the scripts N times slower. The stand-in for an average computer has 4.
  --software       Chromium without a graphics card.
  --headed         Opens a window.
  --books N        The default is 2000.
  --steps          Prints each long call of the graphics card and the time of each shader.

A cold visit has a new profile and shaders that no browser has seen before: each one gets a number of its own. The system
can keep compiled shaders for all profiles of a browser, so a new profile alone isn't cold. The warm visit follows with
the same profile and the same numbers.`

const { values } = parseArgs({
  options: {
    url: { type: 'string' }, browser: { type: 'string', default: 'firefox' }, runs: { type: 'string', default: '1' }, slow: { type: 'string', default: '1' }, software: { type: 'boolean', default: false },
    headed: { type: 'boolean', default: false }, books: { type: 'string', default: '2000' }, steps: { type: 'boolean', default: false }, help: { type: 'boolean', default: false },
  },
})

const seconds = (milliseconds: number | null | undefined) => (typeof milliseconds === 'number' ? (milliseconds / 1000).toFixed(2) : '-')

/** Each shader moves the progress, so this leaves out most of the steps. */
function steps(stages: LoadRecording['stages']) {
  return stages.filter(({ share }, index) => index === stages.length - 1 || share - (stages[index - 1]?.share ?? 0) > 0.04).map(({ share, at }) => `${String(Math.round(share * 100))}% ${seconds(at)}`).join(', ')
}

async function launch(profile: string): Promise<BrowserContext> {
  const options = { headless: !values.headed, viewport: { width: 1440, height: 900 }, deviceScaleFactor: values.software ? 1 : 2 }
  if (values.browser === 'webkit') return webkit.launchPersistentContext(profile, options)
  if (values.browser === 'firefox') return firefox.launchPersistentContext(profile, options)
  return chromium.launchPersistentContext(profile, { ...options, args: values.software ? SOFTWARE_ARGS : CARD_ARGS, ...(values.software ? {} : { channel: 'chromium' }) })
}

async function visit(profile: string, url: string, salt: number): Promise<LoadRecording> {
  const context = await launch(profile)
  try {
    await prepare(context)
    await context.addInitScript(installLoadRecorder, salt)
    const page = await context.newPage()
    if (Number(values.slow) > 1) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(values.slow) })
    await page.goto(`${url}/?books=${values.books}`)
    return await waitForLift(page)
  } finally {
    await context.close()
  }
}

async function waitForLift(page: Page): Promise<LoadRecording> {
  await page.waitForFunction(() => 'room' in window && !document.getElementById('first'), undefined, { timeout: 120_000 })
  return page.evaluate(() => (Reflect.get(window, 'loadRecording') as () => LoadRecording)())
}

function print(name: string, { stages, lift, gone, block, blocks, gl, programs, calls, marks }: LoadRecording) {
  const [load = 0] = loadavg()
  console.log(`${name.padEnd(5)} lift ${seconds(lift)} gone ${seconds(gone)} | longest block ${block.toFixed(0)} ms | programs ${String(programs.length)} | WebGL calls ${seconds(gl)} | ${steps(stages)} | ${marks.map(({ name, at }) => `${name} ${seconds(at)}`).join(', ')} | load ${load.toFixed(1)}`)
  if (!values.steps) return
  console.log(`  blocks over 100 ms: ${blocks.map(({ at, time }) => `${seconds(at)}+${time.toFixed(0)}`).join(', ')}`)
  for (const { name, count, time } of calls.slice(0, 14)) console.log(`  ${name.padEnd(28)} ${String(count).padStart(6)} calls ${time.toFixed(0).padStart(6)} ms`)
  for (const { name, compile, link, wait, size, at } of [...programs].sort((a, b) => b.wait + b.link + b.compile - a.wait - a.link - a.compile)) {
    console.log(`  program ${name.padEnd(44)} at ${seconds(at)}  compile ${compile.toFixed(0).padStart(4)}  link ${link.toFixed(0).padStart(4)}  wait ${wait.toFixed(0).padStart(5)}  ${String(size).padStart(6)} characters`)
  }
}

async function main() {
  const server = values.url === undefined ? await serveRoom() : { url: values.url, stop: () => undefined }
  try {
    for (let run = 0; run < Number(values.runs); run++) {
      const profile = mkdtempSync(join(process.env['LOAD_PROFILES'] ?? tmpdir(), 'art-library-profile-'))
      const salt = 1 + Math.floor(Math.random() * 1e6)
      print('cold', await visit(profile, server.url, salt))
      print('warm', await visit(profile, server.url, salt))
    }
  } finally {
    server.stop()
  }
}

if (values.help) console.log(HELP)
else await main()
