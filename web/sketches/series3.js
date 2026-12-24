// Sketch code, not product code. The travel case of a series, closed and open. A can of a season has one real size everywhere.
import { CylinderGeometry, Group } from 'three'
import * as P from './paint.js'
import { CAN, can, lidFace, show } from './cans.js'
import { tone } from './cans3.js'
import { FOCUS, cover, look } from './photo.js'
import { put, slab } from './kit3.js'
import { S, matter, measured, mesh, solid, statusColor, texture } from './things.js'

const { PEN, RED, INK, FADED, RULE } = P.INKS
/** A can of a season: the diameter of a film can, and the thickness of a short film. */
export const SEASON = { t: 19, d: 184 }
/** The walls of the case with their lining are 6 mm thick, and each can has 0.4 mm of air. */
export const WALL = 6
export const MOST = 20
export const caseSize = (n) => ({ w: Math.round(2 * WALL + n * (SEASON.t + 0.4)), h: 200, d: 200 })
/** A long series has several cases with at most 20 seasons in each one. */
export const volumes = (n) => Array.from({ length: Math.ceil(n / MOST) }, (_, i) => [i * MOST + 1, Math.min(n, (i + 1) * MOST)])
const FIBRE = ['#3a2a20', '#2a2624', '#33383a', '#4a3524', '#26302c']
export const LONG = [{ ...show(5), seed: 545 }, { ...show(2), title: 'Coastguard', n: 40, scene: 'storm', year: 1974, seed: 561, seen: 28.4, rating: 8, status: 'reading' }]
const looks = (s, own, shelf) => ({ fibre: matter({ color: FIBRE[s.seed % 5], surface: 'leather', rough: 0.7, relief: 1.2, shelf, own }), metal: matter({ color: '#b9b2a2', surface: 'brass', rough: 0.4, metal: 0.85, relief: 1.4, shelf, own }), web: matter({ color: S.bare ? '#8a7a58' : statusColor(s.status), surface: 'cloth', rough: 0.85, relief: 1.2, shelf, own }) })
/** The front of a closed case: the picture, the title, and the seasons. A wide case has large words. */
const front = (s, from, to, lw, lh) => (x) => {
  const { base, ink } = look(s); const back = tone(base, 0.17); const n = to - from + 1; P.rect(x, 0, 0, lw, lh, back); const c = cover(s, 2 / 3, false); const q = FOCUS[s.scene]; const wide = lw > 170; const pw = wide ? lw * 0.46 : lw; const ph = wide ? lh : lw > 60 ? lh * 0.5 : lh * 0.3; const sw = Math.min(c.width, (c.height * 0.6 * pw) / ph); const sh = (sw * ph) / pw
  x.drawImage(c, Math.max(0, Math.min(c.width - sw, q.u * c.width - sw / 2)), Math.max(0, Math.min(c.height - sh, q.v * c.height - (wide ? 0.1 * c.height : 0))), sw, sh, 0, 0, pw, ph); const gr = wide ? x.createLinearGradient(pw * 0.72, 0, pw, 0) : x.createLinearGradient(0, ph * 0.72, 0, ph); gr.addColorStop(0, `${back}00`); gr.addColorStop(1, back); x.fillStyle = gr; if (wide) x.fillRect(pw * 0.72, 0, pw * 0.29, lh); else x.fillRect(0, ph * 0.72, lw, ph * 0.29)
  const words = s.n > MOST ? `Seasons ${from} – ${to}` : `${n} season${n > 1 ? 's' : ''}`; const color = ink === '#241a12' ? '#f7edd8' : ink
  if (lw < 60) { P.down(x, lw, ph + 4, lh - 21, s.title, 13.6, 'Avenir Next Condensed', color, { max: 2, weight: 700 }); P.text(x, String(n), lw / 2, lh - 10, 13.6, 'Avenir Next', color, 'center', 700); return }
  const [a, w] = wide ? [pw + 4, lw - pw - 12] : [4, lw - 8]; const t = P.words(x, s.title, w, wide ? 30 : 17, 'Avenir Next', { max: 2, weight: 700, upper: false }); const y0 = wide ? lh * 0.36 : ph + 11; t.lines.forEach((l, j) => P.text(x, l, wide ? a : lw / 2, y0 + j * t.size * 1.05, t.size, 'Avenir Next', color, wide ? 'left' : 'center', 700))
  const y1 = wide ? y0 + t.lines.length * t.size + 6 : lh - 30; P.text(x, words, wide ? a : lw / 2, y1, 13.6, 'Avenir Next', color, wide ? 'left' : 'center', 600)
  // One mark for each season: a full one is a season that the user saw.
  const pitch = Math.min(9, w / n); for (let i = 0; i < n; i++) { const cx = (wide ? a + pitch / 2 : lw / 2 - ((n - 1) * pitch) / 2) + i * pitch; const cy = y1 + 16; const r = pitch * 0.36; x.strokeStyle = color; x.lineWidth = 0.6; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke(); const part = Math.max(0, Math.min(1, s.seen - from + 1 - i)); if (part) { x.fillStyle = color; x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, r, -1.571, -1.571 + part * 6.283); x.fill() } }
  P.wear(x, lw, lh, s.seed, 1.2)
}
/** The closed case. It stands on the board, as the cans do. */
export function travelCase(s, { from = 1, to = Math.min(s.n, MOST), shelf = true, own = false } = {}) {
  const g = new Group(); const { w, h, d } = caseSize(to - from + 1); const { fibre, metal, web } = looks(s, own, shelf); put(g, solid(w, h, d, fibre, 3), 0, 0, -1.6)
  for (const x of [0, w]) for (const y of [0, h]) { put(g, solid(13, 13, 15, metal, 2.8), x ? w - 12.6 : -0.4, y ? h - 12.6 : -0.4, 0); const r = new CylinderGeometry(1.2, 1.4, 1, 16); r.rotateX(Math.PI / 2); g.add(mesh(measured(r), metal, [x ? w - 6 : 6, y ? h - 6 : 6, 0.4])) }
  put(g, solid(w + 0.3, 1.4, d, metal, 0.4), -0.15, 172, -1.2); const straps = w > 170 ? [w * 0.16, w * 0.84] : [w / 2]; void straps; put(g, solid(w + 1.6, 11, 3, web, 0.6), -0.8, 176, 0.8)
  for (const a of w > 170 ? [w * 0.2, w * 0.8] : [w / 2]) { const bw = Math.min(20, w * 0.5); for (const [p, q, ww, hh] of [[0, 0, bw, 2.2], [0, 13.4, bw, 2.2], [0, 0, 2.2, 15.6], [bw - 2.2, 0, 2.2, 15.6], [bw * 0.45, 0, 2, 15.6]]) put(g, solid(ww, hh, 2.2, metal, 0.8), a - bw / 2 + p, 173.7 + q, 3) }
  const lw = w - 9; const lh = 142; put(g, solid(lw, lh, 0.5, matter({ map: texture(P.canvas(lw, lh, S.k, front(s, from, to, lw, lh))), rough: 0.6, relief: 0.9, shelf, own }), 0), 4.5, 21, -1.2); for (const y of [19.4, 162]) put(g, solid(w - 6, 2, 1.6, metal, 0.5), 3, y, -0.4)
  g.userData = { w, h, d }; return Object.assign(g, { show: s })
}
/** A place in the punch card. The ring, the size, and the grid are the same for both states. */
function place(x, a, b, r, seen) { x.strokeStyle = '#8a7a5e'; x.lineWidth = r * 0.15; x.beginPath(); x.arc(a, b, r, 0, 7); x.stroke(); if (!seen) return; const g = x.createRadialGradient(a + r * 0.2, b + r * 0.28, r * 0.1, a, b, r * 0.86); g.addColorStop(0, '#3a1712'); g.addColorStop(1, '#0c0403'); x.fillStyle = g; x.beginPath(); x.arc(a, b, r * 0.86, 0, 7); x.fill(); x.strokeStyle = 'rgba(255,252,238,.95)'; x.lineWidth = r * 0.12; x.beginPath(); x.arc(a, b, r * 0.88, 0.3, 2.3); x.stroke() }
/** All text on the paper and on the stickers is at least this large. In a view of 440 mm, it is 11.2 px at 650 px. */
export const TEXT = 7.6
const rate = (x, a, b, v) => { const R = 7.6; x.strokeStyle = RED; x.lineWidth = 0.45; x.beginPath(); x.arc(a, b, R, 0, 7); x.stroke(); const z = Math.round((v % 1) * 4); if (z) { x.lineWidth = 1.9; x.beginPath(); x.arc(a, b, R, -1.571, -1.571 + (z * Math.PI) / 2); x.stroke() } P.text(x, String(Math.floor(v)), a, b + 0.5, 9.4, P.F.type, INK, 'center') }
/** A part of the strip: `n` seasons from `first`. One row is 20 mm high. The paper has a fold after each four seasons. */
const rowsOf = (seasons, first, n, row, chosen, top = 0) => (x, w, h) => {
  P.paper(x, w, h, '#f1e5c6', 6); const max = Math.max(...seasons.map((q) => q.count)); const right = 104; const step = Math.min(11, (w - 26 - right) / max); const r = step * 0.36
  for (let i = 0; i < n; i++) {
    const q = seasons[first + i - 1]; if (!q) continue; const y = top + i * row; const m = y + row / 2; if (first + i === chosen) P.rect(x, 0, y + 0.4, w, row - 0.8, '#f8d2a6'); P.text(x, String(first + i), 15, m + 0.4, 9.4, P.F.type, INK, 'center', 600); for (let e = 0; e < q.count; e++) place(x, 27 + (e + 0.5) * step, m, r, e < q.seen)
    if (q.date) P.text(x, q.date, w - right + 6, m + 0.3, 9.4, P.F.hand, PEN, 'left', 600); if (q.rating) rate(x, w - 17, m, q.rating); P.rect(x, 5, y + row - 0.2, w - 10, 0.3, RULE)
    if ((first + i) % 4 === 0) { const g = x.createLinearGradient(0, y + row - 3, 0, y + row + 3); g.addColorStop(0, 'rgba(90,60,20,0)'); g.addColorStop(0.48, 'rgba(90,60,20,.34)'); g.addColorStop(0.52, 'rgba(255,255,245,.8)'); g.addColorStop(1, 'rgba(255,255,245,0)'); x.fillStyle = g; x.fillRect(0, y + row - 3, w, 6) }
  }
  for (let b = 4; b < h; b += 8) for (const a of [3.4, w - 3.4]) P.disc(x, a, b, 1.2, '#4a2018')
}
const sticker = (x, a, b, r, n, on) => { x.save(); x.shadowColor = 'rgba(0,0,0,.4)'; x.shadowBlur = 4; P.disc(x, a, b, r, on ? '#e2591b' : '#fbf3dc'); x.restore(); x.strokeStyle = on ? '#fff3dc' : '#8f3324'; x.lineWidth = r * 0.07; x.beginPath(); x.arc(a, b, r * 0.9, 0, 7); x.stroke(); P.text(x, String(n), a, b + r * 0.08, n > 9 ? r * 1.16 : r * 1.4, 'Avenir Next Condensed', on ? '#fff8ea' : INK, 'center', 700) }
const near = { shelf: false, own: true }
/** The rims of the seasons with their stickers. One picture goes over all rims. */
function seasonCan(s, i, n, q, base) {
  return can(i, { f: { ...s, seed: s.seed + i + 1, status: undefined }, t: SEASON.t, own: true, shelf: false, tinOf: [0, 1, 6][i % 3], k: 11, paint: (p, w, L) => {
    const mid = L / 2; const back = tone(base, 0.17); P.rect(p, 0, 0, w, L, back); const pic = cover(s, 2 / 3, false); const sh = pic.height * 0.4; const total = pic.width * 0.9; const sw = total / n; p.drawImage(pic, pic.width * 0.05 + (i % n) * sw, Math.min(pic.height - sh, FOCUS[s.scene].v * pic.height), sw, sh, 0, mid - 84, w, 84); const g = p.createLinearGradient(0, mid - 26, 0, mid); g.addColorStop(0, `${back}00`); g.addColorStop(1, back); p.fillStyle = g; p.fillRect(0, mid - 26, w, 27)
    sticker(p, w / 2, mid + 16, 7.8, i + 1, false); const r = 5; p.strokeStyle = '#f7edd8'; p.lineWidth = 0.8; p.beginPath(); p.arc(w / 2, mid + 40, r, 0, 7); p.stroke(); const seen = q.seen / q.count; if (seen) { p.fillStyle = '#f7edd8'; p.beginPath(); p.moveTo(w / 2, mid + 40); p.arc(w / 2, mid + 40, r, -1.571, -1.571 + seen * 6.283); p.fill() } if (q.rating) { P.disc(p, w / 2, mid + 62, 7.8, '#fbf3dc'); P.text(p, String(Math.floor(q.rating)), w / 2, mid + 62.5, 9.4, P.F.type, INK, 'center') }
  } })
}
/**
 * The open case, front-on. The case and the cans have their real size, so nothing grows when the case opens.
 * Its front wall falls down to the reader. In it, a strip of folded paper runs over two rollers and shows eight seasons.
 */
export function openCase(g, s, seasons, { from = 1, to = Math.min(s.n, MOST), chosen, first, x = 0, card = 'strip' } = {}) {
  const n = to - from + 1; const { w, h } = caseSize(n); const { fibre, metal } = looks(s, true, false); const lining = matter({ color: '#6b2a22', surface: 'cloth', relief: 1, rough: 0.95, ...near }); const { base } = look(s); const y0 = 6; const deep = 16
  const tray = (a, b, ww, hh) => { put(g, solid(ww, hh, 3, fibre, 1.4), a, b, 0); put(g, solid(ww - 8, hh - 8, 0.6, lining, 0), a + 4, b + 4, 0.6); for (const [p, q, u, v] of [[0, 0, ww, WALL - 1], [0, hh - WALL + 1, ww, WALL - 1], [0, 0, WALL - 1, hh], [ww - WALL + 1, 0, WALL - 1, hh]]) put(g, solid(u, v, deep + 3, fibre, 1), a + p, b + q, deep); for (const p of [0, 1]) for (const q of [0, 1]) put(g, solid(13, 13, 3, metal, 2.4), a + p * (ww - 12.6) - 0.2, b + q * (hh - 12.6) - 0.2, deep + 0.8) }
  tray(x, y0, w, h); for (let i = 0; i < n; i++) { const a = x + WALL + 0.2 + i * (SEASON.t + 0.4); const no = from + i; if (no === chosen) { put(g, solid(SEASON.t, 186, 0.4, matter({ color: '#120605', rough: 1, ...near }), 0), a, y0 + 7, 1.2); continue } const c = seasonCan(s, no - 1, n, seasons[no - 1], base); c.scale.z = 0.22; put(g, c, a, y0 + 8, 14) }
  const lh = h; const y1 = y0 - lh - 5; tray(x, y1, w, lh); for (const a of w > 170 ? [0.14, 0.86] : [0.5]) put(g, solid(22, 14, 3, metal, 1.4), x + w * a - 11, y0 - 9.6, deep + 1.4)
  if (card === 'strip') {
    // The rollers are at the upper and the lower edge of the lid. The strip goes around them to the folded rest behind it.
    const sw = w - 30; const sh = 160; const sy = y1 + (lh - sh) / 2; const roll = matter({ color: '#7a3f22', surface: 'leather', rough: 0.4, relief: 0.4, coat: 0.6, ...near }); for (const b of [sy - 5, sy + sh + 5]) { const c = new CylinderGeometry(5, 5, sw + 8, 40); c.rotateZ(Math.PI / 2); put(g, mesh(measured(c), roll), x + w / 2, b, 7); for (const e of [-1, 1]) { const k = new CylinderGeometry(6.4, 6.4, 5, 40); k.rotateZ(Math.PI / 2); put(g, mesh(measured(k), metal), x + w / 2 + e * (sw / 2 + 5.6), b, 7) } }
    const m = matter({ map: texture(P.canvas(sw, sh, 10, rowsOf(seasons, first, 8, 20, chosen))), rough: 0.95, ...near }); put(g, solid(sw, sh, 0.5, m, 0), x + 15, sy, 12.4)
    const py = sy + sh - (chosen - first + 0.5) * 20; const tip = new CylinderGeometry(6, 6, 3, 3); tip.rotateX(Math.PI / 2); for (const [a, t] of [[x + 9.6, -Math.PI / 2], [x + w - 9.6, Math.PI / 2]]) put(g, mesh(measured(tip), matter({ color: '#e2591b', surface: 'paint', rough: 0.3, coat: 0.7, ...near })), a, py, 14.4, t)
  }
  return { w, h, y1 }
}
/** The can that is out of the case, with its poster and its number. */
export function outCan(g, s, no, x, y) { const f = { ...s, title: `Season ${no}`, by: s.title, seed: s.seed + no }; const l = lidFace(f, CAN.r, 'crop', near); put(g, l, x, y, 6, -0.02); const r = 15; const d = slab(2 * r, 2 * r, 0.6, matter({ map: texture(P.canvas(2 * r, 2 * r, 12, (c) => { P.rect(c, 0, 0, 2 * r, 2 * r, '#e2591b'); sticker(c, r, r, r, no, true) })), rough: 0.7, ...near }), r - 0.01, { bevel: 0.1, seg: 1 }); put(g, d, x - 86, y + 54, 13) }
/** A card for up to eight seasons: it comes out of the lid and lies beside the case. */
export const cardOf = (s, seasons, sub, chosen) => { const h = 34 + seasons.length * 24; return { w: 236, h, paint: (x, w, hh) => { rowsOf(seasons, 1, seasons.length, 24, chosen, 34)(x, w, hh); P.text(x, s.title, w / 2, 11, 11, P.F.type, INK, 'center'); P.text(x, sub, w / 2, 23, 7.8, P.F.type, FADED, 'center'); P.rect(x, 5, 32.6, w - 10, 0.5, '#cf7a6c') } } }
