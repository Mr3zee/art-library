// Sketch code, not product code. The figures of the rooms on the real front desk: /sketches/index.html?scene=6/a-first
import { tokens } from '../src/design/design.ts'
import { planDesk } from '../src/world/deskPlan.ts'
import { DeskObject } from '../src/world/objects/DeskObject.ts'
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import * as P from './paint.js'
import { figure3 } from './figures3.js'
import { Group, brassy, card, gloss, put, slab } from './kit3.js'
import { M } from './rooms.js'
import { VIEW3 } from './rooms3.js'
import { mesh, solid } from './things.js'

const WINDOW = { width: 1150, height: 650 }
const LENS = Math.tan((tokens['scene.lens'] * Math.PI) / 360)
const INK = P.INKS.INK
const own = { own: true, shelf: false }
/** The rail of the figures: a dark bed with two brass bars, as in the approved sketch. */
function rail(g, x, width, z, depth, s) {
  put(g, slab(width, 4 * s, depth, gloss('#23160f', { own: true }), 1.5), x, 0, z - depth)
  for (const bar of [z - 5 * s, z - depth + 3 * s]) put(g, solid(width, 2.6 * s, 2.6 * s, brassy({ own: true }), 1), x, 4 * s, bar)
}
/** An open oak case for the rooms that the reader didn't open. */
function oakCase(g, x, z, width, height, depth, words, size = 7.4) {
  const b = new SolidBuilder(); const t = 7; const add = (px, py, pz, w, h, d, o = {}) => b.block({ x: px, y: py, z: pz, width: w, height: h, depth: d, bevel: 1.6, grain: w > h ? 'x' : 'y', seed: px + py + 300, ...o })
  add(x, 0, z - depth, width, height, 5, { tint: 0.75 }); add(x, 0, z - depth, width, t, depth); add(x, height - t, z - depth, width, t, depth); add(x, t, z - depth, t, height - 2 * t, depth); add(x + width - t, t, z - depth, t, height - 2 * t, depth)
  g.add(mesh(b.build(), M.materials.wood)); const w = Math.min(width - 24, words.length * size * 0.52 + 12)
  put(g, slab(w + 4, size + 7, 1.4, brassy({ own: true }), 1.5), x + width / 2 - w / 2 - 2, height - t - 1 - size, z + 0.4)
  put(g, card(w, size + 3.4, (c, a, h) => { P.paper(c, a, h, '#f4ecd8', 3); P.text(c, words, a / 2, h / 2 + 0.3, size, P.F.old, INK, 'center', 600) }, { ...own, k: 16 }), x + width / 2 - w / 2, height - t + 0.8 - size, z + 1.9)
}
const COLORS = { books: '#1f4a3b', films: '#e2591b' }
/** A small figure has a larger plate, so its name has 12 px. */
function place(g, kind, x, y, z, s) {
  const f = figure3(kind); f.scale.setScalar(s); put(g, f, x, y, z); if (s === 1) return
  put(g, slab(42, 11.4, 1.2, gloss(COLORS[kind], { own: true }), 2), x - 21, y, z + 17 * s + 0.8)
  put(g, card(38, 8.8, (c, w, h) => { P.paper(c, w, h, '#f7efda', 9); P.text(c, kind === 'books' ? 'Books' : 'Films', w / 2, h / 2 + 0.3, 7.4, P.F.old, INK, 'center', 600) }, { ...own, k: 16 }), x - 19, y + 1.3, z + 17 * s + 2.2)
}
/** The case with one shelf for each room that isn't open. */
function twoShelves(g, kinds) {
  oakCase(g, 214, -48, 126, 216, 62, 'Rooms to open')
  const b = new SolidBuilder(); b.block({ x: 221, y: 101, z: -108, width: 112, height: 6, depth: 58, bevel: 1.4, grain: 'x', seed: 41 }); g.add(mesh(b.build(), M.materials.wood))
  kinds.forEach((kind, i) => { if (kind) place(g, kind, 277, i === 0 ? 107 : 7, -62, S) })
}
/** The card in the slot: `lines` from above to below. */
function slotCard(g, title, lines, width = 200) {
  const c = card(width, 140, (x, w, h) => { P.paper(x, w, h, '#f4ecd8', 5); P.text(x, title, w / 2, 24, 11.5, P.F.old, INK, 'center', 600); x.fillStyle = '#b5523f'; x.fillRect(12, 35, w - 24, 0.5); lines.forEach((l, i) => { P.text(x, l, w / 2, 54 + i * 15, 8.6, P.F.old, INK, 'center', 500) }) }, { ...own, k: 12 })
  put(g, c, -width / 2, -20, 0); c.rotation.x = -0.06
}
/** The view of the reader at the desk, with the real sizes of the product. `at` is the place along the desk. */
const scene = (draw, { at = 0, behind = 'books' } = {}) => ({ ...WINDOW, r2: true, night: false, k: 6, shots: (all, rooms) => {
  rooms[behind](all); rooms.ground(all)
  const plan = planDesk(WINDOW, tokens); const height = WINDOW.height / plan.unit
  const eye = { x: VIEW3.x, y: 452 }; const far = VIEW3.height / 2 / LENS
  const desk = new DeskObject({ materials: all.materials, motor: all.motor }); desk.setPlan(plan); desk.print(plan.unit)
  desk.place(eye.x, eye.y - plan.above.desk, far - plan.distance, false); all.scene.add(desk.group)
  desk.group.children[0].visible = true; desk.group.position.x -= at
  for (const o of desk.group.children) if (o.isLight) { o.intensity = 4.4 * (210 ** 2 + 430 ** 2 + 560 ** 2); o.position.x += at }
  const g = new Group(); desk.group.add(g); draw(g)
  return { list: [{ x: eye.x, y: eye.y, z: far - plan.distance, height, size: [WINDOW.width, WINDOW.height] }], sheet: ([picture]) => { picture.style.width = `${WINDOW.width}px`; return picture } }
} })
const bind = (what, rooms) => ({ ...what, shots: (all) => what.shots(all, rooms) })
const S = 0.6
export const make6 = (rooms) => Object.fromEntries(Object.entries({
  // A: the first choice. Both figures stand in the case, and the rail beside the card is empty.
  'a-first': scene((g) => { rail(g, -352, 186, -52, 44, S); twoShelves(g, ['books', 'films']); slotCard(g, 'Which room comes first?', ['Take one figure out of the case.', '', 'You can open the other room', 'later, here at the front desk.']) }, { behind: 'dark' }),
  // A: later. The books are open, and the films wait in the case.
  'a-later': scene((g) => { rail(g, -352, 186, -52, 44, S); place(g, 'books', -306, 5, -62, S); twoShelves(g, [null, 'films']); slotCard(g, 'Reader’s card', []) }),
  // A: both rooms are open.
  'a-both': scene((g) => { rail(g, -352, 186, -52, 44, S); place(g, 'books', -306, 5, -62, S); place(g, 'films', -214, 5, -62, S); slotCard(g, 'Reader’s card', []) }),
  // B: the size of the approved sketch, at a place of its own to the right of the card.
  'b-walk': scene((g) => { rail(g, 480, 330, 40, 80, 1); place(g, 'books', 565, 7, 24, 1); oakCase(g, 850, 30, 200, 216, 90, 'Rooms to open', 9); place(g, 'films', 950, 7, 14, 1) }, { at: 760 }),
  // C: the first choice in the approved oak case.
  'c-case': scene((g) => { oakCase(g, -190, 20, 380, 208, 96, 'Which room do you want to open first?', 11); place(g, 'books', -88, 7, 2, 1); place(g, 'films', 88, 7, 2, 1) }, { behind: 'dark' }),
}).map(([name, what]) => [name, bind(what, rooms)]))
