// Sketch code, not product code. The lever of the films: a crank moves a loop of film, and the loop goes through two slots into the cabinet.
import { ExtrudeGeometry, Shape } from 'three'
import * as P from './paint.js'
import { Group, brassy, card, chrome, cyl, gloss, lathe, put, ring, slab, soft } from './kit3.js'
import { measured, mesh, solid } from './things.js'

const ORANGE = '#e2591b'
const BROWN = '#7a3d17'
/** A piece of clear amber film with its holes. It says nothing, so it has no number. `turn`: it goes to the left from its right end. */
function strip(g, h, a, b, c, turn = 0) { const s = card(14, h, (k, ww, hh) => { P.rect(k, 0, 0, ww, hh, BROWN); for (let q = 1.6; q < hh; q += 3.8) for (const e of [0.9, ww - 2.9]) { k.fillStyle = '#f3e2bd'; k.beginPath(); k.roundRect(e, q, 2, 1.7, 0.4); k.fill() } for (let q = 0; q < hh; q += 7.6) { P.rect(k, 3.7, q + 0.5, ww - 7.4, 6.6, '#b8651f'); P.rect(k, 3.7, q + 0.5, ww - 7.4, 2, 'rgba(255,220,160,.35)') } }, { t: 0.4, k: 12, rough: 0.25, coat: 0.7 }); return put(g, s, a, b, c, turn) }
/** The bar that turns the film by a quarter, as in a projector. The film goes up, over the bar, and to the left. */
function bend(g, y, z, out, m) {
  const s = new Shape(); s.moveTo(5, y); s.lineTo(19, y); s.lineTo(5, y + 14); s.lineTo(5, y); const t = new ExtrudeGeometry(s, { depth: 0.4, bevelEnabled: false }); put(g, mesh(measured(t), soft({ color: '#9a531b', surface: 'paint', rough: 0.25, coat: 0.7 })), 0, 0, z - 0.4); strip(g, out + 5, 5, y, z, Math.PI / 2)
  const bar = cyl(2.7, 26, m); bar.rotation.z = Math.PI / 4; put(g, bar, 12.6, y + 7.6, z + 0.6, Math.PI / 4); for (const e of [-1, 1]) { const q = cyl(4, 2, m); put(g, q, 12.6 - e * 9.4, y + 7.6 + e * 9.4, z + 0.6, Math.PI / 4) }
  // The slot has a chrome mouth at the side of the cabinet.
  put(g, slab(8, 25, 46, m, 2.4, { bevel: 1.2 }), -out, y - 5.5, 14); put(g, solid(0.5, 17, 3.4, soft({ color: '#0c0705', rough: 1 }), 0.1), -out + 7.8, y - 1.5, z + 1.6)
}
const screwX = (g, x, y, z, m) => { put(g, cyl(3.6, 1.6, m, 'x'), x + 0.8, y, z); put(g, cyl(2.4, 2.6, m, 'x', 2.4, 6), x + 2.6, y, z) }
/** The crank, the loop, and the scale. `out` is the way from the left edge of the plate to the cabinet. */
function works(way, out, word) {
  const g = new Group(); const w = 46; const enamel = gloss('#f0e4c6'); const m = chrome(); const orange = gloss(ORANGE, { rough: 0.25 }); const petrol = gloss('#143a40', { rough: 0.3 })
  put(g, slab(w + 6, 134, 4, m, 11, { bevel: 1.4 }), -3, -67, -2); put(g, slab(w, 128, 5, petrol, 8, { bevel: 1.6 }), 0, -64, 2); put(g, slab(35, way - 50, 3, petrol, 6), -0.5, 58, -8.4)
  for (const [a, b] of [[5.5, 57], [w - 5.5, 57], [5.5, -57.5], [w - 5.5, -57.5]]) { put(g, lathe([[0, 1.5], [1.6, 1.3], [2.5, 0]], m, 'z', 24), a, b, 2); put(g, solid(3.8, 0.5, 0.3, soft({ color: '#3a3734' }), 0), a - 1.9, b - 0.25, 3.6) }
  // One end of the loop leaves at the top, and the other end leaves below it.
  const high = way - 26; const low = way - 74; strip(g, high - 14, 5, 14, 7); bend(g, high, 7, out, m); strip(g, low - 14, 5, 14, -7.5); bend(g, low, -7.5, out, m)
  put(g, cyl(7.2, 15, m, 'x'), 12, 14, 0); for (const e of [5.4, 18.6]) for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; put(g, solid(0.9, 1.1, 2, m, 0.2, 1), e - 0.45, 14 + Math.sin(a) * 7.6 - 0.5, Math.cos(a) * 7.6 + 1) }
  put(g, slab(8, way - 82, 2.4, enamel, 3), 23.5, 68, -4); for (let i = 0; i <= 16; i++) put(g, solid(i % 4 ? 2.6 : 4.8, 0.7, 0.3, soft({ color: '#2a1c14' }), 0), 24.4, 72 + (i * (way - 91)) / 16, -3.7)
  const arrow = cyl(5.4, 3, orange, 'z', 5.4, 3); arrow.scale.set(1, 0.8, 1); put(g, arrow, 34, 72 + (way - 91) * 0.86, -1, Math.PI / 2)
  const hub = [23, -10]; put(g, lathe([[0, 9], [7, 8.6], [8, 7], [8.4, 3], [12.5, 2.4], [14, 0]], m, 'z'), ...hub, 2); put(g, ring(17, 0.6, enamel), ...hub, 2.2)
  const arm = new Group(); put(arm, slab(39, 9, 3.4, m, 4.4), 0, -4.5, 0); put(arm, lathe([[0, 25], [6, 24.4], [9.2, 21], [10, 16], [8.6, 10], [5, 5.4], [3.4, 3], [3.4, 0]], orange, 'z'), 34, 0, 0); put(g, arm, ...hub, 13.4, 0.5)
  if (word) { put(g, slab(41, 21, 2, m, 2.4), 2.5, -51, 3.6); put(g, card(37, 17, (k, a, b) => { P.paper(k, a, b, '#fbf2da', 3); P.text(k, word, a / 2, b / 2 + 0.6, 13.6, P.F.type, P.INKS.INK, 'center') }, { t: 0.4, k: 14 }), 4.5, -49, 4) }
  return g
}
/** The lever at the side of the walnut cabinet. `side` is the outer side of the cabinet. */
export function leverFilms(side, x, y, top) {
  const g = new Group(); const z = -10; const m = chrome({ rough: 0.28 }); const out = x - side; put(g, works(top - y, out, '4/53'), x, y, z)
  // A chrome plate with four screws is on the side of the cabinet. Two arms carry the lever.
  put(g, slab(3.6, 82, 62, m, 1.4, { bevel: 0.8 }), side, y - 46, -4); for (const b of [y - 38, y + 28]) for (const c of [-34, -56]) screwX(g, side + 3.6, b, c, brassy())
  for (const b of [y - 34, y + 12]) { put(g, slab(out + 10, 14, 5, m, 2.4, { bevel: 1.4 }), side + 1, b, z - 5.6); put(g, slab(5, 14, 16, m, 1.6, { bevel: 1 }), side + 0.6, b, z - 5.6); put(g, lathe([[0, 2.2], [2.4, 1.8], [3.2, 0]], brassy(), 'z', 28), side + 10.6, b + 7, z - 5.6) }
  return g
}
/** The small lever at the right post of the trolley. Brass clamps hold it, and the film goes into a chrome guide at the post. */
export function cartLeverFilms(post, x, y) {
  const g = new Group(); const s = 0.52; const m = brassy(); const w = works(176, (x - post - 5) / s, null); w.scale.setScalar(s); put(g, w, x, y, -10)
  for (const b of [y - 24, y + 14]) { put(g, cyl(9, 11, m), post, b, -12); put(g, slab(x - post + 6, 8, 3.4, m, 2, { bevel: 1 }), post, b - 4, -11.6) } for (const b of [y + (176 - 19) * s, y + (176 - 67) * s]) put(g, cyl(8.2, 15, m), post, b, -12); return g
}
