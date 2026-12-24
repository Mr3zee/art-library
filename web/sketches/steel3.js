// Sketch code, not product code. The furniture of the games room: red high-gloss sheet steel for a home of about 2000.
import { ExtrudeGeometry, Path, Shape } from 'three'
import * as P from './paint.js'
import { Group, card, chrome, gloss, lathe, put, range, slab, soft, steel } from './kit3.js'
import { RED, lacquer } from './gloss3.js'
import { measured, mesh, solid } from './things.js'

export { RED }
export const red = () => lacquer()
const black = () => soft({ color: '#120304', rough: 1 })
const round = (s, x, y, w, h, r) => { s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2); s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5); return s }
/** A tube of folded sheet steel that is open at the front: round outer corners, and a soft fold around the opening. `cells` are the openings: [x, y, w, h]. */
export function shell(w, h, d, cells, m = red(), { r = 9, inner = 4, fold = 2.6 } = {}) {
  const s = round(new Shape(), fold, fold, w - 2 * fold, h - 2 * fold, r - fold); for (const [x, y, ww, hh] of cells) s.holes.push(round(new Path(), x - fold, y - fold, ww + 2 * fold, hh + 2 * fold, inner + fold))
  const g = new ExtrudeGeometry(s, { depth: d - 2 * fold, bevelEnabled: true, bevelSize: fold, bevelThickness: fold, bevelSegments: 7, curveSegments: 16 }); g.translate(0, 0, -d + fold); return mesh(measured(g), m)
}
/** One group of vents: the sheet is cut and pressed out, so each vent is a small round hood above a dark slot. */
export function louvers(g, x, y, z, w, n = 5, step = 9.4, m = red()) { for (let i = 0; i < n; i++) { put(g, slab(w - 1, 2.6, 0.3, black(), 1.2, { bevel: 0.1, seg: 1 }), x + 0.5, y + i * step - 0.4, z + 0.25); const h = slab(w, step * 0.48, 2.4, m, step * 0.22, { bevel: 1.1, seg: 6 }); h.rotation.x = 0.4; put(g, h, x, y + i * step + 1.4, z + 2.2) } }
/** A small round cylinder lock. A quarter turn opens it. */
export function lock(g, x, y, z, r = 6, turn = 0.5) { const m = chrome({ rough: 0.2 }); put(g, lathe([[0, 3.4], [r * 0.6, 3.4], [r * 0.68, 2.6], [r * 0.76, 3.8], [r * 0.94, 3.4], [r * 1.04, 1.6], [r * 1.06, 0]], m, 'z', 64), x, y, z); const s = solid(1.3, r * 0.86, 0.5, black(), 0.3); s.geometry.translate(-0.65, -r * 0.43, 0); put(g, s, x, y, z + 3.9, turn) }
/** A printed strip in a silver frame that is folded from steel. */
export function strip3(t, w, h, size = h * 0.62, back = '#f7f9f9') { const g = new Group(); put(g, slab(w + 5, h + 4, 2, steel(), 2), -2.5, -2, 0); put(g, card(w, h, (k, a, b) => { P.rect(k, 0, 0, a, b, back); P.text(k, t, a / 2, b / 2 + 0.4, size, 'Avenir Next', '#16262a', 'center', 700) }, { t: 0.5, k: 12, rough: 0.5 }), 0, 0, 0.5); return g }
/** A flat door that is flush with the body: soft edges, two groups of vents in its upper part, and a lock at its inner edge. */
export function door3(w, h, { lockAt = 1, vents = 5, step = h * 0.066, text } = {}) {
  const g = new Group(); put(g, slab(w, h, 10, red(), 2.4, { bevel: 1.8, seg: 8 }), 0, 0, 0); const vw = w * 0.2; const y = h * 0.84 - (vents - 1) * step - step * 0.5; for (const c of [0.29, 0.69]) louvers(g, w * (lockAt > 0 ? c : 1 - c) - vw / 2, y, 0, vw, vents, step); lock(g, lockAt > 0 ? w - 11 : 11, h * 0.52, 0); if (text) put(g, strip3(text, 112, 17, 13.5, text[0] === '+' ? '#5fd6e0' : undefined), w / 2 - 56, 13, 0.6); return g
}
/** The low cabinet of the photo: a body with two flush doors, a thin top with a small overhang, and a low silver frame with slim square legs. */
export function lowCabinet(w, floor, h, { d = 208, words = [], front = 14, leg = 40 } = {}) {
  const g = new Group(); const m = red(); const st = gloss('#c3c8ca', { rough: 0.4, coat: 0.4, relief: 0.1 }); const low = floor + leg; const H = h - leg - 11; const f = 10; const gap = 1.7; const dw = (w - 3 * f - 4 * gap) / 2; const dh = H - 6 - 2 * gap
  put(g, slab(w, 8, 10, st, 1.4, { bevel: 1 }), 0, low - 8, front); put(g, slab(w, 8, 10, st, 1.4, { bevel: 1 }), 0, low - 8, front - d + 10); for (const x of [0, w - 10]) { put(g, solid(10, 8, d - 20, st, 1), x, low - 8, front - 10); for (const z of [front, front - d + 10]) put(g, slab(10, leg - 8, 10, st, 1.4, { bevel: 1 }), x, floor, z) }
  put(g, shell(w, H, d - 2, range(2, 0, (q) => [f + q * (dw + 2 * gap + f), 3, dw + 2 * gap, dh + 2 * gap]), m, { r: 4, inner: 2.4, fold: 1.4 }), 0, low, front - 0.6); put(g, solid(w - 8, H - 8, 3, black(), 0), 4, low + 4, front - 13)
  range(2, 0, (q) => put(g, door3(dw, dh, { lockAt: q ? -1 : 1, text: words[q] }), f + gap + q * (dw + 2 * gap + f), low + 3 + gap, front - 0.4))
  put(g, slab(w - 5, 1.6, d - 6, black(), 0.4, { bevel: 0.2 }), 2.5, low + H - 0.2, front - 3); put(g, slab(w + 7, 9.6, d + 7, m, 4.4, { bevel: 3.4, seg: 8 }), -3.5, low + H + 1.4, front + 5.5); return g
}
/** The width of the sheet beside an opening. Two units beside each other have a gap of 1 mm. */
const SHEET = 11
/**
 * The cabinets of the games: two low cabinets with doors, and on each one two open units of the same steel. The outer size is the one of the film cabinet.
 */
export function lockers({ top, floor, bays, boards, cell, doors = false }) {
  const g = new Group(); const D = 194; const m = red(); const inside = soft({ color: '#c9cdca', surface: 'paint', rough: 0.5, relief: 0.3 }); const words = [['Catalog A – M', 'Catalog N – Z'], ['+ New game', 'Light table']]
  bays.forEach((b, n) => {
    const W = 440 + 2 * SHEET; const x = b.left - SHEET; put(g, lowCabinet(W, floor, boards[1] - 10.4 - floor, { words: words[n] }), x, 0, 0); g.children.at(-1).children.forEach((o) => { void o })
    boards.forEach((y) => {
      const H = 205 + 20; put(g, shell(W, H, D, [[SHEET, 10, cell + 1, 205], [SHEET + cell + 12, 10, 440 - cell - 12, 205]], m), x, y - 10, -4)
      put(g, solid(W - 10, H - 10, 2, inside, 0), x + 5, y - 5, -D - 1); for (const [a, w] of [[0, cell + 1], [cell + 12, 440 - cell - 12]]) { put(g, solid(w - 0.6, 0.6, D - 12, inside, 0), b.left + a + 0.3, y, -11); for (const q of [0, w - 0.6]) put(g, solid(0.6, 203, D - 12, inside, 0), b.left + a + q, y + 1, -11) }
      if (doors) put(g, door3(214, 200, { lockAt: 1 }), b.left + cell + 10, y + 2, 8)
    })
    put(g, slab(W - 5, 1.6, D - 6, black(), 0.4, { bevel: 0.2 }), x + 2.5, top + 10, -7); put(g, slab(W + 6, 9, D + 8, m, 4.2, { bevel: 3.2, seg: 8 }), x - 3, top + 11.4, 1)
  }); return g
}
/** The upper side of the cabinet, where the friends' book stands. */
export const TOP = 20.4
/** The right outer side of the cabinet, from the right edge of its bay. */
export const SIDE = SHEET
