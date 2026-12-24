// Sketch code, not product code. Films as rolls in cans, and series as cases of cans.
import { BufferAttribute, CylinderGeometry, Group, PlaneGeometry, TorusGeometry } from 'three'
import { hash } from '../src/design/noise.ts'
import * as P from './paint.js'
import { FILM_SCENES, FOCUS, cover, crop, look, scan } from './photo.js'
import { S, film, item, matter, measured, mesh, ratingOf, solid, statusColor, texture } from './things.js'

export const CAN = { r: 92, t: 22 }
const TINS = [['#b4afa3', 0.85], ['#9a968c', 0.85], ['#a89a78', 0.8], ['#8d9494', 0.85], ['#3f4a44', 0.35], ['#5a2622', 0.35], ['#c2bcae', 0.85], ['#2f3f52', 0.35]]
export const roll = (i) => { const f = film(i); return { ...f, scene: FILM_SCENES[Math.floor(hash(f.seed, 72, 3) * FILM_SCENES.length)], pages: hash(f.seed, 73, 3) } }
/** A sheet of paper around the rim. `mid` and `arc` are angles from the front. It looks to the reader. */
export function wrap(r, w, arc, m, mid = 0) {
  const g = new PlaneGeometry(w, arc * r, 1, 64); const p = g.attributes.position; const n = g.attributes.normal; const mm = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) { mm[i * 2] = p.getX(i); mm[i * 2 + 1] = p.getY(i); const a = p.getY(i) / r + mid; p.setY(i, Math.sin(a) * r); p.setZ(i, Math.cos(a) * r); n.setXYZ(i, 0, Math.sin(a), Math.cos(a)) }
  g.setAttribute('mm', new BufferAttribute(mm, 2)); return mesh(g, m)
}
const BAND = 2 * 1.02
/** Paints the paper of the rim: `L` is its length, and the readable part is the middle 142 mm. */
export function rimPaint(f, t, L, state, { rating = f.rating } = {}) {
  return (x) => {
    const { base, ink } = look(f); const p = P.PALETTES[f.pal]; const mid = L / 2
    if (state === 'scan') { P.rect(x, 0, 0, t, L, '#d8cba8'); x.drawImage(scan(f, 14, 165), 1, mid - 76, t - 2, 142) }
    else if (state === 'drawn') {
      const back = f.seed % 3 ? '#efe2c2' : p[0]; const color = f.seed % 3 ? '#2a1c12' : P.lum(p[0]) < 0.5 ? p[1] : '#241a12'
      P.paper(x, t, L, back, f.seed); x.save(); x.beginPath(); x.rect(0, mid - 78, t, 46); x.clip(); x.translate((t - 44) / 2, mid - 80); P.art(x, 44, 62, f.seed, p, f.art); x.restore(); P.rect(x, 0, mid - 32.4, t, 0.8, color); P.rect(x, 0, mid - 30.6, t, 0.3, color)
      P.down(x, t, mid - 26, mid + 41, f.title, t * 0.56, f.font, color); P.text(x, String(f.year), t / 2, mid + 47, 5.4, P.F.geo, color, 'center', 600)
    } else {
      P.rect(x, 0, 0, t, L, base); const h = 56; crop(x, cover(f, 2 / 3, false), 0, mid - 82, t, h, FOCUS[f.scene], f); const g = x.createLinearGradient(0, mid - 82 + h * 0.76, 0, mid - 82 + h); g.addColorStop(0, `${base}00`); g.addColorStop(1, base); x.fillStyle = g; x.fillRect(0, mid - 82 + h * 0.76, t, h * 0.26)
      P.down(x, t, mid - 24, mid + 41, f.title, t * 0.52, f.scene === 'summer' ? 'Didot' : 'Avenir Next', ink, { weight: 700, max: f.title.length > 15 ? 2 : 1 }); P.text(x, String(f.year), t / 2, mid + 47, 5.4, 'Avenir Next', ink, 'center', 700)
    }
    P.sticker(x, t / 2, mid + 69, Math.min(t + 0.5, 14), rating, f.seed); P.wear(x, t, L, f.seed, 0.8)
  }
}
/** A can that stands on its rim. Its origin is the lower left front corner. */
export function can(i, { state = ['crop', 'drawn', 'crop', 'crop', 'scan', 'crop', 'drawn'][i % 7], f = roll(i), t = CAN.t + (f.pages > 0.8 ? 5 : f.pages < 0.25 ? -3 : 0), r = CAN.r, face = false, shelf = true, own = false, paint, tape = true, k = S.k, tinOf } = {}) {
  const g = new Group(); const [color, metal] = TINS[tinOf ?? f.seed % TINS.length]; const tin = matter({ color, surface: 'brass', rough: metal > 0.5 ? 0.42 : 0.5, metal, relief: 1.6, shelf, own })
  const ring = (radius, x0, len, m = tin) => { const c = new CylinderGeometry(radius, radius, len, 128, 1); c.rotateZ(Math.PI / 2); return mesh(measured(c), m, [x0 + len / 2, r, -r]) }
  g.add(ring(r - 1.8, 0, t), ring(r - 0.9, t * 0.42, t * 0.58))
  for (const [x, q] of [[0.9, r - 1.7], [t - 0.9, r - 0.8]]) { const b = new TorusGeometry(q, 0.9, 10, 128); b.rotateY(Math.PI / 2); g.add(mesh(measured(b), tin, [x, r, -r])) }
  const w = t - 3.2; const L = BAND * (r - 0.3); const m = matter({ map: texture(P.canvas(w, L, k, (x) => (paint ?? rimPaint(f, w, L, state))(x, w, L))), rough: state === 'crop' ? 0.5 : 0.85, relief: 0.9, shelf, own })
  const band = wrap(r - 0.3, w, BAND, m); band.position.set(t / 2, r, -r); g.add(band)
  if (tape && f.status) { const c = matter({ color: statusColor(f.status), surface: 'cloth', rough: 0.7, relief: 0.7, shelf, own, double: true }); const s = wrap(r + 0.35, t + 0.4, 0.2, c, 1.0); s.position.set(t / 2, r, -r); g.add(s) }
  if (face) { const d = lidFace(f, r, state, { shelf, own }); d.rotation.y = Math.PI / 2; d.position.set(t + 0.1, r, -r); g.add(d) }
  g.userData = { w: t, h: 2 * r, d: 2 * r }; return Object.assign(g, { film: f })
}
/** The face of a lid with pressed rings and the label with the complete poster. It looks to the reader. */
export function lidFace(f, r, state, o = {}) {
  const g = new Group(); const tin = matter({ color: '#a9a498', surface: 'brass', rough: 0.42, metal: 0.85, relief: 1.8, ...o })
  const base = new CylinderGeometry(r, r, 1.4, 128); base.rotateX(Math.PI / 2); g.add(mesh(measured(base), tin, [0, 0, -0.7]))
  for (const q of [r - 0.8, r - 4.4]) { const t = new TorusGeometry(q, 1.1, 10, 128); g.add(mesh(measured(t), tin, [0, 0, 0.2])) }
  const [w, h] = [r * 1.05, r * 1.575]; const paper = solid(w, h, 0.4, matter({ map: texture(P.canvas(w, h, 9, (x) => { if (state === 'drawn') P.poster(x, w, h, f); else x.drawImage(cover(f), 0, 0, w, h); P.wear(x, w, h, f.seed, 1) })), rough: 0.55, relief: 0.8, ...o }), 0); paper.position.set(-w / 2, -h / 2, 0.8); g.add(paper); return g
}
/** The other variant: a flat square box of card for a reel, with a spine as a book. */
export function flatBox(i, o = {}) {
  const f = roll(i); const w = 24; const h = 188; const L = 188
  return Object.assign(item({ w, h, d: 186, spine: (x) => { rimPaint(f, w, L, i % 4 === 1 ? 'drawn' : 'crop')(x) }, back: look(f).base, top: '#c9b88f', rough: 0.85, relief: 1.6, round: 0.9, status: f.status, seed: f.seed, wearing: 2.2, ...o }), { film: f })
}
/** The first variant: a can that lies in a stack, with a picture on its label. */
export function lying(i, o = {}) {
  const f = roll(i); const { base, ink } = look(f); const paint = (x, t, L) => {
    x.save(); x.translate(t, 0); x.rotate(Math.PI / 2); const from = L / 2 - 66; P.rect(x, 0, 0, L, t, '#efe2c2'); P.rect(x, from, 0, 132, t, base); x.save(); x.beginPath(); x.rect(from, 0, 40, t); x.clip(); const c = cover(f, 2 / 3, false); const q = FOCUS[f.scene]; x.drawImage(c, from, -q.v * 60 - 6, 40, 60); x.restore()
    P.text(x, f.title, from + 44, t * 0.38, Math.min(7.4, 104 / f.title.length), 'Avenir Next', ink, 'left', 700); P.text(x, String(f.year), from + 44, t * 0.76, 4, 'Avenir Next', ink, 'left', 600); P.sticker(x, from + 124, t - 1.5, 13, f.rating, f.seed); x.restore()
  }
  const c = can(i, { ...o, t: 19, paint, tape: false }); const g = new Group(); c.rotation.z = Math.PI / 2; c.position.set(2 * CAN.r, 0, 0); g.add(c); g.userData = { w: 2 * CAN.r, h: 19, d: 2 * CAN.r }; return g
}
/** The rails of the cradle: a can can't roll out of the shelf. */
export function cradle(b, x, y, w, seed = 1) { b.block({ x, y, z: -39, width: w, height: 13, depth: 9, bevel: 3.4, grain: 'x', seed }); b.block({ x, y, z: -154, width: w, height: 13, depth: 9, bevel: 3.4, grain: 'x', seed: seed + 1 }) }

const SHOWS = [['The Weather Station', 5, 'forest', 2009], ['Harrow & Pike', 3, 'duo', 2016], ['Lower Deck Nine', 7, 'space', 1994], ['The Orchard House', 1, 'summer', 2021], ['Midnight Switchboard', 2, 'neon', 2019], ['Heron Lane', 20, 'city', 1998], ['Saltmarsh', 4, 'storm', 2012], ['The Understudies', 6, 'desert', 2003]]
export const show = (i) => { const [t, n, scene, year] = SHOWS[i % SHOWS.length]; const seed = 540 + i; return { title: t, n, scene, year, by: 'Lanternworks', seed, status: ['reading', 'read', 'read', 'unread', 'reading', 'reading', 'dropped', 'read'][i % 8], seen: [3.4, 3, 7, 0, 1, 12.5, 2, 6][i % 8], rating: [8.5, 9, 7.75, 0, 0, 8.25, 5, 9.25][i % 8], pal: 8, font: P.F.modern, art: 4 } }
/** How thick a can is in a series: many seasons need thin rolls. */
export const reelT = (n) => (n > 8 ? 8.6 : n > 5 ? 14 : 18)
export const caseW = (n) => Math.max(38, 14 + n * reelT(n))
/** The small row that shows the seasons: a full circle for a season that the user saw. */
export function marks(x, s, a, b, w, ink, pitch = 7) {
  const per = Math.max(1, Math.min(s.n, Math.floor(w / pitch))); const r = pitch * 0.36
  for (let i = 0; i < s.n; i++) { const cx = a + w / 2 + ((i % per) - (Math.min(per, s.n) - 1) / 2) * pitch; const cy = b + Math.floor(i / per) * pitch; x.strokeStyle = ink; x.lineWidth = 0.45; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke(); const part = Math.max(0, Math.min(1, s.seen - i)); if (part) { x.fillStyle = ink; x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + part * 6.284); x.fill() } }
}
const FIBRE = ['#2a2624', '#3a2a20', '#33383a', '#4a3524', '#26302c']
/** Series A: the fibre case in which a print travels. Metal corners, a strap in the color of the status, and a label. */
export function fibreCase(i, { s = show(i), shelf = true, own = false } = {}) {
  const g = new Group(); const w = caseW(s.n); const h = 200; const d = 196; const fibre = matter({ color: FIBRE[i % FIBRE.length], surface: 'leather', rough: 0.7, relief: 1.2, shelf, own }); const metal = matter({ color: '#b9b2a2', surface: 'brass', rough: 0.4, metal: 0.85, relief: 1.4, shelf, own }); const web = matter({ color: S.bare ? '#8a7a58' : statusColor(s.status), surface: 'cloth', rough: 0.85, relief: 1.2, shelf, own })
  const add = (o, x, y, z) => { o.position.set(x, y, z); g.add(o) }
  add(solid(w, h, d, fibre, 2.4), 0, 0, -1.6); add(solid(w + 0.3, 1.4, d, metal, 0.4), -0.15, h * 0.905, -1.2)
  for (const x of [0, w]) for (const y of [0, h]) { add(solid(12, 12, 14, metal, 2.6), x ? w - 11.6 : -0.4, y ? h - 11.4 : -0.6, 0); const rivet = new CylinderGeometry(1.2, 1.4, 1, 16); rivet.rotateX(Math.PI / 2); g.add(mesh(measured(rivet), metal, [x ? w - 5.6 : 5.6, y ? h - 5.4 : 5.4, 0.4])) }
  add(solid(w + 1.6, 12, 3, web, 0.6), -0.8, 157, 0.8); add(solid(4, 12, d, web, 0.6), w - 3.2, 157, 0)
  const bw = Math.min(20, w * 0.5); for (const [a, b, ww, hh] of [[0, 0, bw, 2.2], [0, 14.4, bw, 2.2], [0, 0, 2.2, 16.6], [bw - 2.2, 0, 2.2, 16.6], [bw * 0.45, 0, 2, 16.6]]) add(solid(ww, hh, 2.2, metal, 0.8), w / 2 - bw / 2 + a, 154.7 + b, 3)
  const lw = w - 9; const lh = 132
  const label = solid(lw, lh, 0.5, matter({ map: texture(P.canvas(lw, lh, S.k, (x) => {
    const { base, ink } = look(s); P.rect(x, 0, 0, lw, lh, base); const c = cover(s, 2 / 3, false); const q = FOCUS[s.scene]
    const ph = lw > 40 ? 72 : 50; const sw = Math.min(c.width, (c.height * 0.55 * lw) / ph); const sh = (sw * ph) / lw; x.drawImage(c, Math.max(0, Math.min(c.width - sw, q.u * c.width - sw / 2)), Math.min(c.height - sh, q.v * c.height), sw, sh, 0, 0, lw, ph)
    const gr = x.createLinearGradient(0, ph * 0.75, 0, ph); gr.addColorStop(0, `${base}00`); gr.addColorStop(1, base); x.fillStyle = gr; x.fillRect(0, ph * 0.75, lw, ph * 0.26)
    const low = lh - (S.bare || !s.rating ? 6 : 21)
    if (lw > 40) { const t = P.words(x, s.title, lw * 0.92, Math.min(12, lw * 0.16), 'Avenir Next', { max: 2, weight: 700 }); t.lines.forEach((l, j) => P.text(x, l, lw / 2, ph + 2 + (j + 0.5) * t.size * 1.05, t.size, 'Avenir Next', ink, 'center', 700)) }
    else P.down(x, lw, ph + 2, low - 9, s.title, 10, 'Avenir Next', ink, { weight: 700, max: 2 })
    if (lw > 40) P.text(x, `${s.year} · ${s.n} season${s.n > 1 ? 's' : ''}`, lw / 2, low - Math.ceil(s.n / Math.floor((lw - 6) / 7)) * 7 - 0.5, 4.4, 'Avenir Next', ink, 'center', 600)
    marks(x, s, 3, low - Math.ceil(s.n / Math.max(1, Math.floor((lw - 6) / 7))) * 7 + 6, lw - 6, ink); P.sticker(x, lw / 2, lh - 3, 14, S.bare ? 0 : s.rating, s.seed); P.wear(x, lw, lh, s.seed, 1.4)
  })), rough: 0.6, relief: 0.9, shelf, own }), 0); add(label, 4.5, 16, -1.2)
  // A frame of steel holds the label.
  for (const [a, b, ww, hh] of [[3.2, 14.6, lw + 2.6, 2], [3.2, 147.4, lw + 2.6, 2]]) add(solid(ww, hh, 1.6, metal, 0.5), a, b, -0.4)
  g.userData = { w, h, d }; return Object.assign(g, { show: s })
}
/** Series B: the cans of the seasons in one strap. One picture goes over all rims. */
export function strapped(i, { s = show(i), shelf = true, own = false } = {}) {
  const g = new Group(); const t = s.n > 8 ? 9 : s.n > 5 ? 14 : 17; const { base, ink } = look(s); const total = t * s.n; const L = BAND * (CAN.r - 0.3); const c = cover(s, 2 / 3, false); const q = FOCUS[s.scene]
  const all = P.canvas(total, L, S.k, (x) => {
    P.rect(x, 0, 0, total, L, base); const ph = 76; const sw = Math.min(c.width, (c.height * 0.55 * total) / ph); const sh = (sw * ph) / total; x.drawImage(c, Math.max(0, Math.min(c.width - sw, q.u * c.width - sw / 2)), Math.min(c.height - sh, q.v * c.height), sw, sh, 0, L / 2 - 82, total, ph)
    if (s.n > 2) { const w = P.words(x, s.title, total * 0.88, Math.min(15, total * 0.17), 'Avenir Next', { max: 2, weight: 700 }); w.lines.forEach((l, j) => P.text(x, l, total / 2, L / 2 + 3 + (j + 0.5) * w.size * 1.05, w.size, 'Avenir Next', ink, 'center', 700)) } else P.down(x, t, L / 2 - 4, L / 2 + 34, s.title, 8, 'Avenir Next', ink, { weight: 700 })
  })
  for (let v = 0; v < s.n; v++) { const one = can(i * 3 + v, { t, f: { ...s, status: undefined, seed: s.seed }, tinOf: 0, shelf, own, paint: (x, w) => { x.drawImage(all, (v * all.width) / s.n, 0, all.width / s.n, all.height, 0, 0, w, L); if (s.n < 9 || (v + 1) % 5 === 0 || !v) P.text(x, String(v + 1), w / 2, L / 2 + 49, Math.min(8, w * 0.7), 'Avenir Next', ink, 'center', 700); if (v < Math.floor(s.seen) && w > 9) P.sticker(x, w / 2, L / 2 + 71, w, ratingOf(s.seed + v * 7) || 8.5, s.seed + v) } }); one.position.x = v * t; g.add(one) }
  const web = matter({ color: statusColor(s.status), surface: 'cloth', rough: 0.85, relief: 1.2, shelf, own }); const metal = matter({ color: '#b9b2a2', surface: 'brass', rough: 0.4, metal: 0.85, shelf, own }); const y = CAN.r + 2; const st = solid(total + 3, 10, 2.4, web, 0.5); st.position.set(-1.5, y, 2.6); g.add(st); const b = solid(Math.min(16, total * 0.6), 14, 2, metal, 1.4); b.position.set(total / 2 - Math.min(16, total * 0.6) / 2, y - 2, 4); g.add(b); const pin = solid(Math.min(9, total * 0.4), 9, 0.6, web, 0.2); pin.position.set(total / 2 - Math.min(9, total * 0.4) / 2, y + 0.5, 4.4); g.add(pin)
  g.userData = { w: total + 1, h: 184, d: 184 }; return g
}
