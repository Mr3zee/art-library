import { mkdirSync, writeFileSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'
import { rest, test } from './room.ts'

/** Runs an action, looks at each frame of it, and fails when a thing passes through another one. */
export async function expectSolid(page: Page, name: string, action: () => Promise<void>) {
  await page.evaluate(() => { window.room.watchCollisions() })
  await action()
  await rest(page)
  const report = await page.evaluate(() => window.room.stopCollisions())
  if (!report) throw new Error('The check did not run.')
  const { project, title } = test.info()
  const lines = report.collisions.map(({ first, second, depth, at, samples, kind, phases, place }) => `${name}: ${first} | ${second}: ${depth.toFixed(1)} mm at ${at.toFixed(2)} s, ${String(samples)} samples${kind === 'neighbor' ? ', neighbor' : ''} (${phases}) near ${place.join()}`)
  const folder = process.env['COLLISION_PICTURES'] ?? test.info().outputPath('collisions')
  if (report.picture) {
    mkdirSync(folder, { recursive: true })
    writeFileSync(`${folder}/${`${project.name} ${title} ${name}`.replace(/[^a-z0-9]+/gi, '-').slice(0, 120)}.jpg`, Buffer.from(report.picture.split(',')[1] ?? '', 'base64'))
  }
  if (process.env['COLLISION_LOG']) console.log(`${project.name} | ${title} | ${name} | ${String(report.collisions.length)} pairs, ${String(report.samples)} samples, ${report.meanMs.toFixed(2)} ms\n${lines.slice(0, 12).join('\n')}`)
  expect.soft(lines.slice(0, 30), name).toEqual([])
}
