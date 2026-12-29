// Reads a WOFF2 file: the opposite of `woff2.mjs`, also with the transform of the outlines that the files of the npm packages have.
/* global Buffer */
import { brotliDecompressSync } from 'node:zlib'
import { writeGlyphs, writeOutline } from './sfnt.mjs'
import { OTHER_TAG, TAGS } from './woff2.mjs'

/** Reads the numbers of a part of the file one after the other. */
class Stream {
  constructor(data) { this.data = data; this.at = 0 }
  byte() { return this.data.readUInt8(this.at++) }
  word() { this.at += 2; return this.data.readUInt16BE(this.at - 2) }
  short() { this.at += 2; return this.data.readInt16BE(this.at - 2) }
  long() { this.at += 4; return this.data.readUInt32BE(this.at - 4) }
  take(length) { this.at += length; return this.data.subarray(this.at - length, this.at) }
  base128() {
    let value = 0
    for (;;) {
      const byte = this.byte()
      value = value * 128 + (byte & 127)
      if (byte < 128) return value
    }
  }
  /** A number that has one byte when it is small. */
  short255() {
    const code = this.byte()
    if (code === 253) return this.word()
    if (code === 255) return this.byte() + 253
    if (code === 254) return this.byte() + 506
    return code
  }
}

/** The step to the next point: the flag says how many bytes it has. */
function readStep(flag, glyph) {
  const signed = (bit, value) => (flag & bit ? value : -value)
  const b0 = glyph.byte()
  if (flag < 10) return [0, signed(1, ((flag & 14) << 7) + b0)]
  if (flag < 20) return [signed(1, (((flag - 10) & 14) << 7) + b0), 0]
  if (flag < 84) return [signed(1, 1 + ((flag - 20) & 48) + (b0 >> 4)), signed(2, 1 + (((flag - 20) & 12) << 2) + (b0 & 15))]
  const b1 = glyph.byte()
  if (flag < 120) return [signed(1, 1 + (Math.floor((flag - 84) / 12) << 8) + b0), signed(2, 1 + ((((flag - 84) % 12) >> 2) << 8) + b1)]
  const b2 = glyph.byte()
  if (flag < 124) return [signed(1, (b0 << 4) + (b1 >> 4)), signed(2, ((b1 & 15) << 8) + b2)]
  return [signed(1, (b0 << 8) + b1), signed(2, (b2 << 8) + glyph.byte())]
}

const MORE = 32
const HAS_INSTRUCTIONS = 256

/** @returns the bytes of a glyph that is made of other glyphs, without its instructions */
function readParts(composite) {
  const start = composite.at
  let flags
  let hasInstructions = false
  do {
    flags = composite.word()
    composite.at += 2 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 64 ? 4 : flags & 128 ? 8 : 0)
    hasInstructions ||= (flags & HAS_INSTRUCTIONS) !== 0
  } while (flags & MORE)
  return { parts: composite.data.subarray(start, composite.at), hasInstructions }
}

/** @returns the bytes of each glyph as in the table `glyf` */
function readGlyf(data) {
  const head = new Stream(data)
  head.at = 4
  const count = head.word()
  head.word()
  const sizes = Array.from({ length: 7 }, () => head.long())
  const [contours, points, flags, glyph, composite, boxes] = sizes.map((size) => new Stream(head.take(size)))
  const hasBox = boxes.take(((count + 31) >> 5) << 2)
  return Array.from({ length: count }, (_, index) => {
    const number = contours.short()
    const box = hasBox[index >> 3] & (128 >> (index & 7)) ? boxes.take(8) : null
    if (number === 0) return Buffer.alloc(0)
    if (number < 0) {
      const { parts, hasInstructions } = readParts(composite)
      if (hasInstructions) glyph.short255()
      const bytes = Buffer.concat([Buffer.from([255, 255]), box, parts])
      // The tool leaves the instructions out, because they only move the points of small letters to whole pixels.
      for (let at = 10; ;) {
        const own = bytes.readUInt16BE(at)
        bytes.writeUInt16BE(own & ~HAS_INSTRUCTIONS, at)
        if (!(own & MORE)) return bytes
        at += 4 + (own & 1 ? 4 : 2) + (own & 8 ? 2 : own & 64 ? 4 : own & 128 ? 8 : 0)
      }
    }
    const ends = []
    for (let contour = 0; contour < number; contour++) ends.push((ends.at(-1) ?? -1) + points.short255())
    let [x, y] = [0, 0]
    const outline = Array.from({ length: ends.at(-1) + 1 }, () => {
      const flag = flags.byte()
      const [right, up] = readStep(flag & 127, glyph)
      return { x: (x += right), y: (y += up), isOnCurve: flag < 128 }
    })
    glyph.short255()
    return writeOutline({ ends, points: outline })
  })
}

/** @returns the tables of the font by their tag, as `readTables` does */
export function fromWoff2(file) {
  const count = file.readUInt16BE(12)
  const list = new Stream(file)
  list.at = 48
  const entries = Array.from({ length: count }, () => {
    const flags = list.byte()
    const tag = (flags & 63) === OTHER_TAG ? list.take(4).toString('latin1') : TAGS[flags & 63]
    const length = list.base128()
    const isTransformed = tag === 'glyf' || tag === 'loca' ? flags >> 6 === 0 : flags >> 6 !== 0
    return { tag, isTransformed, length: isTransformed ? list.base128() : length }
  })
  const content = new Stream(brotliDecompressSync(list.take(file.readUInt32BE(20))))
  const tables = new Map()
  let glyphs = null
  for (const { tag, isTransformed, length } of entries) {
    const data = Buffer.from(content.take(length))
    if (tag === 'glyf' && isTransformed) glyphs = readGlyf(data)
    else if (isTransformed && tag !== 'loca') throw new Error(`The table ${tag} has a transform that this tool doesn't know.`)
    tables.set(tag, data)
  }
  if (glyphs) writeGlyphs(tables, glyphs)
  return tables
}
