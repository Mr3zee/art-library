import { loadavg } from 'node:os'
import { spawnSync } from 'node:child_process'
import type { Browser, Page } from '@playwright/test'
import { countCommits } from '../../scale/recorder.ts'
import { rest } from '../../scale/room.ts'
import { prepare } from '../../scale/silent.ts'
import { slowGraphics } from './standIn.ts'

/** The two builds of `serve.sh`. The word `books` or `cans` starts each variant, and the rest are options of `options.ts`. */
const SERVERS: Record<string, string> = { books: process.env['BOOKS_URL'] ?? 'http://127.0.0.1:5444', cans: process.env['CANS_URL'] ?? 'http://127.0.0.1:5445' }

export const load = () => `load ${loadavg()[0]?.toFixed(1) ?? '?'}`

export function sizeOf(text: string) {
  const [, width, height, density] = (/^(\d+)x(\d+)@([\d.]+)$/.exec(text) ?? []).map(Number)
  if (!width || !height || !density) throw new Error('The size has the form 1920x1080@1.')
  return { width, height, density }
}

export interface Options { size: string; copies?: number; slow?: number; count?: boolean }

/** Opens one variant, for example `cans&front=32&profile=5`, at the first level of the quality. */
export async function openVariant(browser: Browser, variant: string, { size, copies = 1, slow = 1, count = false }: Options): Promise<Page> {
  const { width, height, density } = sizeOf(size)
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: density })
  await prepare(context)
  if (count) await context.addInitScript(countCommits)
  if (copies > 1) await slowGraphics(context, copies)
  const page = await context.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (error) => { console.log(`${variant}: ${error.message.slice(0, 400)}`) })
  page.on('console', (message) => { if (message.type() === 'error') console.log(`${variant}: ${message.text().slice(0, 1500)}`) })
  if (slow > 1) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow })
  const [name = '', ...options] = variant.split('&')
  await page.goto(`${SERVERS[name] ?? ''}/?${['books=2000', ...options].join('&')}`)
  await page.waitForFunction(() => 'room' in window && !document.getElementById('first'))
  await page.evaluate(() => { (window.room as { keepLevel?: (level: number) => void }).keepLevel?.(0) })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  return page
}

/** A measurement waits while another agent has the machine. */
export function refuseInQuietWindow() {
  const file = process.env['QUIET_WINDOW']
  if (file && spawnSync('test', ['-e', file]).status === 0) throw new Error('Another measurement has the machine.')
}
