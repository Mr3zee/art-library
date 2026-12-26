// A WOFF2 file without the transform of the outlines: a header, the list of the tables, and all tables in one Brotli stream.
/* global Buffer, console, process */
import { readFileSync, writeFileSync } from 'node:fs'
import { brotliCompressSync, constants } from 'node:zlib'
const TAGS = 'cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill'.match(/.{4}(?: |$)/g).map((t) => t.slice(0, 4))
const base128 = (n) => { const out = [n & 127]; for (n >>>= 7; n; n >>>= 7) out.unshift((n & 127) | 128); return Buffer.from(out) }
export function toWoff2(ttf) {
  const count = ttf.readUInt16BE(4); const list = []; const data = []; let sfnt = 12 + count * 16
  const tables = Array.from({ length: count }, (_, i) => { const at = 12 + i * 16; return { tag: ttf.toString('latin1', at, at + 4), start: ttf.readUInt32BE(at + 8), length: ttf.readUInt32BE(at + 12) } })
  for (const { tag, start, length } of tables) {
    const known = TAGS.indexOf(tag); const isOutline = tag === 'glyf' || tag === 'loca'
    list.push(Buffer.from([(known < 0 ? 63 : known) | (isOutline ? 0xc0 : 0)]), ...(known < 0 ? [Buffer.from(tag, 'latin1')] : []), base128(length))
    data.push(ttf.subarray(start, start + length)); sfnt += (length + 3) & ~3
  }
  const raw = Buffer.concat(data); const directory = Buffer.concat(list)
  const packed = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT, [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
  const size = 48 + directory.length + packed.length; const total = (size + 3) & ~3
  const head = Buffer.alloc(48); head.write('wOF2', 'latin1'); ttf.copy(head, 4, 0, 4); head.writeUInt32BE(total, 8); head.writeUInt16BE(count, 12); head.writeUInt32BE(sfnt, 16); head.writeUInt32BE(packed.length, 20)
  return Buffer.concat([head, directory, packed, Buffer.alloc(total - size)])
}
if (process.argv[1].endsWith("woff2.mjs") && process.argv[3]) { const out = toWoff2(readFileSync(process.argv[2])); writeFileSync(process.argv[3], out); console.log(process.argv[3], out.length) }
