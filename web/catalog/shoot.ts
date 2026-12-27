import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { launch, prepare } from '../scale/silent.ts'
import { serveRoom } from '../scripts/serveRoom.ts'
import { grantedSlots } from '../scripts/slots.ts'
import { ELEMENTS } from './elements.ts'
import { currentCommit, OUT, readResult, type Result } from './results.ts'
import { openDesk, shootElement } from './shots.ts'
import type { WorldElement } from './types.ts'

const HELP = `Takes the pictures of the world elements, each one alone, for the catalog.

Usage: pnpm catalog:shoot [ID...] [--out DIRECTORY] [--missing] [--list]

  ID...            The elements, see catalog/elements.ts. Without an ID, it takes all of them.
  --out DIRECTORY  The default is web/catalog/out, which Git ignores.
  --missing        Only the elements without complete pictures of this commit. Use it to go on after a stop.
  --list           Prints the elements and starts nothing.

An element that fails is a red entry in the output, and the command ends with code 1. Then: pnpm catalog:page.
`
async function shoot(elements: readonly WorldElement[], out: string): Promise<string[]> {
  const commit = currentCommit()
  const failed: string[] = []
  const waiting = [...elements]
  const server = await serveRoom()
  const work = async () => {
    const browser = await launch('firefox', { isSteady: true })
    try {
      const desk = await openDesk(await prepare(await browser.newContext()))
      for (let element = waiting.shift(); element; element = waiting.shift()) {
        const start = performance.now()
        const { shots, errors } = await shootElement(browser, server.url, desk, element)
        const seconds = Math.round((performance.now() - start) / 1000)
        const directory = `${out}/${element.id}`
        mkdirSync(directory, { recursive: true })
        for (const [name, file] of shots.files) writeFileSync(`${directory}/${name}`, file)
        const { stills, motions, notes } = shots
        const result: Result = { id: element.id, commit, date: new Date().toISOString(), seconds, stills, motions, notes, errors }
        // The result comes last and at once, so a stop in the middle never looks complete.
        writeFileSync(`${directory}/result.json.part`, JSON.stringify(result, null, 1))
        renameSync(`${directory}/result.json.part`, `${directory}/result.json`)
        if (errors.length > 0) failed.push(element.id)
        console.log(`${errors.length > 0 ? 'FAILED' : 'done  '} ${element.id.padEnd(28)} ${String(stills.length).padStart(3)} pictures ${String(motions.length).padStart(2)} motions ${String(seconds).padStart(4)} s, ${String(waiting.length)} wait`)
        for (const error of errors) console.error(`       ${error}`)
      }
    } finally {
      await browser.close()
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(grantedSlots(), elements.length) }, work))
  } finally {
    server.stop()
  }
  return failed
}

const args = process.argv.slice(2)
const at = args.indexOf('--out')
const [, given] = at < 0 ? [] : args.splice(at, 2)
const out = given ?? OUT
const ids = args.filter((each) => !each.startsWith('--'))
const unknown = ids.filter((id) => !ELEMENTS.some((element) => element.id === id))
if (args.includes('--help')) console.log(HELP)
else if (unknown.length > 0) {
  console.error(`Unknown element: ${unknown.join(', ')}. See pnpm catalog:shoot --list.`)
  process.exitCode = 2
} else {
  const commit = currentCommit()
  const isDone = (id: string) => {
    const result = readResult(out, id)
    return result?.commit === commit && result.errors.length === 0
  }
  const chosen = ELEMENTS.filter(({ id }) => ids.length === 0 || ids.includes(id))
  const elements = args.includes('--missing') ? chosen.filter(({ id }) => !isDone(id)) : chosen
  if (args.includes('--list')) for (const { id, name, room } of chosen) console.log(`${id.padEnd(28)} ${room.padEnd(6)} ${name}`)
  else {
    if (elements.length < chosen.length) console.log(`${String(chosen.length - elements.length)} elements have complete pictures of ${commit}.`)
    const failed = elements.length > 0 ? await shoot(elements, out) : []
    if (failed.length > 0) console.error(`FAILED: ${failed.join(', ')}`)
    process.exitCode = failed.length > 0 ? 1 : 0
  }
}
