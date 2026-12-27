/* global Buffer */

/** @returns the tables of a TrueType font by their tag */
export function readTables(font) {
  const count = font.readUInt16BE(4)
  const tables = new Map()
  for (let index = 0; index < count; index++) {
    const at = 12 + index * 16
    const start = font.readUInt32BE(at + 8)
    tables.set(font.toString('latin1', at, at + 4), Buffer.from(font.subarray(start, start + font.readUInt32BE(at + 12))))
  }
  return tables
}

const padded = (data) => Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)])

function sumOf(data) {
  let sum = 0
  for (let at = 0; at < data.length; at += 4) sum = (sum + data.readUInt32BE(at)) >>> 0
  return sum
}

/** Writes a TrueType font with its directory and its checksums. */
export function writeTables(tables) {
  const list = [...tables].sort(([one], [other]) => (one < other ? -1 : 1))
  const directory = Buffer.alloc(12 + list.length * 16)
  const power = Math.floor(Math.log2(list.length))
  directory.writeUInt32BE(0x00010000, 0)
  directory.writeUInt16BE(list.length, 4)
  directory.writeUInt16BE(2 ** power * 16, 6)
  directory.writeUInt16BE(power, 8)
  directory.writeUInt16BE((list.length - 2 ** power) * 16, 10)
  const parts = [directory]
  let at = directory.length
  let head = 0
  for (const [index, [tag, content]] of list.entries()) {
    const data = padded(content)
    if (tag === 'head') {
      head = at
      data.writeUInt32BE(0, 8)
    }
    const entry = 12 + index * 16
    directory.write(tag, entry, 'latin1')
    directory.writeUInt32BE(sumOf(data), entry + 4)
    directory.writeUInt32BE(at, entry + 8)
    directory.writeUInt32BE(content.length, entry + 12)
    parts.push(data)
    at += data.length
  }
  const font = Buffer.concat(parts)
  font.writeUInt32BE((0xb1b0afba - sumOf(font)) >>> 0, head + 8)
  return font
}

/** @returns the outline of each glyph as the bytes of the table `glyf` */
export function readGlyphs(tables) {
  const loca = tables.get('loca')
  const isLong = tables.get('head').readInt16BE(50) === 1
  const placeOf = (index) => (isLong ? loca.readUInt32BE(index * 4) : loca.readUInt16BE(index * 2) * 2)
  return Array.from({ length: tables.get('maxp').readUInt16BE(4) }, (_, index) => tables.get('glyf').subarray(placeOf(index), placeOf(index + 1)))
}

export function writeGlyphs(tables, glyphs) {
  const outlines = glyphs.map(padded)
  const loca = Buffer.alloc((glyphs.length + 1) * 4)
  let at = 0
  for (const [index, { length }] of outlines.entries()) loca.writeUInt32BE((at += length), (index + 1) * 4)
  tables.get('head').writeInt16BE(1, 50)
  tables.set('glyf', Buffer.concat(outlines))
  tables.set('loca', loca)
}

/** @returns the advance and the left side of each glyph */
export function readWidths(tables) {
  const hmtx = tables.get('hmtx')
  const known = tables.get('hhea').readUInt16BE(34)
  return Array.from({ length: tables.get('maxp').readUInt16BE(4) }, (_, index) => ({
    advance: hmtx.readUInt16BE(Math.min(index, known - 1) * 4),
    left: hmtx.readInt16BE(index < known ? index * 4 + 2 : known * 4 + (index - known) * 2),
  }))
}

export function writeWidths(tables, widths) {
  const hmtx = Buffer.alloc(widths.length * 4)
  for (const [index, { advance, left }] of widths.entries()) {
    hmtx.writeUInt16BE(advance, index * 4)
    hmtx.writeInt16BE(left, index * 4 + 2)
  }
  tables.set('hmtx', hmtx)
  tables.get('hhea').writeUInt16BE(Math.max(...widths.map(({ advance }) => advance)), 10)
  tables.get('hhea').writeUInt16BE(widths.length, 34)
  // The letters don't all have the same width anymore.
  tables.get('post').writeUInt32BE(0, 12)
}

const ON_CURVE = 1
const X = { short: 2, same: 16 }
const Y = { short: 4, same: 32 }
const REPEAT = 8

/** An empty glyph and one that is made of other glyphs have no outline of their own. */
export const hasOutline = (glyph) => glyph.length > 0 && glyph.readInt16BE(0) >= 0

/** @returns the points of an outline. `ends` has the index of the last point of each contour. */
export function readOutline(glyph) {
  const contours = glyph.readInt16BE(0)
  const ends = Array.from({ length: contours }, (_, index) => glyph.readUInt16BE(10 + index * 2))
  let at = 10 + contours * 2
  at += 2 + glyph.readUInt16BE(at)
  const count = (ends.at(-1) ?? -1) + 1
  const flags = []
  while (flags.length < count) {
    const flag = glyph[at++]
    const times = flag & REPEAT ? glyph[at++] + 1 : 1
    for (let index = 0; index < times; index++) flags.push(flag)
  }
  const readAxis = ({ short, same }) => {
    let value = 0
    return flags.map((flag) => {
      if (flag & short) value += flag & same ? glyph[at++] : -glyph[at++]
      else if (!(flag & same)) {
        value += glyph.readInt16BE(at)
        at += 2
      }
      return value
    })
  }
  const xs = readAxis(X)
  const ys = readAxis(Y)
  return { ends, points: flags.map((flag, index) => ({ x: xs[index], y: ys[index], isOnCurve: (flag & ON_CURVE) !== 0 })) }
}

export function writeOutline({ ends, points }) {
  const xs = points.map(({ x }) => Math.round(x))
  const ys = points.map(({ y }) => Math.round(y))
  const start = Buffer.alloc(10 + ends.length * 2 + 2)
  start.writeInt16BE(ends.length, 0)
  for (const [index, value] of [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].entries()) start.writeInt16BE(value, 2 + index * 2)
  for (const [index, end] of ends.entries()) start.writeUInt16BE(end, 10 + index * 2)
  const flags = points.map(({ isOnCurve }) => (isOnCurve ? ON_CURVE : 0))
  const writeAxis = (values, { short, same }) => {
    const bytes = []
    for (const [index, value] of values.entries()) {
      const step = value - (values[index - 1] ?? 0)
      if (step === 0) flags[index] |= same
      else if (Math.abs(step) < 256) {
        flags[index] |= short | (step > 0 ? same : 0)
        bytes.push(Math.abs(step))
      } else bytes.push((step >> 8) & 255, step & 255)
    }
    return Buffer.from(bytes)
  }
  const across = writeAxis(xs, X)
  const up = writeAxis(ys, Y)
  return Buffer.concat([start, Buffer.from(flags), across, up])
}
