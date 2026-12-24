// Sketch code, not product code. The low cabinet of the photo of about 2000, measured from the photo. All numbers are real millimeters: 1190 × 630 × 360.
import { BufferAttribute, BufferGeometry, MeshStandardMaterial } from 'three'
import { Group, chrome, lathe, put, range, soft } from './kit3.js'
import { lacquer4 } from './gloss4.js'
import { measured, mesh, solid } from './things.js'

export const REAL = { w: 1190, h: 630, d: 360, lid: 27, bar: 18, leg: 199, side: 24, middle: 27 }
export const silver = () => new MeshStandardMaterial({ color: '#c2c7c9', roughness: 0.42, metalness: 0.5 })
const dark = () => soft({ color: '#1c0204', rough: 1 })
/** A sheet with sharp folds. The fold is so small that it is only a line of light. */
export const sheet4 = (w, h, d, m, fold = 0.42) => solid(w, h, d, m, fold, 2)
/** One vent: a hood that is pressed out of the sheet with flat sides, and a dark slot below it. */
function hood(w, h, out, m) {
  const e = h * 0.45; const [A, B, C, D, E, G] = [[0, h, 0], [w, h, 0], [e, 0, out], [w - e, 0, out], [0, 0, 0], [w, 0, 0]]; const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(Float32Array.from([A, C, D, A, D, B, A, E, C, B, D, G, E, G, D, E, D, C].flat()), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(36), 2)); g.computeVertexNormals(); return mesh(measured(g), m)
}
export function louvers4(g, x, y, z, w, n, step, m = lacquer4()) { for (let i = 0; i < n; i++) { put(g, solid(w - step * 0.3, step * 0.17, 0.12, dark(), 0), x + step * 0.15, y + i * step - step * 0.17, z + 0.14); put(g, hood(w, step * 0.5, step * 0.27, m), x, y + i * step, z + 0.02) } }
/** The round cylinder lock: a wide ring, a disc, and the slot of the key. */
export function lock4(g, x, y, z, r, turn = 0.9) { const m = chrome({ rough: 0.24 }); put(g, lathe([[0, r * 0.5], [r * 0.5, r * 0.5], [r * 0.56, r * 0.36], [r * 0.66, r * 0.36], [r * 0.74, r * 0.62], [r * 0.92, r * 0.52], [r, r * 0.2], [r, 0]], m, 'z', 64), x, y, z); const s = solid(r * 0.16, r * 0.62, 0.3, dark(), 0); s.geometry.translate(-r * 0.08, -r * 0.31, 0); put(g, s, x, y, z + r * 0.52, turn) }
/** The cabinet. `s` is its scale. Its origin is the lower left front corner of the body. `extra` puts a label on a door. */
export function cabinet4(s, extra) {
  const g = new Group(); const q = REAL; const m = lacquer4(); const st = silver(); const box = (x, y, w, h, d, z, k, fold) => put(g, sheet4(w * s, h * s, d * s, k, fold), x * s, y * s, z * s); const D = q.d
  // The frame of square tube: the legs go up beside the bar, as in the photo.
  for (const x of [3, q.w - 25]) for (const z of [-3, -D + 25]) box(x, 0, 22, q.leg - 1, 22, z, st, 0.3)
  for (const z of [-3, -D + 25]) box(25, q.leg - q.bar, q.w - 50, q.bar - 1, 22, z, st, 0.3); for (const x of [3, q.w - 25]) box(x, q.leg - q.bar, 22, q.bar - 1, D - 50, -25, st, 0.3)
  // The body: folded sheets around two flush doors, and dark gaps of 3 mm.
  const y0 = q.leg; const top = q.h - q.lid; const H = top - y0; box(2, y0, q.w - 4, H - 1, D - 8, -8, dark(), 0); for (const [x, w] of [[1, q.side], [(q.w - q.middle) / 2, q.middle], [q.w - 1 - q.side, q.side]]) box(x, y0, w, H - 1, x > 10 && x < 900 ? 20 : D - 2, 0, m); box(1 + q.side, y0, (q.w - q.middle) / 2 - q.side - 1, 5, 20, 0, m); box((q.w + q.middle) / 2, y0, (q.w - q.middle) / 2 - q.side - 1, 5, 20, 0, m)
  const dw = (q.w - q.middle) / 2 - q.side - 1 - 6; const dh = H - 5 - 9; const at = [1 + q.side + 3, (q.w + q.middle) / 2 + 3]
  range(2, 0, (i) => { const x = at[i]; const y = y0 + 8; box(x, y, dw, dh, 14, 0, m); const door = new Group(); put(g, door, x * s, y * s, 0); const step = 25.2; for (const f of i ? [0.197, 0.6] : [0.199, 0.602]) louvers4(door, f * dw * s, (dh * 0.835 - 4 * step) * s, 0, 105 * s, 5, step * s, m); lock4(door, (i ? 0.045 : 0.955) * dw * s, dh * 0.53 * s, 0, 16.5 * s, i ? -0.7 : 0.7); extra?.(door, i, dw * s, dh * s) })
  // The top: one folded sheet, with a small overhang and a shadow line below it.
  box(-3, q.h - q.lid + 1.5, q.w + 6, q.lid - 1.5, D + 4, 3, m); g.userData = { w: q.w * s, h: q.h * s, d: D * s }; return g
}
