// Sketch code, not product code. The final round: the opened items in front of the reader.
import { BufferAttribute, CatmullRomCurve3, CylinderGeometry, Group, PlaneGeometry, Vector3 } from 'three'
import * as P from './paint.js'
import { CAN, can, reelT, roll, show } from './cans.js'
import { tone } from './cans3.js'
import { plastic, play, sign } from './cases.js'
import { hub3 } from './games3.js'
import { board, gameDisc, inspection, lid, look, manual, metal, near, openCan, opened2, playCard, slip, stampTool } from './open2.js'
import { sheet } from './open.js'
import { cover, FOCUS } from './photo.js'
import { put, slab } from './kit3.js'
import { matter, measured, mesh, solid, statusColor, texture } from './things.js'

const { PEN, RED, INK, FADED, RULE } = P.INKS
/** The strip that hangs out of the reel: the head with the name, the countdown from 8 to 3, two black frames, and the film. */
export function leader(f, points, center, from = 74) {
  const w = 21; const fr = 23; const curve = new CatmullRomCurve3(points.map(([a, b]) => new Vector3(a, b, 0))); const L = curve.getLength(); const N = 200
  const c = P.canvas(L, w, 11, (x) => {
    P.rect(x, 0, 0, L, w, '#17100c'); const lead = 96; P.rect(x, 0, 0, lead, w, statusColor(f.status ?? 'read')); P.text(x, f.title, lead / 2, w / 2 + 0.4, 9, P.F.hand, '#fff8e4', 'center', 700)
    for (let i = 0; i < 6; i++) { const a = lead + 3 + i * fr; x.save(); x.beginPath(); x.rect(a, 3, fr - 1.6, w - 6); x.clip(); P.rect(x, a, 3, fr, w - 6, '#cfc4a8'); const [cx, cy] = [a + (fr - 1.6) / 2, w / 2]; x.fillStyle = 'rgba(40,30,20,.34)'; x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, 20, -Math.PI / 2, -Math.PI / 2 + 1.2 + i * 0.75); x.fill(); x.strokeStyle = '#2a1c14'; x.lineWidth = 0.28; for (const r of [6.6, 5.5]) { x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke() } x.beginPath(); x.moveTo(a, cy); x.lineTo(a + fr, cy); x.moveTo(cx, 0); x.lineTo(cx, w); x.stroke(); P.text(x, String(8 - i), cx, cy + 0.5, 10.4, 'Futura', '#1d130d', 'center', 700); x.restore() }
    const q = cover(f, 1.35, false); for (let a = lead + 3 + 8 * fr; a < L; a += fr) x.drawImage(q, 0, q.height * 0.1, q.width, q.width * 0.72, a, 3, fr - 1.6, w - 6)
    for (let a = 1.4; a < L; a += 3.8) for (const b of [0.7, w - 2.1]) { x.fillStyle = a < lead ? '#5a2010' : '#e9dcc0'; x.beginPath(); x.roundRect(a, b, 1.9, 1.4, 0.4); x.fill() }
  })
  const g = new PlaneGeometry(1, 1, N, 1); const p = g.attributes.position; const uv = g.attributes.uv; const mm = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) { const u = (i % (N + 1)) / N; const s = i > N ? -1 : 1; const q = curve.getPointAt(u); const t = curve.getTangentAt(u); const X = q.x - t.y * s * w / 2; const Y = q.y + t.x * s * w / 2; const r = Math.hypot(q.x - center[0], q.y - center[1]); const z = r > 96 ? Math.max(1, 21 - (r - 96) * 0.16) : 21 - Math.max(0, 1 - (r - from) / 14) * 11.5; p.setXYZ(i, X, Y, z); uv.setXY(i, u, i > N ? 0 : 1); mm[i * 2] = u * L; mm[i * 2 + 1] = s * w / 2 }
  g.setAttribute('mm', new BufferAttribute(mm, 2)); g.computeVertexNormals(); const n = g.attributes.normal; for (let i = 0; i < n.count; i++) if (n.getZ(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i))
  return mesh(g, matter({ map: texture(c), rough: 0.35, relief: 0.4, coat: 0.5, double: true, ...near }))
}
/** One place in the punch card. The ring, the size, and the grid are the same for both states. */
function place(x, a, b, r, seen) {
  x.strokeStyle = '#8a7a5e'; x.lineWidth = r * 0.13; x.beginPath(); x.arc(a, b, r, 0, 7); x.stroke(); if (!seen) return
  const g = x.createRadialGradient(a + r * 0.2, b + r * 0.28, r * 0.1, a, b, r * 0.86); g.addColorStop(0, '#3a1712'); g.addColorStop(0.75, '#2a0f0b'); g.addColorStop(1, '#0c0403'); x.fillStyle = g; x.beginPath(); x.arc(a, b, r * 0.86, 0, 7); x.fill(); x.strokeStyle = 'rgba(255,252,238,.95)'; x.lineWidth = r * 0.12; x.beginPath(); x.arc(a, b, r * 0.88, 0.3, 2.3); x.stroke()
}
/** The punch card of a series: one row for each season, and one column for each episode number. */
export const punch3 = (s, seasons, sub) => (x, w, h) => {
  const max = Math.max(...seasons.map((q) => q.count)); const long = seasons.length > 8; const tail = long ? 56 : 16; const step = Math.min(9.6, (w - 20 - tail) / max); const r = step * 0.36; const top = long ? 25 : 30; const row = Math.min(30, (h - top - 5) / seasons.length); const small = long ? 4 : 5
  P.paper(x, w, h, '#f1e5c6', 6); P.text(x, s.title, w / 2, 8, 6.4, P.F.type, INK, 'center'); P.text(x, sub, w / 2, 14.6, 4, P.F.type, FADED, 'center')
  for (let e = 0; e < max; e++) if (step > 5 || e % 2 === 0) P.text(x, String(e + 1), 18 + (e + 0.5) * step, top - 4, Math.min(3.6, step * 0.52), P.F.type, FADED, 'center'); P.rect(x, 5, top - 1.4, w - 10, 0.4, '#cf7a6c')
  seasons.forEach((q, i) => {
    const y = top + i * row; const m = long ? y + row / 2 : y + Math.min(8.4, row * 0.32); P.text(x, String(i + 1), 11, m + 0.3, long ? 4.6 : 7, P.F.type, INK, 'center'); for (let e = 0; e < q.count; e++) place(x, 18 + (e + 0.5) * step, m, r, e < q.seen)
    const words = [q.date, q.note].filter(Boolean).join(' · '); if (long) P.text(x, q.date ?? '', w - 49, m, small, P.F.hand, PEN, 'left', 600); else P.text(x, words, 19, m + step * 0.5 + 5.6, 5.8, P.F.hand, PEN, 'left', 600)
    if (q.rating) { const R = long ? 3.2 : 4.6; x.save(); x.translate(w - 11, m); x.strokeStyle = RED; x.lineWidth = 0.32; x.beginPath(); x.arc(0, 0, R, 0, 7); x.stroke(); const z = Math.round((q.rating % 1) * 4); if (z) { x.lineWidth = R * 0.32; x.beginPath(); x.arc(0, 0, R, -1.571, -1.571 + (z * Math.PI) / 2); x.stroke() } P.text(x, String(Math.floor(q.rating)), 0, 0.3, R * 1.25, P.F.type, INK, 'center'); x.restore() } if (i < seasons.length - 1) P.rect(x, 6, y + row - 0.2, w - 12, 0.28, RULE)
  })
}
const sticker = (x, a, b, r, n, on) => { x.save(); x.shadowColor = 'rgba(0,0,0,.4)'; x.shadowBlur = 4; P.disc(x, a, b, r, on ? '#e2591b' : '#fbf3dc'); x.restore(); x.strokeStyle = on ? '#fff3dc' : '#8f3324'; x.lineWidth = r * 0.09; x.beginPath(); x.arc(a, b, r * 0.84, 0, 7); x.stroke(); P.text(x, String(n), a, b + r * 0.08, r * (n > 9 ? 1 : 1.25), P.F.type, on ? '#fff8ea' : INK, 'center', 600) }
/** The opened case of a series: the punch card in the lid, the cans of the seasons in the case, and one can out of it. */
function series(g, s, seasons, sub, chosen, cw = 168) {
  const fibre = matter({ color: '#3a2a20', surface: 'leather', rough: 0.7, relief: 1.2, ...near }); const lining = board('#6b2a22', { surface: 'cloth', relief: 1 }); const m = metal('#b9b2a2'); const H = 212; const n = s.n; const t = Math.max(11.4, reelT(n) + 4); const inner = Math.max(n * (t + 0.7) + 5, 34); const W = inner + 14; const L = Math.max(206, cw + 22); const gap = 13; const poster = 190; const all = L + gap + W + gap + poster; let x = -all / 2
  const corners = (a, w, z) => { for (const p of [0, 1]) for (const q of [0, 1]) { put(g, solid(15, 15, 3, m, 2.4), a + p * (w - 14.4) - 0.3, -H / 2 + q * (H - 14.4) - 0.3, z); put(g, new Group(), 0, 0, 0) } }
  const tray = (a, w, deep) => { put(g, solid(w, H, 3, fibre, 1.4), a, -H / 2, 0); put(g, solid(w - 12, H - 12, 0.6, lining, 0), a + 6, -H / 2 + 6, 0.6); for (const [p, q, ww, hh] of [[0, 0, w, 6], [0, H - 6, w, 6], [0, 0, 6, H], [w - 6, 0, 6, H]]) put(g, solid(ww, hh, deep + 3, fibre, 1), a + p, q - H / 2, deep); corners(a, w, deep + 0.8) }
  tray(x, L, 8); const ch = Math.min(H - 22, 60 + n * 36); put(g, sheet(cw, ch, punch3(s, seasons, sub), { k: 11 }), x + (L - cw) / 2, (H - 22) / 2 - ch, 1.4, -0.005)
  const cx = x + L + gap; tray(cx, W, 8); for (const y of [-58, 40]) put(g, solid(gap + 8, 18, 2, m, 1.4), x + L - 4, y, 7)
  // Each can has the number of its season on its rim. The place of the chosen one is empty.
  const { base } = look(s); let a = cx + 7 + (inner - n * (t + 0.7)) / 2; const slot = []
  for (let i = 0; i < n; i++, a += t + 0.7) {
    if (i + 1 === chosen) { slot.push(a); continue } const f = { ...s, seed: s.seed + i + 1, status: undefined }; const q = seasons[i]; const c = can(i, { f, t, own: true, shelf: false, tinOf: [0, 1, 6][i % 3], k: 11, paint: (p, w, Lb) => { const mid = Lb / 2; P.rect(p, 0, 0, w, Lb, tone(base, 0.17)); const pic = cover(f, 2 / 3, false); const fo = FOCUS[f.scene]; const sh = pic.height * 0.5; const sw = Math.min(pic.width, (sh * w) / 62); p.drawImage(pic, Math.max(0, Math.min(pic.width - sw, pic.width * (0.18 + (0.64 * (i + 0.5)) / n) - sw / 2)), Math.min(pic.height - sh, fo.v * pic.height), sw, sh, 0, mid - 82, w, 76); const gr = p.createLinearGradient(0, mid - 30, 0, mid - 6); gr.addColorStop(0, `${tone(base, 0.17)}00`); gr.addColorStop(1, tone(base, 0.17)); p.fillStyle = gr; p.fillRect(0, mid - 30, w, 25); sticker(p, w / 2, mid + 8, Math.min(8.4, w * 0.46), i + 1, false); const seen = q.seen / q.count; p.strokeStyle = '#f7edd8'; p.lineWidth = 0.5; p.beginPath(); p.arc(w / 2, mid + 34, Math.min(3, w * 0.3), 0, 7); p.stroke(); if (seen) { p.fillStyle = '#f7edd8'; p.beginPath(); p.moveTo(w / 2, mid + 34); p.arc(w / 2, mid + 34, Math.min(3, w * 0.3), -1.571, -1.571 + seen * 6.283); p.fill() } if (q.rating) P.sticker(p, w / 2, mid + 69, Math.min(w - 0.4, 13.4), q.rating, f.seed) } })
    // The case lies in front of the reader, so the cans are only half as deep as in the room.
    c.scale.z = 0.25; put(g, c, a, -92, 16)
  }
  for (const q of slot) put(g, solid(t, 188, 0.4, matter({ color: '#160807', rough: 1, ...near }), 0), q, -94, 1)
  const f = { ...s, title: `Season ${chosen}`, by: s.title, seed: s.seed + chosen }; const px = cx + W + gap + poster / 2; put(g, lid(f, 'crop'), px, 0, 0, -0.02)
  put(g, card3(chosen), px - 82, 58, 13)
}
function card3(n) { const r = 14; const d = slab(2 * r, 2 * r, 0.6, matter({ map: texture(P.canvas(2 * r, 2 * r, 12, (x) => { P.rect(x, 0, 0, 2 * r, 2 * r, '#e2591b'); sticker(x, r, r, r, n, true) })), rough: 0.7, ...near }), r - 0.01, { bevel: 0.1, seg: 1 }); return d }

/** One half of an opened case: round outer corners, a raised edge, and for a disc a round well. */
function half3(w, h, color, r, well) {
  const g = new Group(); const m = plastic(color, near); put(g, slab(w, h, 2, m, r, { bevel: 0.6 }), 0, 0, 0); put(g, slab(w, h, 5.4, m, r, { bevel: 1, holes: [[3.2, 3.2, w - 6.4, h - 6.4]] }), 0, 0, 5); if (well) put(g, slab(w - 6, h - 6, 2.6, m, 2, { bevel: 0.7, holes: [[well[0] - 3, well[1] - 3, 62.4]] }), 3, 3, 2.6); return g
}
/** Left: the booklet. Middle: the lid with the play card under its clips. Right: the place of the disc or the card. */
export function caseOpen3(g, f, card, { color = f.on.case, well, alone = false } = {}) {
  const { h, d, w, r } = f.shape; const m = plastic(color, near); const x0 = -(3 * d + w) / 2 + d + 4; const y = -h / 2; const R = r[1]; const q = r[0]
  put(g, half3(d, h, color, [R, q, q, R]), x0, y, 0); put(g, half3(d, h, color, [q, R, R, q], well), x0 + d + w, y, 0); put(g, slab(w + 1.6, h - 2, 1.8, m, 0.6), x0 + d - 0.8, y + 1, 0); for (const e of [3, w - 3.6]) put(g, solid(0.6, h - 6, 0.4, plastic('#0d0d10', near), 0), x0 + d + e, y + 3, 0.2)
  if (!alone) put(g, manual(f, d - 14, h - 12), x0 - d - 1, y + 6, -4, 0.02); put(g, sheet(d - 11, h - 11, card, { k: 12 }), x0 + 5.5, y + 5.5, 0.6)
  // Each clip starts at the edge and holds the paper, so its shadow stays on it.
  for (const b of [0.24, 0.72]) for (const s of [0, 1]) put(g, slab(8, 15, 1.4, m, s ? [7, 1, 1, 7] : [1, 7, 7, 1], { bevel: 0.4 }), x0 + (s ? d - 10.4 : 2.4), y + h * b, 3)
  slip(g, x0 + d - 66, y + 7, 1.6, -0.02); return { cx: x0 + d + w + d / 2, left: x0 + d + w, y, m }
}
export function disc3(f) { const d = gameDisc(f); d.remove(d.children[2]); const hole = new CylinderGeometry(7.5, 7.5, 0.2, 64); hole.rotateX(Math.PI / 2); d.add(mesh(measured(hole), matter({ color: '#08090c', rough: 1, ...near }), [0, 0, 1.36])); return d }
const LINES = [{ hint: 'Write a line' }, { date: 'Jan – Mar 2026', right: '41' }, { date: ' ', rating: 9.25 }, { note: 'The bell puzzle took a week.' }, { note: 'Slept badly, happily.' }, { date: 'Dec 2011', right: '6' }, { date: ' ', rating: 5.5 }]
const W5 = [{ count: 10, seen: 10, rating: 8.5, date: 'Mar 2025' }, { count: 10, seen: 10, rating: 9, date: 'Jun 2025', note: 'The flood!' }, { count: 12, seen: 12, rating: 7.75, date: 'Dec 2025' }, { count: 10, seen: 4, date: 'now' }, { count: 8, seen: 0 }]
export const opened3 = {
  film(g) {
    const f = { ...roll(0), scene: 'desert', status: 'read' }; const c = [2, 22]; put(g, lid(f, 'crop'), -190, 22, 0, 0.02); put(g, openCan(CAN.r, (x, w) => { P.text(x, 'Reel 1', w / 2, w * 0.25, 3.6, P.F.type, INK, 'center') }), ...c, 0)
    put(g, leader(f, [[-292, -112], [-200, -119], [-110, -118], [-40, -104], [14, -78], [46, -48], [66, -18]], c), 0, 0, 0)
    put(g, sheet(150, 226, inspection(f, [{ hint: 'Write a line' }, { date: '3 Oct 2026', rating: 8.75 }, { note: 'Rain on the lens. Still the' }, { note: 'best last minute of all.' }, { date: 'May 2019', rating: 8 }, { note: 'The ferry scene!' }, { date: '1998', rating: 7 }]), { k: 12 }), 112, -106, 3, -0.012); slip(g, 104, -126, 6); stampTool(g, 244, -110, 5)
  },
  seriesOpen(g) { series(g, show(0), W5, '5 seasons · 2009 – 2014', 4) },
  seriesLong(g) { const s = show(5); const seasons = Array.from({ length: 20 }, (_, i) => { const count = [22, 24, 22, 23, 13, 22, 24, 22][i % 8]; const seen = Math.round(Math.max(0, Math.min(1, s.seen - i)) * count); return { count, seen, date: i < 12 ? `${['Jan', 'May', 'Oct'][i % 3]} ${2019 + Math.floor(i / 3)}` : i === 12 ? 'now' : '', rating: i < 12 ? [8.25, 7, 9, 8.5, 6.75, 8][i % 6] : 0 } }); series(g, s, seasons, '20 seasons · 1998 – 2017', 13, 214) },
  seriesShort(g) { const s = show(3); series(g, s, [{ count: 6, seen: 2, date: 'now' }], '1 season · 2021', 1) },
  disc(g) { const f = { ...play(3, 'ps2'), scene: 'realm', year: 2004 }; const { h, d } = f.shape; const o = caseOpen3(g, f, playCard(f, { lines: LINES }), { well: [d / 2, h / 2 + 14] }); put(g, disc3(f), o.cx, 14, 0.8, -0.14); put(g, hub3(o.m), o.cx, 14, 1.8, 0.5); put(g, slab(36, 26, 1.4, o.m, 2), o.left + d - 46, o.y + 9, 4); put(g, slab(26, 21, 1.6, matter({ color: '#0b0c10', ...near, rough: 0.6 }), 1), o.left + d - 41, o.y + 11.5, 5.2) },
  hand(g) {
    const f = { ...play(8, 'ds'), scene: 'mascot', year: 2006 }; const { h, d } = f.shape; const o = caseOpen3(g, f, playCard(f, { copy: 'Cartridge', store: 'Harbor Store', state: 2, lines: [{ hint: 'Write a line' }, { date: 'July 2007', right: '22' }, { date: ' ', rating: 8.75 }, { note: 'Finished on a night train.' }] }), {})
    // The place for the small card has raised edges and a gap for the finger.
    const [a, b] = [o.cx - 21, 6]; put(g, slab(42, 44, 4, o.m, 3, { holes: [[4, 4.5, 34, 36]] }), a, b, 3.6); put(g, slab(33, 35, 3.8, plastic('#34373d', near), [1.4, 6, 1.4, 1.4], { bevel: 0.6 }), a + 4.5, b + 5, 4.2); put(g, sheet(28, 23, (x, w, hh) => { const q = cover(f, 1, false); x.drawImage(q, 0, q.height * 0.1, q.width, (q.width * hh) / w, 0, 0, w, hh); P.rect(x, 0, 0, w, 5, f.on.c); sign(x, f.on.sign, 4, 2.5, 1.7, f.on.ink); const t = P.words(x, f.title, w - 3, 5, 'Avenir Next', { max: 2, weight: 800 }); t.lines.forEach((l, i) => P.text(x, l, w / 2, hh - 3 - (t.lines.length - 1 - i) * t.size, t.size, 'Avenir Next', '#fff', 'center', 800)) }, { k: 16 }), a + 7, b + 13, 4.7); put(g, sheet(74, 34, (x, w, hh) => { P.paper(x, w, hh, '#f4f0e6', 3); P.text(x, 'If found, please return to', w / 2, 10, 4.6, P.F.type, FADED, 'center'); P.text(x, 'Mira, third floor', w / 2, 21, 8, P.F.hand, PEN, 'center', 600) }), o.cx - 37, -54, 0.8, 0.012); void h; void d
  },
  digital(g) {
    const f = { ...play(24, 'switch'), scene: 'sky', year: 2023 }; const o = caseOpen3(g, f, playCard(f, { copy: 'Digital', store: 'Harbor Store', state: 0, lines: [{ hint: 'Write a line' }, { date: 'Nov 2026 – now', right: '12' }, { note: 'One more island.' }] }), { color: '#aeb4b7' }); const w = 84
    put(g, sheet(w, 100, (x, a, b) => { P.paper(x, a, b, '#f4ecd8', 3); P.rect(x, 0, 0, a, 14, f.on.c); sign(x, f.on.sign, 9, 7, 4, '#fff'); P.text(x, 'NO DISC, NO CARD', a - 5, 7.4, 4.6, 'Avenir Next', '#fff', 'right', 700); P.text(x, 'This copy is digital.', a / 2, 26, 5.8, P.F.type, INK, 'center'); for (const [t, v, y] of [['Store', 'Harbor Store', 42], ['Bought', '4 Nov 2026', 55]]) { P.text(x, t, 7, y, 3.8, P.F.type, FADED); P.text(x, v, a - 7, y, 6, P.F.hand, PEN, 'right', 600); P.rect(x, 6, y + 4, a - 12, 0.3, RULE) } for (let i = 0; i < 24; i++) P.disc(x, (i + 0.5) * (a / 24), 70, 0.7, '#8a7a5a'); P.text(x, 'VOUCHER', a / 2, 85, 12, 'Avenir Next', f.on.c, 'center', 800, 1.4) }, { t: 0.4, k: 12 }), o.cx - w / 2, -50, 0.5, 0.012)
  },
  cart: opened2.gameCart,
}
