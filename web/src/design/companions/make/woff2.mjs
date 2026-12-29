// A WOFF2 file without the transform of the outlines: a header, the list of the tables, and all tables in one Brotli stream.
/* global Buffer */
import { brotliCompressSync, constants } from 'node:zlib'

/** The tags with a number in the format. A table with another tag has 63 and its tag. The spaces belong to the tags. */
export const TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp',
  'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL',
  'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx',
  'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill',
]
export const OTHER_TAG = 63
/** The outlines have a transform unless these bits say no. */
const NO_TRANSFORM = 0xc0

function toBase128(number) {
  const bytes = [number & 127]
  for (let rest = number >>> 7; rest; rest >>>= 7) bytes.unshift((rest & 127) | 128)
  return Buffer.from(bytes)
}

export function toWoff2(font) {
  const count = font.readUInt16BE(4)
  const directory = []
  const contents = []
  let size = 12 + count * 16
  for (let index = 0; index < count; index++) {
    const at = 12 + index * 16
    const tag = font.toString('latin1', at, at + 4)
    const start = font.readUInt32BE(at + 8)
    const length = font.readUInt32BE(at + 12)
    const known = TAGS.indexOf(tag)
    directory.push(Buffer.from([(known < 0 ? OTHER_TAG : known) | (tag === 'glyf' || tag === 'loca' ? NO_TRANSFORM : 0)]))
    if (known < 0) directory.push(Buffer.from(tag, 'latin1'))
    directory.push(toBase128(length))
    contents.push(font.subarray(start, start + length))
    size += (length + 3) & ~3
  }
  const list = Buffer.concat(directory)
  const content = Buffer.concat(contents)
  const packed = brotliCompressSync(content, {
    params: {
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT,
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_SIZE_HINT]: content.length,
    },
  })
  const end = 48 + list.length + packed.length
  const total = (end + 3) & ~3
  const header = Buffer.alloc(48)
  header.write('wOF2', 'latin1')
  font.copy(header, 4, 0, 4)
  header.writeUInt32BE(total, 8)
  header.writeUInt16BE(count, 12)
  header.writeUInt32BE(size, 16)
  header.writeUInt32BE(packed.length, 20)
  return Buffer.concat([header, list, packed, Buffer.alloc(total - end)])
}
