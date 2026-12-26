// Makes the companion files of Special Elite from TT2020: `node companion.mjs TT2020StyleE-Regular.ttf`. It needs HarfBuzz (`hb-shape`, `hb-subset`).
/* global console, process */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasOutline, readGlyphs, readOutline, readTables, readWidths, writeGlyphs, writeOutline, writeTables, writeWidths } from './sfnt.mjs'
import { toWoff2 } from './woff2.mjs'

/** The same ranges as in `companions.css`. */
const FILES = {
  'tt2020-style-e-cyrillic.woff2': 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116',
  'tt2020-style-e-cyrillic-ext.woff2': 'U+0460-048F,U+0492-04AF,U+04B2-052F,U+20B4',
  'tt2020-style-e-greek.woff2': 'U+0370-03FF',
}

/** TT2020 has nine forms of each letter. The first form of these letters has a gap that looks like a fault when each use of the letter has it. */
const WORN = 'БТЮбэΩ'
/** Special Elite gives more room to M, W, m, and w than to the other letters. TT2020 gives the same room to all letters, so these ones are tight. */
const WIDE = 'ЖМФШЩЫЮжмфшщыю'
const WIDER = 1.14
/** A letter of one stroke has holes at its sides when it gets the room of the other letters. */
const NARROW = 'ιίϊΐ'
const NARROWER = 0.76
/** The strokes get thinner by this number of units on each side. The upright strokes of a wide letter lose what the new width added to them. */
const THINNER = 8
const THINNER_WHEN_WIDE = 13
/** The small Greek letters have no feet, so they are lighter than the other ones. */
const LIGHT = 'αβγδεζηθικλμνξοπρςστυφχψωάέήίόύώϊϋΐΰ'
const THINNER_WHEN_LIGHT = 2
/** TT2020 is smaller than Special Elite. */
const LARGER = 1.1

const source = process.argv[2]
const out = dirname(dirname(fileURLToPath(import.meta.url)))
const scratch = mkdtempSync(join(tmpdir(), 'companion-'))

/** @returns the glyphs of a text */
const shape = (text) => execFileSync('hb-shape', ['--no-positions', '--no-clusters', '--no-glyph-names', source, text], { encoding: 'utf8' }).trim().slice(1, -1).split('|').map(Number)

const tables = readTables(readFileSync(source))
const glyphs = readGlyphs(tables)
const widths = readWidths(tables)

for (const letter of WORN) {
  const [worn, whole] = shape(letter + letter)
  glyphs[worn] = glyphs[whole]
}

const wide = new Set([...WIDE].map((letter) => shape(letter)[0]))
for (const index of wide) {
  const { ends, points } = readOutline(glyphs[index])
  glyphs[index] = writeOutline({ ends, points: points.map((point) => ({ ...point, x: point.x * WIDER })) })
  widths[index].advance = Math.round(widths[index].advance * WIDER)
}

for (const letter of NARROW) {
  const [index] = shape(letter)
  const { ends, points } = readOutline(glyphs[index])
  const { advance } = widths[index]
  widths[index].advance = Math.round(advance * NARROWER)
  const side = (advance - widths[index].advance) / 2
  glyphs[index] = writeOutline({ ends, points: points.map((point) => ({ ...point, x: point.x - side })) })
}

const light = new Set([...LIGHT].map((letter) => shape(letter)[0]))

/** Moves each point to the side of the ink. */
function thin({ ends, points }, across, up) {
  const moved = []
  let first = 0
  for (const last of ends) {
    const count = last - first + 1
    for (let index = 0; index < count; index++) {
      const point = points[first + index]
      const directionTo = (one, other) => {
        const length = Math.hypot(other.x - one.x, other.y - one.y) || 1
        return { x: (other.x - one.x) / length, y: (other.y - one.y) / length }
      }
      const before = directionTo(points[first + ((index + count - 1) % count)], point)
      const after = directionTo(point, points[first + ((index + 1) % count)])
      const x = before.x + after.x
      const y = before.y + after.y
      const length = Math.hypot(x, y)
      // At a sharp corner, no direction is the middle of both sides.
      const share = length < 0.3 ? 0 : Math.min(1.5, 2 / length) / length
      moved.push({ ...point, x: point.x + y * share * across, y: point.y - x * share * up })
    }
    first = last + 1
  }
  return { ends, points: moved }
}

for (const [index, glyph] of glyphs.entries()) {
  const by = light.has(index) ? THINNER_WHEN_LIGHT : THINNER
  if (hasOutline(glyph)) glyphs[index] = writeOutline(thin(readOutline(glyph), wide.has(index) ? THINNER_WHEN_WIDE : by, by))
  if (hasOutline(glyphs[index])) widths[index].left = glyphs[index].readInt16BE(2)
}
writeGlyphs(tables, glyphs)
writeWidths(tables, widths)
const head = tables.get('head')
head.writeUInt16BE(Math.round(head.readUInt16BE(18) / LARGER), 18)

const whole = join(scratch, 'whole.ttf')
writeFileSync(whole, writeTables(tables))
for (const [name, range] of Object.entries(FILES)) {
  const part = join(scratch, `${name}.ttf`)
  execFileSync('hb-subset', [whole, `--unicodes=${range}`, '--layout-features-=calt', '--no-hinting', '--name-IDs=*', '-o', part])
  const file = toWoff2(readFileSync(part))
  writeFileSync(join(out, name), file)
  console.log(name, file.length)
}
