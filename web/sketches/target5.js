// Sketch code, not product code. The frame of view 3 with the wishlist and the crate inside it: three placements. All sizes are millimeters.
import { WALL_Z } from '../src/world/objects/parts.ts'
import { Group, cyl, gloss, put, range, ring, steel } from './kit3.js'
import { duster3, phone3, spare3 } from './objects3.js'
import { cartPanel, panel3 } from './panel3.js'
import { corner3 } from './rooms3.js'
import { bare } from './scenes3.js'
import { case3 } from './games3.js'
import { turnOut } from './face4.js'
import { friends4 } from './friends4.js'
import { strip3 } from './steel3.js'
import { lacquer5, silver5 } from './steel5.js'
import { BASE, FRONT, LID5, PITCH, cabinetAt, calm, house5, lamp5, lift5, smudge } from './room5.js'
import { S, solid } from './things.js'

/** The cabinet is 130 mm farther to the right than before, so its lid has a free end beside the boxes. */
const CAB5 = 0
export const TARGET = { x: 730, y: 985, height: 800 }
/** The right column: a rack or a box of 250 mm. */
const COL = { x: 1205, w: 250 }
const row = (g, from, n, x, y, z, w) => { let a = x; const items = []; bare(() => range(n, from, (i) => i).forEach((i) => { const c = case3(i, { shelf: false }); if (a + c.userData.w > x + w) return; put(g, c, a, y, z); items.push(c); a += c.userData.w + 0.7 })); return items.length }
/** The small panel of the wishlist. A steel bracket holds it at the wall. */
function rackPanel(x, y) { const g = new Group(); const p = calm(cartPanel(0, 12, 0, 0, { row: 1, total: 4 })); const q = p.children[0]; put(g, q, 0, 0, 40); q.scale.setScalar(1.1); put(g, solid(20, 60, 18, silver5(), 1), 16, 18, 20); g.position.set(x, y, WALL_Z); return g }
/** A wall rack of red steel. Its trays hang on two silver rails, and each tray holds one row. */
function rack5(tiers) {
  const g = new Group(); const m = lacquer5(); const st = silver5(); const { x, w } = COL; const z = WALL_Z + 160; let n = 0; const [bottom, top] = [330, 2700]; for (const a of [44, w - 60]) put(g, solid(16, top - bottom, 10, st, 1), x + a, bottom, WALL_Z + 10.2)
  tiers.forEach((y, i) => { put(g, solid(w, 5, 148, m, 1.5, 6), x, y - 5, z); put(g, solid(w, 30, 4, m, 1.5, 6), x, y - 5, z); put(g, solid(w, 118, 4, m, 1.5, 6), x, y, z - 144); for (const a of [0, w - 4]) put(g, solid(4, 60, 140, m, 1.2, 6), x + a, y, z - 4); n += row(g, 90 + i * 19, 20, x + 6, y + 0.4, z - 5, w - 12); put(g, smudge(w - 20, 200, 24, 0.36), x + 10, y - 16, WALL_Z + 1.2) })
  put(g, strip3('Wishlist', 104, 19, 15.4), x + w / 2 - 52, tiers.at(-1) - 0.5, z + 0.8); g.userData.n = n; return g
}
/** One more black column with a red edge, beside the boxes of the library. */
function column5() {
  const g = new Group(); const m = gloss('#191b1d', { rough: 0.5, coat: 0.25, relief: 0.35 }); const r = lacquer5(); const { x, w } = COL; let n = 0; const st = silver5(); for (const e of [-22, 10]) put(g, solid(12, 2400, 12.6, st, 1), x + w / 2 + e, 330, WALL_Z + 12.6)
  for (let i = -1; i < 4; i++) { const y = BASE + i * PITCH; const add = (a, b, ww, hh, dd, z, k = m) => put(g, solid(ww, hh, dd, k, 0.9, 4), x + a, y + b, z); add(0, -17, w, 17, 154, FRONT); add(0, 199, w, 12, 154, FRONT); add(0, 0, 9, 199, 154, FRONT); add(w - 9, 0, 9, 199, 154, FRONT); add(9, 0, w - 18, 199, 5, FRONT - 149); add(-0.5, -17.5, 9.5, 229, 6, FRONT + 5, r); add(9, 199, w - 8.5, 12.5, 6, FRONT + 5, r); put(g, solid(60, 150, 5.3, steel(), 1), x + w / 2 - 30, y + 24, WALL_Z + 18); if (i > -1 && i < 3) { n += row(g, 90 + i * 19, 20, x + 11, y, FRONT - 6, w - 22); put(g, strip3('Wishlist', 104, 18, 15), x + w / 2 - 52, y - 17.4, FRONT + 0.6) } put(g, smudge(w - 20, 208, 26, 0.42), x + 10, y - 16, WALL_Z + 1.2) }
  g.userData.n = n; return g
}
/** Games that stand in the crate with the cover to the reader, as records in a box. Their upper ends lean back. */
const inside = (g, x, y, z, n, w) => bare(() => { for (let i = n - 1; i >= 0; i--) { const o = turnOut(case3([5, 2, 11, 7, 9, 3][i % 6], { front: true, shelf: false, platform: ['x360', 'ps2', 'switch', 'ps4', 'wii', 'ps3'][i % 6] })); const lean = new Group(); put(lean, o, (w - o.userData.w) / 2, 0, 0); lean.rotation.x = -0.12; put(g, lean, x, y, z - 6 - i * 17) } })
/** "Give away" with its ring. A pull at the ring opens the bottom. `kind`: a steel box or a wire basket. */
function crate(kind, x, y, z, { w = 215, h = 140, d = 250 } = {}) {
  const g = new Group(); const m = kind === 'wire' ? lacquer5() : gloss('#a80c1e', { rough: 0.42, coat: 0.12 }); const st = silver5()
  if (kind === 'wire') { const r = 1.5; for (let i = 0; i <= 12; i++) { const a = x + (i / 12) * (w - 3) + r; for (const c of [z, z - d]) put(g, cyl(r, h, st), a, y + h / 2, c); put(g, cyl(r, d, st, 'z'), a, y + r, z - d / 2) } for (let i = 0; i <= 6; i++) { const b = y + (i / 6) * (h - 3) + r; for (const c of [z, z - d]) put(g, cyl(i === 6 ? 3 : r, w, st, 'x'), x + w / 2, b, c); for (const a of [x, x + w]) put(g, cyl(i === 6 ? 3 : r, d, st, 'z'), a, b, z - d / 2) } for (let i = 1; i < 9; i++) for (const a of [x, x + w]) put(g, cyl(r, h, st), a, y + h / 2, z - (i / 9) * d); for (const a of [40, w - 56]) put(g, solid(16, 40, z - d - WALL_Z, m, 1), x + a, y + h - 34, z - d - 1) } else {
    for (const [a, c, ww, dd] of [[0, 0, w, 4], [0, -d + 4, w, 4], [0, -4, 4, d - 8], [w - 4, -4, 4, d - 8]]) { put(g, solid(ww, h, dd, m, 1.4, 6), x + a, y, z + c); put(g, solid(ww + 2, 6, dd + 2, st, 1.2), x + a - 1, y + h, z + c + 1) } put(g, solid(w - 8, 3, d - 8, m, 0), x + 4, y, z - 4) }
  put(g, strip3('Give away', 112, 20, 15.4), x + w / 2 - 56, y + h - 48, z + 2.4); put(g, cyl(6, 5, st, 'z'), x + w / 2, y + 44, z + 4); put(g, ring(15, 2.6, steel({ rough: 0.24 })), x + w / 2, y + 28, z + 7)
  inside(g, x + 5, y + 6, z - 12, 6, w - 10); return g
}
export const PLACES = {
  rack: { name: '1  Rack on the wall, crate on the lid', items: (all) => ({ wish: rack5([700, 944, 1188]), panel: rackPanel(1128, 898), crate: crate('steel', 957, LID5 + 0.4, 165, { w: 202 }), rest: [1068, 1252], term: 1012, phone: [1112, 1098], sign: [1062, 1056], spare: [1112, 1020], friends: 330, all }) },
  column: { name: '2  A black column with a red edge, wire basket', items: (all) => ({ wish: column5(), panel: rackPanel(1128, 898), crate: crate('wire', 970, 692, WALL_Z + 200, { h: 150, d: 180 }), rest: [1068, 1252], term: 1012, phone: [1112, 1098], sign: [1062, 1056], spare: [1112, 1020], friends: 330, all }) },
  hook: { name: '3  One red unit: the crate hangs below the rack', items: (all) => ({ wish: rack5([946, 1190]), panel: rackPanel(1128, 898), crate: crate('steel', COL.x + 17, 686, WALL_Z + 216, { h: 140, d: 200 }), rest: [1068, 1252], term: 1012, phone: [1112, 1098], sign: [1062, 1056], spare: [1112, 1020], dust: [1010, 962], friends: 856, all }) },
}
/** The text of the spare label needs 5% more to have 11 px at the wall. */
const big = (o, [x, y]) => { o.scale.set(1.05, 1.05, 1); o.position.set(-0.05 * x, -0.05 * y, 0); return o }
/** The lamp is 207 mm wide here, so that it covers no game of the wishlist. */
const small = (o, [x, y]) => { o.scale.setScalar(0.9); o.position.set(0.1 * x, 0.1 * y, 0.1 * WALL_Z); return o }
/** The room in the frame. `place` is one of the three placements. */
export function target5(all, { place = 'rack', night = false, moments, plan } = {}) {
  S.night = night; const o = PLACES[place].items(all); const lift = lift5({ plan, moments, terminal: false }); const ts = (moments ?? [0]).map((t) => { const p = new Group(); const q = put(p, calm(panel3({ row: 4 + t, moving: t % 1 ? 1 : 0 })), 971, o.term ?? 1140, WALL_Z + 44); q.scale.setScalar(1.1); for (const y of [30, 170]) put(p, solid(30, 14, 15, silver5(), 1), 991, (o.term ?? 1140) + y, WALL_Z + 15); lift.add(p); return p })
  lift.userData.terminals = ts; const { set, rows } = lift.userData; void rows; lift.userData.set = (k) => { set(k); ts.forEach((p, i) => { p.visible = i === k }) }; lift.userData.set(0)
  const sign = corner3(0, 'Films', -1); sign.position.set(o.sign[0], o.sign[1] - 731, 0); const parts = { house: house5({ surface: 'roller', palette: 'white' }), lift, cabinet: cabinetAt(CAB5), wish: o.wish, panel: o.panel, crate: o.crate, lamp: small(lamp5(...o.rest, !night, 74), o.rest), phone: phone3('games', ...o.phone), sign, spare: big(spare3('games', ...o.spare), o.spare), friends: friends4(o.friends, LID5, 205), ...(o.dust ? { duster: duster3('games', all.motor, ...o.dust) } : {}) }
  const g = new Group(); g.add(...Object.values(parts)); g.userData = parts; all.scene.add(g); return g
}
