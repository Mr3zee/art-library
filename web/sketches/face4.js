// Sketch code, not product code. Face-out: an item stands with its front cover to the reader.
import * as P from './paint.js'
import { can3, roll3 } from './cans3.js'
import { Group, brassy, put, tube } from './kit3.js'
import { case3 } from './games3.js'
import { cover } from './photo.js'
import { travelCase } from './series3.js'
import { S, book, matter, ribbon, solid, texture } from './things.js'

/** Turns a standing item by a quarter about the vertical axis. Its origin is the lower left front corner again. */
export function turnOut(o, { z = 0 } = {}) { const g = new Group(); const { w, h, d } = o.userData; o.rotation.y = -Math.PI / 2; o.position.set(0, 0, -w + z); g.add(o); g.userData = { w: d, h, d: w, faced: true }; return g }
const bare = (make) => { const b = S.bare; S.bare = true; const r = make(); S.bare = b; return r }
export const gameOut = (i, platform) => {
  const g = turnOut(bare(() => case3(i, { platform, front: true, shelf: false }))); const { w, h } = g.userData; put(g, ribbon(12, h, ['read', 'reading', 'unread', 'postponed'][i % 4], 24), w - 20, 0, 0)
  // The rating sticker keeps its place at the lower edge.
  put(g, solid(15, 15, 0.3, matter({ map: texture(P.canvas(15, 15, 12, (x) => { P.rect(x, 0, 0, 15, 15, '#fbf3dc'); P.sticker(x, 7.5, 15, 14, 7 + (i % 11) / 4, i) })), rough: 0.8, shelf: false }), 0), w - 19, 4, 0.5); return g
}
const INK = ['#e3c27a', '#f0e6cc']
/** The front of a cloth book: a frame, the title, a small picture, and the author. */
const bookFront = (i, title, by, color) => (x, w, h) => {
  P.rect(x, 0, 0, w, h, color); const dark = P.lum(color) > 0.5; const ink = dark ? '#33271b' : INK[i % 2]; const kind = i % 3
  if (kind === 0) { x.drawImage(cover({ ...roll3(i + 4), title, by }, w / h, false), 0, 0, w, h); const q = P.words(x, title, w - 24, 20, P.F.modern, { max: 3 }); q.lines.forEach((l, j) => P.text(x, l, w / 2, h * 0.68 + j * q.size * 1.12, q.size, P.F.modern, '#f7edd8', 'center', 700)); P.text(x, by, w / 2, h * 0.93, 8.4, P.F.old, '#f7edd8', 'center', 600); return }
  x.strokeStyle = ink; x.lineWidth = 0.9; x.strokeRect(9, 9, w - 18, h - 18); x.lineWidth = 0.35; x.strokeRect(11.4, 11.4, w - 22.8, h - 22.8)
  const q = P.words(x, title, w - 40, 17, [P.F.old, P.F.modern, P.F.geo][i % 3], { max: 3 }); q.lines.forEach((l, j) => P.text(x, l, w / 2, h * 0.2 + j * q.size * 1.14, q.size, [P.F.old, P.F.modern, P.F.geo][i % 3], ink, 'center', 600))
  x.save(); x.beginPath(); if (kind === 1) x.arc(w / 2, h * 0.58, w * 0.23, 0, 7); else x.rect(w * 0.27, h * 0.44, w * 0.46, h * 0.28); x.clip(); P.art(x, w, h, 700 + i, P.PALETTES[i % 14], i % 12); x.restore(); P.text(x, by, w / 2, h - 24, 8, P.F.old, ink, 'center', 600)
}
export function bookOut(i, title, by, color = ['#27404a', '#6b2f45', '#8a5a24', '#2d4a3c'][i % 4]) { return turnOut(bare(() => book(i, { back: color, front: bookFront(i, title, by, color), status: undefined, shelf: false, k: 6 }))) }
/** A plate stand of brass wire: two feet with a hook in front, and a back that leans. It belongs to the can and comes with it. */
export function plateStand(r) {
  const g = new Group(); const m = brassy({ rough: 0.24 })
  for (const x of [r - 44, r + 44]) g.add(tube([[x, 25, 8], [x, 16, 10], [x, 5, 8], [x, 1.6, 0], [x, 1.6, -40], [x, 10, -47], [x, 60, -50], [x, 112, -55]], 1.5, m, 10)); g.add(tube([[r - 44, 1.7, -30], [r, 1.7, -30], [r + 44, 1.7, -30]], 1.4, m), tube([[r - 44, 88, -53], [r, 96, -53.6], [r + 44, 88, -53]], 1.4, m)); return g
}
/** A film can that is face-out: a disc on the stand. It leans back by 7 degrees. */
export function canOut(i) {
  const c = can3(i, { face: true, shelf: false }); const { w, h, d } = c.userData; const g = new Group(); const lean = new Group(); c.rotation.y = -Math.PI / 2; c.position.set(0, 0, -w); lean.add(c); lean.rotation.x = -0.12; lean.position.set(0, 3.4, 4); g.add(lean, plateStand(d / 2)); g.userData = { w: d + 6, h, d: 60, faced: true }; return g
}
/** The travel case of a series: its wide side has a pasted poster. */
export function seriesOut(s) {
  const c = travelCase(s, { shelf: false }); const { w, d } = c.userData; const f = { ...roll3(s.seed % 50), title: s.title, by: `${s.n} seasons`, scene: s.scene ?? roll3(s.seed % 50).scene, seed: s.seed }; const q = [118, 160]; const p = solid(q[0], q[1], 0.6, matter({ map: texture(P.canvas(...q, 7, (x, a, b) => { x.drawImage(cover(f, a / b), 0, 0, a, b); P.wear(x, a, b, s.seed, 1.2) })), rough: 0.6, relief: 0.8, shelf: false }), 0); p.rotation.y = Math.PI / 2; put(c, p, w + 0.7, 19, -d / 2 + q[0] / 2); return turnOut(c)
}
