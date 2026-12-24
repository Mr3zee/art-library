// Sketch code, not product code. The final round: the film can, its band, the separators, and the stacks.
import { Color, Group } from 'three'
import { hash } from '../src/design/noise.ts'
import { CAN, can, roll } from './cans.js'
import * as P from './paint.js'
import { FOCUS, cover, look } from './photo.js'
import { S } from './things.js'
import { gloss, put, slab } from './kit3.js'

const ONE = ['Paper', 'Winter', 'Silver', 'Northern', 'Hollow', 'Second', 'Velvet', 'Broken', 'Lost', 'Quiet', 'Midnight', 'Copper', 'Distant', 'Wild', 'Seventh', 'Empty', 'Amber', 'Foreign', 'Little', 'Burning']
const TWO = ['Harbor', 'Orchard', 'Station', 'Garden', 'Rooms', 'Letters', 'Sister', 'Carnival', 'Highway', 'Lullaby', 'Captain', 'Island', 'Summer', 'Witness', 'Parade', 'Horses', 'Signal', 'Waltz', 'Border', 'Avenue']
/** 2,000 films with their own titles. The first 59 have the titles of round two. */
export function roll3(i) {
  const f = roll(i); const n = i * 7 + 3; if (i < 59) return f
  const title = i % 5 === 0 ? `${TWO[n % 20]}` : i % 5 === 1 ? `The ${ONE[(n * 3) % 20]} ${TWO[n % 20]}` : `${ONE[(n * 3) % 20]} ${TWO[(n + Math.floor(i / 20)) % 20]}`
  return { ...f, title, year: 1948 + Math.floor(hash(i, 8, 5) * 77) }
}
/** The band has a dark, quiet ground from the poster, so 70 bands beside each other stay calm. */
export function tone(hex, deep = 0.2) { const c = new Color(hex); const o = {}; c.getHSL(o); c.setHSL(o.h, Math.min(0.55, o.s * 0.72), Math.min(deep, 0.09 + o.l * 0.36)); return `#${c.getHexString()}` }
export const CREAM = '#f7edd8'
/** The part of a cover that a band of `w` × `h` shows, in parts of the cover. A user moves it on the cover. */
export function windowOf(f, w, h) { const W = 2 / 3; const q = FOCUS[f.scene]; const ratio = w / h; const sh = q.share * (ratio > 1 ? 0.62 : 1); const sw = Math.min(W, sh * ratio); const hh = sw / ratio; return [Math.max(0, Math.min(W - sw, q.u * W - sw / 2)) / W, Math.min(1 - hh, q.v + (ratio > 1 ? 0.06 : 0)), sw / W, hh] }
const part = (x, f, a, b, w, h) => { const c = cover(f, 2 / 3, false); const [u, v, s, t] = windowOf(f, w, h); x.drawImage(c, u * c.width, v * c.height, s * c.width, t * c.height, a, b, w, h) }
const drawn = (f) => { const p = P.PALETTES[f.pal]; return { back: '#eadcba', ink: '#2a1c12', p } }
/** The band of a standing can. The text stays in the middle 142 mm, where the rim looks to the reader. */
export const bandUp = (f, t, L, isDrawn, rated = true) => (x) => {
  const m = L / 2; const d = drawn(f); const back = isDrawn ? d.back : tone(look(f).base); const ink = isDrawn ? d.ink : CREAM; const ph = 50
  if (isDrawn) P.paper(x, t, L, back, f.seed); else P.rect(x, 0, 0, t, L, back)
  if (isDrawn) { x.save(); x.beginPath(); x.rect(1.4, m - 76, t - 2.8, ph - 6); x.clip(); x.translate((t - 44) / 2, m - 80); P.art(x, 44, 60, f.seed, d.p, f.art); x.restore() }
  else { part(x, f, 0, m - 80, t, ph); const g = x.createLinearGradient(0, m - 80 + ph * 0.7, 0, m - 79.8 + ph); g.addColorStop(0, `${back}00`); g.addColorStop(1, back); x.fillStyle = g; x.fillRect(0, m - 80 + ph * 0.7, t, ph * 0.31) }
  P.down(x, t, m - 25, m + 41, f.title, t * (f.title.length > 15 ? 0.4 : 0.5), 'Avenir Next', ink, { weight: 700, max: f.title.length > 15 ? 2 : 1 })
  P.rect(x, t * 0.2, m + 43.4, t * 0.6, 0.35, ink); P.text(x, String(f.year), t / 2, m + 48, 5.2, 'Avenir Next', ink, 'center', 700)
  if (rated) P.sticker(x, t / 2, m + 69, Math.min(t - 1, 13.4), f.rating, f.seed); P.wear(x, t, L, f.seed, 0.5)
}
/** The band of a lying can: the same parts, but from the left to the right. All words and the rating are upright. */
export const bandFlat = (f, t, L, isDrawn, rated = true) => (x) => {
  x.save(); x.translate(t, 0); x.rotate(Math.PI / 2); const m = L / 2; const d = drawn(f); const back = isDrawn ? d.back : tone(look(f).base); const ink = isDrawn ? d.ink : CREAM; const pw = 44; const from = m - 71
  if (isDrawn) P.paper(x, L, t, back, f.seed); else P.rect(x, 0, 0, L, t, back)
  if (isDrawn) { x.save(); x.beginPath(); x.rect(from, 1.4, pw - 4, t - 2.8); x.clip(); x.translate(from - 4, -16); P.art(x, 48, 56, f.seed, d.p, f.art); x.restore() }
  else { part(x, f, from - 12, 0, pw + 12, t); for (const [a, b] of [[from + pw - 14, from + pw], [from - 2, from - 12]]) { const g = x.createLinearGradient(a, 0, b, 0); g.addColorStop(0, `${back}00`); g.addColorStop(1, back); x.fillStyle = g; x.fillRect(Math.min(a, b), 0, Math.abs(b - a) + 0.2, t) } }
  const q = P.words(x, f.title, 68, t * 0.48, 'Avenir Next', { max: 1, weight: 700 }); P.text(x, q.lines[0], from + pw + 2, t * 0.4, q.size, 'Avenir Next', ink, 'left', 700); P.text(x, String(f.year), from + pw + 2, t * 0.78, 4.4, 'Avenir Next', ink, 'left', 700)
  if (rated) { x.save(); x.translate(m + 64, t / 2); const s = Math.min(1, (t - 2) / 17); x.scale(s, s); P.sticker(x, 0, 8.4, 13.4, f.rating, f.seed); x.restore() } x.restore()
}
const isDrawn = (i) => i % 7 === 1 || i % 7 === 6
export function can3(i, o = {}) {
  const f = o.f ?? roll3(i); const d = o.drawn ?? isDrawn(i); const bare = S.bare
  return can(i, { ...o, f, tinOf: o.tinOf ?? [0, 1, 6, 3, 0, 1, 6, 2][i % 8], paint: (x, w, L) => (o.flat ? bandFlat : bandUp)(f, w, L, d, !bare)(x) })
}
/** A stack: the rims look to the reader, and each can lies on the one below. */
export function stack3(list, o = {}) { const g = new Group(); let y = 0; for (const i of list) { const c = can3(i, { ...o, flat: true }); const t = c.userData.w; const h = new Group(); c.rotation.z = Math.PI / 2; c.position.set(2 * CAN.r, 0, 0); h.add(c); h.position.set((hash(i, 4, 4) - 0.5) * 3, y, (hash(i, 5, 4) - 0.5) * 3); g.add(h); y += t + 0.3 } g.userData = { w: 2 * CAN.r + 2, h: y, d: 2 * CAN.r }; return g }
export const FIN = { t: 3, h: 126, d: 176 }
/** The separator: a thin fin of enameled steel that stands in the rails. Cans lean on it. Its front edge is round and pale, so it reads as a line. */
export function fin(color = '#efe3c4') { const g = new Group(); const p = slab(FIN.d, FIN.h, FIN.t, gloss(color, { shelf: true, rough: 0.4 }), [54, 8, 3, 3], { bevel: 1.2 }); p.rotation.y = Math.PI / 2; put(g, p, 0, 0, 0); g.userData = { w: FIN.t }; return g }
/** Cans between two separators. All of them lean at the same angle on the left one. The rest of the space is free. */
export function rack(parent, items, left, right, y, { back = 6, gap = 0.6 } = {}) {
  const w = items.reduce((a, c) => a + c.userData.w + gap, 0); const free = right - left - w; const a = Math.max(0, Math.min(0.055, (free - 1.5) / FIN.h)); let x = left + 0.8 + Math.sin(a) * FIN.h
  for (const c of items) { c.position.set(x, y, -back - hash(x, 2, 2) * 3); c.rotation.z = a; parent.add(c); x += (c.userData.w + gap) / Math.cos(a) } return x
}
export { CAN }
