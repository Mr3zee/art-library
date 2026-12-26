// node companion.mjs in.ttf out.woff2 <thinner by, units> <scale>
/* global Buffer, console, process */
import { readFileSync, writeFileSync } from 'node:fs'
import { thin } from './thin.mjs'
import { toWoff2 } from './woff2.mjs'
const [from, to, by, scale] = process.argv.slice(2); const ttf = Buffer.from(readFileSync(from))
for (let i = 0; i < ttf.readUInt16BE(4); i++) { const at = 12 + i * 16; if (ttf.toString('latin1', at, at + 4) === 'head') { const units = ttf.readUInt32BE(at + 8) + 18; ttf.writeUInt16BE(Math.round(ttf.readUInt16BE(units) / Number(scale)), units) } }
const out = toWoff2(thin(ttf, Number(by))); writeFileSync(to, out); console.log(to, out.length)
