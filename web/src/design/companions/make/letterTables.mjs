// Makes the tables with the sizes of the letters from the font files: `node src/design/companions/make/letterTables.mjs`. It needs HarfBuzz (`hb-shape`, `hb-subset`).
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
/** The font files that the tables come from. The app doesn't load this list: only the test compares it. */
const SOURCES = new URL('letterTables.sources.json', import.meta.url)

const LATIN = [[0x20, 0x7e], [0xa0, 0xff], [0x131, 0x131], [0x152, 0x153], [0x2010, 0x2026], [0x2039, 0x203a], [0x20ac, 0x20ac], [0x2122, 0x2122]]
const LATIN_EXT = [[0x100, 0x130], [0x132, 0x151], [0x154, 0x17f], [0x218, 0x21b], [0x1e80, 0x1e85], [0x1e9e, 0x1e9e], [0x1ef2, 0x1ef3]]
const CYRILLIC = [[0x400, 0x45f], [0x490, 0x491], [0x4b0, 0x4b1], [0x2116, 0x2116]]
const GREEK = [[0x384, 0x38a], [0x38c, 0x38c], [0x38e, 0x3a1], [0x3a3, 0x3ce]]

const PACKAGES = '@fontsource-variable'
const latin = (name) => [
  { file: `${PACKAGES}/${name}/files/${name}-latin-wght-normal.woff2`, script: 'latn', ranges: LATIN },
  { file: `${PACKAGES}/${name}/files/${name}-latin-ext-wght-normal.woff2`, script: 'latn', ranges: LATIN_EXT },
]
const cyrillic = (name) => ({ file: `${PACKAGES}/${name}/files/${name}-cyrillic-wght-normal.woff2`, script: 'cyrl', ranges: CYRILLIC })
const greek = (name) => ({ file: `${PACKAGES}/${name}/files/${name}-greek-wght-normal.woff2`, script: 'grek', ranges: GREEK })

/** The files of each family, as in the style sheets of the packages and in `companions.css`. The letters are inside the `unicode-range` of the file. */
const OSWALD = [...latin('oswald'), cyrillic('oswald'), greek('roboto-condensed')]
const JOSEFIN = [...latin('josefin-sans'), cyrillic('raleway'), greek('commissioner')]

/** The weight is the one of the drawn text. Only the lines on the cans and the cases need the heights of the letters. */
const TABLES = [
  { path: 'src/world/films/bandLetters.json', weight: 700, hasHeights: true, fonts: { 'Oswald Variable': OSWALD, 'Josefin Sans Variable': JOSEFIN } },
  {
    path: 'src/world/books/bookLetters.json', weight: 600, hasHeights: false, fonts: {
      'EB Garamond Variable': [...latin('eb-garamond'), cyrillic('eb-garamond'), greek('eb-garamond')],
      'Playfair Display Variable': [...latin('playfair-display'), cyrillic('playfair-display'), { file: '@fontsource/gfs-didot/files/gfs-didot-greek-400-normal.woff2', script: 'grek', ranges: GREEK }],
      'Oswald Variable': OSWALD,
      'Josefin Sans Variable': JOSEFIN,
    },
  },
]
const readFont = (file) => readFileSync(new URL(`node_modules/${file}`, WEB))

/** @returns the font files with their hashes */
export const sourcesOf = () => Object.fromEntries(TABLES.flatMap(({ fonts }) => Object.values(fonts).flat()).map(({ file }) => [file, createHash('sha256').update(readFont(file)).digest('hex')]))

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

function heightsOf(glyphs, found) {
  const reaches = found.map(({ own }) => own.flatMap(({ index }) => reachOf(glyphs, index)))
  return {
    up: pack(reaches.map((heights) => Math.round(Math.max(0, ...heights)))),
    down: pack(reaches.map((heights) => Math.round(Math.max(0, ...heights.map((height) => -height))))),
  }
}

function measureFile(scratch, { file, script, ranges }, { weight, hasHeights }) {
  const [whole, bold] = ['whole.ttf', 'bold.ttf'].map((name) => join(scratch, name))
  writeFileSync(whole, writeTables(fromWoff2(readFont(file))))
  // A font with one weight has no axis.
  const instance = readTables(readFileSync(whole)).has('fvar') ? [`--instance=wght=${weight}`] : []
  execFileSync('hb-subset', [whole, '--unicodes=*', ...instance, '--no-hinting', '-o', bold])
  const tables = readTables(readFileSync(bold))
  const wanted = ranges.flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, index) => String.fromCodePoint(first + index)))
  const found = shape(scratch, bold, script, wanted).map((own, index) => ({ letter: wanted[index], own })).filter(({ own }) => own.every(({ index }) => index !== 0))
  const letters = found.map(({ letter }) => letter)
  const widths = found.map(({ own }) => sum(own.map(({ advance }) => advance)))
  // The two letters of a pair can be nearer to each other than their widths say.
  const pairs = shape(scratch, bold, script, letters.flatMap((first) => letters.map((second) => first + second)))
  const nearer = letters.map((_, first) => letters.map((_, second) => sum(pairs[first * letters.length + second].map(({ advance }) => advance)) - widths[first] - widths[second]))
  const first = group(nearer)
  const second = group(letters.map((_, index) => first.rows.map((row) => row[index])))
  return {
    em: tables.get('head').readUInt16BE(18),
    letters: letters.join(''),
    widths: pack(widths),
    ...(hasHeights ? heightsOf(readGlyphs(tables), found) : {}),
    first: pack(first.groups),
    second: pack(second.groups),
    pairs: first.rows.map((_, row) => pack(second.rows.map((column) => column[row]))),
  }
}

/** @returns the text of each table, by its path in `web/` */
export function makeTables() {
  const scratch = mkdtempSync(join(tmpdir(), 'letter-tables-'))
  return Object.fromEntries(TABLES.map((table) => {
    const fonts = Object.entries(table.fonts).map(([family, files]) => [family, files.map((file) => measureFile(scratch, file, table))])
    return [table.path, `${JSON.stringify(Object.fromEntries(fonts), null, 1)}\n`]
  }))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [path, table] of Object.entries(makeTables())) {
    writeFileSync(new URL(path, WEB), table)
    console.log(path, table.length)
  }
  writeFileSync(SOURCES, `${JSON.stringify(sourcesOf(), null, 2)}\n`)
}
