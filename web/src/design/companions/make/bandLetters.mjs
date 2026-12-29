// Makes the table of the letters on the film cans from the font files: `node src/design/companions/make/bandLetters.mjs`. It needs HarfBuzz (`hb-shape`, `hb-subset`).
/* global console, process, URL */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fromWoff2 } from './fromWoff2.mjs'
import { hasOutline, readGlyphs, readOutline, readTables, writeTables } from './sfnt.mjs'

const WEB = new URL('../../../../', import.meta.url)
const TABLE = new URL('src/world/films/bandLetters.json', WEB)
/** The font files that the table comes from. The app doesn't load this list: only the test compares it. */
const SOURCES = new URL('src/world/films/bandLetters.sources.json', WEB)

/** The titles on the cans have this weight, see `lettersOf` in `paintBand.ts`. */
const WEIGHT = 700

const LATIN = [[0x20, 0x7e], [0xa0, 0xff], [0x131, 0x131], [0x152, 0x153], [0x2010, 0x2026], [0x2039, 0x203a], [0x20ac, 0x20ac], [0x2122, 0x2122]]
const LATIN_EXT = [[0x100, 0x130], [0x132, 0x151], [0x154, 0x17f], [0x218, 0x21b], [0x1e80, 0x1e85], [0x1e9e, 0x1e9e], [0x1ef2, 0x1ef3]]
const CYRILLIC = [[0x400, 0x45f], [0x490, 0x491], [0x4b0, 0x4b1], [0x2116, 0x2116]]
const GREEK = [[0x384, 0x38a], [0x38c, 0x38c], [0x38e, 0x3a1], [0x3a3, 0x3ce]]

/** The files of each family, as in the style sheets of the packages and in `companions.css`. The letters are inside the `unicode-range` of the file. */
const FONTS = {
  'Oswald Variable': [
    { file: 'oswald/files/oswald-latin-wght-normal.woff2', script: 'latn', ranges: LATIN },
    { file: 'oswald/files/oswald-latin-ext-wght-normal.woff2', script: 'latn', ranges: LATIN_EXT },
    { file: 'oswald/files/oswald-cyrillic-wght-normal.woff2', script: 'cyrl', ranges: CYRILLIC },
    { file: 'roboto-condensed/files/roboto-condensed-greek-wght-normal.woff2', script: 'grek', ranges: GREEK },
  ],
  'Josefin Sans Variable': [
    { file: 'josefin-sans/files/josefin-sans-latin-wght-normal.woff2', script: 'latn', ranges: LATIN },
    { file: 'josefin-sans/files/josefin-sans-latin-ext-wght-normal.woff2', script: 'latn', ranges: LATIN_EXT },
    { file: 'raleway/files/raleway-cyrillic-wght-normal.woff2', script: 'cyrl', ranges: CYRILLIC },
    { file: 'commissioner/files/commissioner-greek-wght-normal.woff2', script: 'grek', ranges: GREEK },
  ],
}
const readFont = (file) => readFileSync(new URL(`node_modules/@fontsource-variable/${file}`, WEB))

/** @returns the font files with their hashes */
export const sourcesOf = () => Object.fromEntries(Object.values(FONTS).flat().map(({ file }) => [file, createHash('sha256').update(readFont(file)).digest('hex')]))

const sum = (values) => values.reduce((total, value) => total + value, 0)

/** @returns the glyphs of each text with their advances */
function shape(scratch, font, script, texts) {
  const list = join(scratch, 'texts.txt')
  writeFileSync(list, `${texts.join('\n')}\n`)
  const lines = execFileSync('hb-shape', ['--no-glyph-names', '--no-clusters', `--script=${script}`, `--text-file=${list}`, font], { encoding: 'utf8', maxBuffer: 2 ** 28 }).trimEnd().split('\n')
  return lines.map((line) => line.slice(1, -1).split('|').map((glyph) => {
    const [, index, advance] = /^(\d+)(?:@-?\d+,-?\d+)?\+(-?\d+)/.exec(glyph) ?? []
    return { index: Number(index), advance: Number(advance) }
  }))
}

/** The highest and the lowest place of a curve with one control point between two places. */
function edgesOfCurve(from, control, to) {
  const bend = from - 2 * control + to
  const share = bend === 0 ? 0 : (from - control) / bend
  return share > 0 && share < 1 ? [from, to, (1 - share) ** 2 * from + 2 * share * (1 - share) * control + share ** 2 * to] : [from, to]
}

const PART = { isWide: 1, hasPlace: 2, isScaled: 8 | 64 | 128, more: 32 }

/** @returns the heights that the outline of a glyph reaches */
function reachOf(glyphs, index) {
  const glyph = glyphs[index]
  if (glyph.length === 0) return []
  const heights = []
  if (!hasOutline(glyph)) {
    // A letter with an accent is made of two other glyphs.
    for (let at = 10, flags = PART.more; flags & PART.more;) {
      flags = glyph.readUInt16BE(at)
      if (!(flags & PART.hasPlace) || flags & PART.isScaled) throw new Error(`The glyph ${index} has a part that this tool doesn't know.`)
      const up = flags & PART.isWide ? glyph.readInt16BE(at + 6) : glyph.readInt8(at + 5)
      heights.push(...reachOf(glyphs, glyph.readUInt16BE(at + 2)).map((height) => height + up))
      at += flags & PART.isWide ? 8 : 6
    }
    return heights
  }
  const { ends, points } = readOutline(glyph)
  ends.forEach((end, contour) => {
    const own = points.slice(contour === 0 ? 0 : ends[contour - 1] + 1, end + 1)
    own.forEach((point, place) => {
      if (point.isOnCurve) {
        heights.push(point.y)
        return
      }
      // Between two control points, the curve goes through the middle.
      const [from, to] = [own.at(place - 1), own[(place + 1) % own.length]].map((next) => (next.isOnCurve ? next.y : (next.y + point.y) / 2))
      heights.push(...edgesOfCurve(from, point.y, to))
    })
  })
  return heights
}

/** Gives equal rows one number. */
function group(rows) {
  const known = new Map()
  const groups = rows.map((row) => {
    const key = row.join()
    if (!known.has(key)) known.set(key, { number: known.size, row })
    return known.get(key).number
  })
  return { groups, rows: [...known.values()].map(({ row }) => row) }
}

/** Writes a list of numbers. `5*3` is three times the number 5. */
function pack(values) {
  const runs = []
  for (const value of values) {
    if (runs.at(-1)?.value === value) runs.at(-1).count++
    else runs.push({ value, count: 1 })
  }
  return runs.map(({ value, count }) => (count > 1 ? `${value}*${count}` : String(value))).join(' ')
}

function measureFile(scratch, { file, script, ranges }) {
  const [whole, bold] = ['whole.ttf', 'bold.ttf'].map((name) => join(scratch, name))
  writeFileSync(whole, writeTables(fromWoff2(readFont(file))))
  execFileSync('hb-subset', [whole, '--unicodes=*', `--instance=wght=${WEIGHT}`, '--no-hinting', '-o', bold])
  const tables = readTables(readFileSync(bold))
  const glyphs = readGlyphs(tables)
  const wanted = ranges.flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, index) => String.fromCodePoint(first + index)))
  const found = shape(scratch, bold, script, wanted).map((own, index) => ({ letter: wanted[index], own })).filter(({ own }) => own.every(({ index }) => index !== 0))
  const letters = found.map(({ letter }) => letter)
  const widths = found.map(({ own }) => sum(own.map(({ advance }) => advance)))
  const reaches = found.map(({ own }) => own.flatMap(({ index }) => reachOf(glyphs, index)))
  // The two letters of a pair can be nearer to each other than their widths say.
  const pairs = shape(scratch, bold, script, letters.flatMap((first) => letters.map((second) => first + second)))
  const nearer = letters.map((_, first) => letters.map((_, second) => sum(pairs[first * letters.length + second].map(({ advance }) => advance)) - widths[first] - widths[second]))
  const first = group(nearer)
  const second = group(letters.map((_, index) => first.rows.map((row) => row[index])))
  return {
    em: tables.get('head').readUInt16BE(18),
    letters: letters.join(''),
    widths: pack(widths),
    up: pack(reaches.map((heights) => Math.round(Math.max(0, ...heights)))),
    down: pack(reaches.map((heights) => Math.round(Math.max(0, ...heights.map((height) => -height))))),
    first: pack(first.groups),
    second: pack(second.groups),
    pairs: first.rows.map((_, row) => pack(second.rows.map((column) => column[row]))),
  }
}

/** @returns the text of the table */
export function makeTable() {
  const scratch = mkdtempSync(join(tmpdir(), 'band-letters-'))
  return `${JSON.stringify(Object.fromEntries(Object.entries(FONTS).map(([family, files]) => [family, files.map((file) => measureFile(scratch, file))])), null, 1)}\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const table = makeTable()
  writeFileSync(TABLE, table)
  writeFileSync(SOURCES, `${JSON.stringify(sourcesOf(), null, 2)}\n`)
  console.log('bandLetters.json', table.length)
}
