// Sketch code, not product code. The shelves of the games: four concepts. In each one, the rows move up and down as wholes.
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import { WALL_Z } from '../src/world/objects/furniture.ts'
import { hash } from '../src/design/noise.ts'
import * as P from './paint.js'
import { Group, chrome, cyl, gloss, put, range, slab, soft, steel } from './kit3.js'
import { F, birch } from './objects3.js'
import { conduit, leverPanel, panel3 } from './panel3.js'
import { case3, lie, pile } from './games3.js'
import { gameOut } from './face4.js'
import { lacquer4 } from './gloss4.js'
import { sheet4, silver } from './steel4.js'
import { strip3 } from './steel3.js'
import { boxed } from './wall4.js'
import { S, mesh, row, solid, texture } from './things.js'

/** The top of the red cabinets, the back of them, and the front of the shelves that go behind them. */
export const LID = F + 233
export const BACK = -76
export const BAY = [{ left: 41, right: 481 }, { left: 504, right: 944 }]
/** What stands on the shelves, row by row: the name, and the things from the left to the right. */
const WIDE = [{ left: 22, right: 462 }, { left: 506, right: 946 }]
export const PLAN = [
  [['Couch, two players', [{ n: 11 }, { lie: 9 }, { n: 5 }]], ['PlayStation 3', [{ n: 27, on: 'ps3' }]]],
  [['Xbox 360', [{ n: 31, on: 'x360' }]], ['Switch', [{ n: 37, on: 'switch' }]]],
  [['PlayStation 2', [{ n: 28, on: 'ps2' }]], ['Long winters', [{ n: 27 }]]],
  [['Finished', [{ n: 13 }, { lie: 11 }]], ['Wii', [{ n: 28, on: 'wii' }]]],
  [['Some day', [{ n: 24 }]], ['On the road', [{ n: 14, on: 'psp' }, { n: 12, on: 'ds' }]]],
]
/** The same shelves with some games face-out. `far`: the covers are at the end of the shelf. */
export const FACED = [PLAN[0], [['Xbox 360', [{ n: 20, on: 'x360' }, { out: [[5, 'x360']] }]], ['Best of all', [{ out: [[2, 'ps4'], [9, 'switch']] }, { n: 11 }]]], [['PlayStation 2', [{ n: 15, on: 'ps2' }, { out: [[4, 'ps2']] }, { n: 5, on: 'ps2' }]], ['Long winters', [{ n: 27 }]]], PLAN[3], PLAN[4]]
export function fill(g, b, y, plan, from) {
  let x = b.left + 1.5; let i = from
  for (const [k, p] of plan.entries()) {
    if (p.lie) { const s = pile(range(p.lie, i, (q) => lie(case3(q, { flat: true, platform: p.on })))); put(g, s, x + 2, y, S.front - 6); x += s.userData.w + 5; i += p.lie } else if (p.out) for (const [n, on] of p.out) { const o = gameOut(n, on); put(g, o, x + 1.5, y, S.front - 4); x += o.userData.w + 4 } else { const items = range(p.n, i, (q) => case3(q, { platform: p.on })); const part = new Group(); part.position.z = S.front; g.add(part); x = row(part, items, x, b.right - 1, y, { lean: k === plan.length - 1, gap: 0.5, back: 6 }) + 0.5; i += p.n }
  }
}
const label = (g, b, y, z, t) => put(g, strip3(t, 146, 17, 14.3), (b.left + b.right) / 2 - 73, y, z)
const ash = (m = 1) => { const c = P.canvas(300, 300, 3, (x) => { P.rect(x, 0, 0, 300, 300, '#1e1b1a'); for (let i = 0; i < 700; i++) { x.fillStyle = `rgba(${i % 3 ? '96,84,76' : '0,0,0'},${0.05 + 0.13 * hash(i, 1, 2)})`; x.fillRect(hash(i, 2, 2) * 340 - 40, hash(i, 3, 2) * 300, 40 + 200 * hash(i, 4, 2), 0.3 + 0.7 * hash(i, 5, 2)) } }); return soft({ map: texture(c), surface: 'paint', rough: 0.62, relief: 0.4, coat: 0.12 * m }) }
/** The part of the house that hides the ends of the lift: a box at the floor behind the cabinets, and one below the ceiling. */
export const SOFFIT = 776
const ends = (wall, x0 = 12, x1 = 964) => { const g = new Group(); for (const [y, h] of [[F, LID - F - 1], [SOFFIT, 380]]) { put(g, boxed(wall, x0, y, x1 - x0, h, BACK, 8), 0, 0, 0).position.set((x0 + x1) / 2, y + h / 2, BACK - 4); for (const x of [x0, x1 - 8]) put(g, boxed(wall, x, y, 8, h, BACK - 8, BACK - 8 - WALL_Z), x + 4, y + h / 2, (BACK - 8 + WALL_Z) / 2) } g.traverse((o) => { o.castShadow = false }); return g }
/** The terminal at a silver post beside the shelves. Two arms hold it, and its cable goes into the side of the red cabinet. */
function terminal(o) {
  const g = new Group(); const st = silver(); const X = 964.6; const x = 990; const y = 478; const z = 12; put(g, sheet4(8, 1500, 10, st, 0.5), X, F, BACK - 6); const p = panel3(o); const { h, T } = p.userData; put(g, p, x, y, z)
  for (const b of [y + 40, y + h - 56]) { put(g, sheet4(18, 18, 18, st, 0.6), X - 4, b, BACK - 2); put(g, sheet4(8, 12, z - T - BACK + 4, st, 0.4), X + 1, b + 3, z - T + 4); put(g, sheet4(x - X + 14, 12, 4, st, 0.4), X + 1, b + 3, z - T + 4); put(g, cyl(2.6, 3, chrome(), 'z', 2.6, 6), X + 5, b + 9, z - T + 5) }
  const a = x + 14; g.add(conduit([[a, y + 2, 0], [a, y - 20, 0], [a - 3, y - 60, -2], [a - 16, y - 130, -6], [a - 26, y - 200, -8], [a - 34, y - 224, -8], [942, y - 228, -8]], 4)); put(g, cyl(8, 6, chrome(), 'x'), 937, y - 228, -8); return g
}
/**
 * Each concept has: `pitch` between two rows, `base` of the upper row, `z` of its front, `fixed` parts, `one` row, and `belt` for parts that move and repeat.
 */
export const CONCEPTS = {
  a: { name: 'A  Floating boxes on a lift', line: 'Each box is one shelf. The boxes ride on hidden chains between two boxed-in ends of the wall.', pitch: 241, base: 551, z: BACK - 12, bays: WIDE,
    fixed: (g, wall) => { g.add(ends(wall, 2, 964)); const st = soft({ color: '#15181a', surface: 'paint', rough: 0.5 }); for (const b of WIDE) for (const x of [b.left + 90, b.right - 90]) { put(g, solid(16, SOFFIT - LID + 80, 8, st, 0.6), x - 8, LID - 40, WALL_Z + 9); put(g, solid(5, SOFFIT - LID + 80, 1, soft({ color: '#000', rough: 1 }), 0), x - 2.5, LID - 40, WALL_Z + 9.6) } },
    one: (g, y, names, m) => WIDE.forEach((b, i) => { const [x0, w, d] = [b.left - 9, 458, 158]; const box = (x, yy, ww, hh, dd, z) => put(g, solid(ww, hh, dd, m, 0.8), x, yy, z); const z = BACK - 12; box(x0, y - 17, w, 17, d, z); box(x0, y + 199, w, 12, d, z); box(x0, y, 9, 199, d, z); box(x0 + w - 9, y, 9, 199, d, z); box(x0 + 9, y, w - 18, 199, 5, z - d + 5); for (const x of [b.left + 90, b.right - 90]) put(g, solid(30, 90, 6, steel(), 1), x - 15, y + 60, z - d); label(g, b, y - 17.4, z + 0.6, names[i][0]) }) },
  b: { name: 'B  Black wall unit', line: 'A fixed frame of black ash, from the floor to the ceiling, with two windows. The boards move behind it.', pitch: 222, base: 541, z: BACK - 14, side: 978,
    fixed: (g) => { const m = ash(); const box = (x, y, w, h, z, d) => put(g, solid(w, h, d, m, 1), x, y, z); const D = -14 - WALL_Z + BACK; g.position.z = BACK; for (const x of [8, 957]) box(x, F, 21, 1120, 0, D + 6); box(481.5, 304, 21, 446, 0, 40); box(482, 304, 20, 446, -40, 120); box(29, F, 928, 304 - F, 0, 11); box(29, 747, 928, 407, 0, 11); box(4, 284, 978, 5, 5, 5); box(2, 776, 982, 11, 12, 12); box(29, F, 928, 1120, WALL_Z - BACK + 8, 6) },
    one: (g, y, names, m) => BAY.forEach((b, i) => { put(g, solid(441, 17, 162, m, 0.8), b.left - 0.5, y - 17, BACK - 12.5); label(g, b, y - 17.4, BACK - 11.8, names[i][0]) }) },
  c: { name: 'C  Shop wall on a belt', line: 'A belt of maple slats is the wall. White steel shelves hook into it and move with it.', pitch: 240, base: 551, z: BACK - 12, slat: 30,
    fixed: (g, wall) => { g.add(ends(wall)); const st = silver(); for (const x of [20, 946]) put(g, sheet4(10, SOFFIT - LID + 90, 30, st, 0.6), x, LID - 45, WALL_Z + 44) },
    belt: (g) => { const w = new SolidBuilder(); for (let i = -10; i < 26; i++) w.block({ x: 28, y: LID - 100 + i * 30 + 1.6, z: WALL_Z + 12, width: 926, height: 27, depth: 13, bevel: 1.6, grain: 'x', seed: 60 + ((i + 80) % 8), tint: 1.35 + 0.16 * hash((i + 80) % 8, 3, 3) }); g.add(mesh(w.build(), birch())); put(g, solid(926, 900, 2, soft({ color: '#2a1d10', rough: 1 }), 0), 28, LID - 330, WALL_Z + 14) },
    one: (g, y, names) => { const m = gloss('#e6e4dc', { rough: 0.45, coat: 0.3, relief: 0.1 }); BAY.forEach((b, i) => { const x0 = b.left - 1; const z = BACK - 12; const d = z - WALL_Z - 27; put(g, sheet4(443, 2.4, d, m, 0.4), x0, y - 2.4, z); put(g, sheet4(443, 19, 1.8, m, 0.4), x0, y - 19, z + 0.4); put(g, sheet4(443, 40, 1.8, m, 0.4), x0, y, z - d + 2); for (const x of [x0, x0 + 441.2]) { const e = slab(d, 62, 1.8, m, [40, 3, 0.4, 0.4], { bevel: 0.3, seg: 2 }); e.rotation.y = Math.PI / 2; put(g, e, x + 1.8, y - 2, z) } label(g, b, y - 18.6, z + 1.6, names[i][0]) }) } },
  d: { name: 'D  Tall rack through the floor', line: 'One light rack of silver ladders and red trays. The complete rack slides up and down.', pitch: 240, base: 551, z: BACK - 12, slat: 30,
    fixed: (g, wall) => g.add(ends(wall)),
    belt: (g) => { const st = silver(); for (const x of [20, 487, 946]) { for (const z of [BACK - 12, WALL_Z + 26]) put(g, cyl(5, 960, st), x + 5, LID + 200, z - 5); const len = BACK - 12 - WALL_Z - 26; for (let i = -10; i < 26; i++) put(g, cyl(2.6, len, st, 'z'), x + 5, LID - 100 + i * 30, (BACK - 12 + WALL_Z + 26) / 2 - 5) } },
    one: (g, y, names) => { const m = lacquer4(); BAY.forEach((b, i) => { const x0 = b.left - 8; const z = BACK - 12; const d = z - WALL_Z - 30; put(g, sheet4(455, 2.4, d, m), x0, y - 2.4, z); put(g, sheet4(455, 20, 2, m), x0, y - 19.5, z + 0.6); put(g, sheet4(455, 26, 2, m), x0, y - 2, z - d + 2); label(g, b, y - 18.4, z + 2, names[i][0]) }) } },
}
const MOST = 5
/** The shelves of one concept. `t` is how far the rows are on their way up, in rows: 0.35 is a moment of a move. */
export function shelves4(key, { wall, plan = PLAN, moments = [0], first = 1, night = false } = {}) {
  void night; const c = CONCEPTS[key]; const g = new Group(); S.front = c.z; const still = new Group(); g.add(still); c.fixed(still, wall); const rows = new Group(); const belt = new Group(); const m = ash(); const n = Math.min(MOST, 2 + first + (moments.length > 1 ? 1 : 0)); let from = 0
  for (let r = moments.length > 1 ? 0 : first; r < n; r++) { const y = c.base - (r - first) * c.pitch; const names = plan[r]; c.one(rows, y, names, m); names.forEach(([, p], i) => { fill(rows, (c.bays ?? BAY)[i], y, p, from); from += 31 }) }
  c.belt?.(belt); g.add(rows, belt); S.front = 0
  const make = c.side ? (o) => { const p = leverPanel(c.side, c.side + 17, 478, o); p.position.z = BACK + 4; return p } : terminal; const terminals = moments.map((t) => { const p = make({ row: 4 + t, moving: t % 1 ? 1 : 0 }); g.add(p); return p })
  const set = (k) => { const t = moments[k]; rows.position.y = t * c.pitch; belt.position.y = c.slat ? (t * c.pitch) % c.slat : 0; terminals.forEach((p, i) => { p.visible = i === k }) }; set(0); g.userData = { set, rows, belt }; return g
}
