// Makes the strokes of a TrueType font thinner: each point goes to the side of the ink by some units.
/* global Buffer, process */
import { readFileSync, writeFileSync } from 'node:fs'
export function thin(ttf, by) {
  const count = ttf.readUInt16BE(4); const tables = new Map()
  for (let i = 0; i < count; i++) { const at = 12 + i * 16; tables.set(ttf.toString('latin1', at, at + 4), Buffer.from(ttf.subarray(ttf.readUInt32BE(at + 8), ttf.readUInt32BE(at + 8) + ttf.readUInt32BE(at + 12)))) }
  const [glyf, loca, head, maxp] = ['glyf', 'loca', 'head', 'maxp'].map((t) => tables.get(t))
  const isLong = head.readInt16BE(50) === 1; const glyphs = maxp.readUInt16BE(4); const place = (i) => isLong ? loca.readUInt32BE(i * 4) : loca.readUInt16BE(i * 2) * 2
  const out = []; const starts = [0]; let total = 0
  for (let g = 0; g < glyphs; g++) {
    const data = glyf.subarray(place(g), place(g + 1)); const made = data.length === 0 || data.readInt16BE(0) < 0 ? data : change(data, by)
    const padded = Buffer.concat([made, Buffer.alloc((4 - (made.length % 4)) % 4)]); out.push(padded); starts.push((total += padded.length))
  }
  const places = Buffer.alloc(starts.length * 4); starts.forEach((s, i) => places.writeUInt32BE(s, i * 4)); head.writeInt16BE(1, 50)
  tables.set('glyf', Buffer.concat(out)); tables.set('loca', places); return join(ttf.readUInt32BE(0), tables)
}
function change(data, by) {
  const contours = data.readInt16BE(0); let at = 10; const ends = []; for (let i = 0; i < contours; i++, at += 2) ends.push(data.readUInt16BE(at))
  at += 2 + data.readUInt16BE(at); const points = (ends.at(-1) ?? -1) + 1; const flags = []
  while (flags.length < points) { const f = data[at++]; let n = 1; if (f & 8) n += data[at++]; while (n--) flags.push(f) }
  const read = (short, same) => { let v = 0; return flags.map((f) => { if (f & short) v += f & same ? data[at++] : -data[at++]; else if (!(f & same)) { v += data.readInt16BE(at); at += 2 } return v }) }
  const xs = read(2, 16); const ys = read(4, 32); const nx = [...xs]; const ny = [...ys]; let first = 0
  for (const last of ends) { const n = last - first + 1
    if (n > 2) for (let i = 0; i < n; i++) { const a = first + ((i + n - 1) % n), b = first + i, c = first + ((i + 1) % n)
      const unit = (p, q) => { const l = Math.hypot(xs[q] - xs[p], ys[q] - ys[p]) || 1; return [(xs[q] - xs[p]) / l, (ys[q] - ys[p]) / l] }
      const [ux, uy] = unit(a, b), [vx, vy] = unit(b, c); let [tx, ty] = [ux + vx, uy + vy]; const l = Math.hypot(tx, ty); if (l < 0.3) continue
      const grow = Math.min(1.5, 2 / l); nx[b] = Math.round(xs[b] + (ty / l) * by * grow); ny[b] = Math.round(ys[b] - (tx / l) * by * grow) }
    first = last + 1 }
  const headPart = Buffer.alloc(10 + contours * 2 + 2); headPart.writeInt16BE(contours, 0)
  ;[Math.min(...nx), Math.min(...ny), Math.max(...nx), Math.max(...ny)].forEach((v, i) => headPart.writeInt16BE(v, 2 + i * 2)); ends.forEach((e, i) => headPart.writeUInt16BE(e, 10 + i * 2))
  const fl = [], xb = [], yb = []; let px = 0, py = 0
  const put = (d, short, same, bytes) => { if (d === 0) return same; if (Math.abs(d) < 256) { bytes.push(Math.abs(d)); return short | (d > 0 ? same : 0) } bytes.push((d >> 8) & 255, d & 255); return 0 }
  for (let i = 0; i < points; i++) { fl.push((flags[i] & 1) | put(nx[i] - px, 2, 16, xb) | put(ny[i] - py, 4, 32, yb)); px = nx[i]; py = ny[i] }
  return Buffer.concat([headPart, Buffer.from(fl), Buffer.from(xb), Buffer.from(yb)])
}
function join(version, tables) {
  const list = [...tables].sort(([a], [b]) => (a < b ? -1 : 1)); const n = list.length; const head = Buffer.alloc(12 + n * 16); head.writeUInt32BE(version, 0); head.writeUInt16BE(n, 4)
  const p = 2 ** Math.floor(Math.log2(n)); head.writeUInt16BE(p * 16, 6); head.writeUInt16BE(Math.log2(p), 8); head.writeUInt16BE((n - p) * 16, 10)
  const sum = (b) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + b.readUInt32BE(i)) >>> 0; return s }; const parts = [head]; let at = head.length
  list.forEach(([tag, data], i) => { const d = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]); if (tag === 'head') d.writeUInt32BE(0, 8); const o = 12 + i * 16; head.write(tag, o, 'latin1'); head.writeUInt32BE(sum(d), o + 4); head.writeUInt32BE(at, o + 8); head.writeUInt32BE(data.length, o + 12); parts.push(d); at += d.length })
  const all = Buffer.concat(parts); const headAt = head.readUInt32BE(12 + list.findIndex(([t]) => t === 'head') * 16 + 8); all.writeUInt32BE((0xb1b0afba - sum(all)) >>> 0, headAt + 8); return all
}
if (process.argv[1].endsWith("thin.mjs") && process.argv[4]) writeFileSync(process.argv[4], thin(readFileSync(process.argv[2]), Number(process.argv[3])))
