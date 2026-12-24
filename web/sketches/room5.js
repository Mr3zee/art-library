/* global document */
// Sketch code, not product code. The games room at its real size, in millimeters: a plain white wall, two rails, boxes that go through a slot in the floor and one in the ceiling, and the red cabinet in front.
import { AmbientLight, BackSide, BoxGeometry, CanvasTexture, HemisphereLight, Mesh, MeshBasicMaterial, PMREMGenerator, PlaneGeometry, Scene, SpotLight } from 'three'
import { WALL_Z } from '../src/world/objects/parts.ts'
import { Group, card, chrome, cyl, gloss, put, range, soft, steel, tube } from './kit3.js'
import { F, duster3, phone3, spare3 } from './objects3.js'
import { cartPanel, panel3 } from './panel3.js'
import { corner3 } from './rooms3.js'
import { bare } from './scenes3.js'
import { case3 } from './games3.js'
import { friends4 } from './friends4.js'
import { PLAN, fill } from './shelves4.js'
import { strip3 } from './steel3.js'
import { pull4 } from './lamp4.js'
import { cabinet5, lacquer5, lock5, silver5, vents5 } from './steel5.js'
import { PALETTES5, floor5, paintOf, sheetOf } from './wall5.js'
import { S, solid } from './things.js'
import * as P from './paint.js'

/** The numbers of the room, from the back to the front. The wall is at 0, and all distances are from the wall. */
export const DEEP = { rail: 12, carriage: 18, boxBack: 18, boxFront: 172, cabinetBack: 190, cabinetFront: 550, slot: [14, 178], ceiling: 2400 }
export const BASE = 690
export const PITCH = 244
export const FRONT = WALL_Z + DEEP.boxFront
export const LID5 = F + 630
export const COLS = [{ left: 29, right: 469 }, { left: 503, right: 943 }]
const SLOT = [12, 960]
export const CAB = -130
const TOP = F + DEEP.ceiling
const PLAN5 = [...PLAN, [['Racing', [{ n: 27, on: 'x360' }]], ['With a gamepad', [{ n: 28, on: 'ps4' }]]], [['PlayStation 5', [{ n: 27, on: 'ps5' }]], ['One evening each', [{ n: 36, on: 'switch' }]]], [['Short ones', [{ n: 28 }]], ['Puzzles', [{ n: 27 }]]]]

/** A soft dark spot on a surface, where little light arrives. `blur` is its soft edge. */
export function smudge(w, h, blur, alpha, turn) {
  const c = document.createElement('canvas'); const [W, H] = [w + 4 * blur, h + 4 * blur]; const k = Math.min(1, 900 / Math.max(W, H)); c.width = W * k; c.height = H * k; const x = c.getContext('2d'); x.filter = `blur(${blur * k}px)`; x.fillStyle = '#0b1016'; x.fillRect(2 * blur * k, 2 * blur * k, w * k, h * k)
  const m = new Mesh(new PlaneGeometry(W, H), new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, opacity: alpha, depthWrite: false })); m.geometry.translate(w / 2, h / 2, 0); if (turn) m.rotation.x = -Math.PI / 2; m.userData.soft = true; return m
}
let env = null
/** The light of the room: a lamp with one clear shadow, and a weak, even light from the white walls. */
export function light5(all, at = [1230, 1300, 640]) {
  const { scene, renderer } = all
  if (!env) { const s = new Scene(); s.add(new Mesh(new BoxGeometry(10, 10, 10), [['#c9d2d8'], ['#c9d2d8'], ['#ffffff'], ['#8f979c'], ['#dfe6ea'], ['#dfe6ea']].map(([c]) => new MeshBasicMaterial({ color: c, side: BackSide })))); env = new PMREMGenerator(renderer).fromScene(s, 0.04).texture }
  scene.environment = env; const lamps = range(4, 0, (i) => { const l = new SpotLight('#fff7ee', 1, 0, 1.25, 0.8, 1.1); l.position.set(at[0] + [-34, 34, -20, 24][i], at[1] + [0, 10, 30, -20][i], at[2] + [20, -10, -40, 34][i]); l.target.position.set(560, 640, -200); l.castShadow = true; l.shadow.mapSize.set(4096, 4096); l.shadow.radius = 2.5; l.shadow.bias = -0.0006; l.shadow.normalBias = 1.2; l.shadow.camera.near = 60; l.shadow.camera.far = 5000; scene.add(l, l.target); return l })
  const moon = new SpotLight('#a9c0ea', 1, 0, 0.7, 0.9, 0); moon.position.set(-1500, 2300, 2900); moon.target.position.set(560, 700, -200); moon.castShadow = true; moon.shadow.mapSize.set(4096, 4096); moon.shadow.radius = 6; moon.shadow.bias = -0.0008; moon.shadow.normalBias = 2; moon.shadow.camera.near = 500; moon.shadow.camera.far = 7000; scene.add(moon, moon.target)
  const fill_ = new HemisphereLight('#f4f8fc', '#aab0b4', 0); scene.add(fill_, new AmbientLight('#ffffff', 0))
  return (night, { even = 0.68, lamp = 1500 } = {}) => { for (const l of lamps) { l.visible = !night; l.intensity = lamp } moon.visible = night; moon.intensity = 1.25; scene.environmentIntensity = night ? 0.24 : even }
}
/** The house: the wall with its paint, the skirting board, the ceiling, and the floor. The slots for the boxes are real holes. */
export function house5({ surface = 'smooth', palette = 'white', slots = true, x0 = -2600, x1 = 4000 } = {}) {
  const g = new Group(); const p = PALETTES5[palette]; for (const [c, a, b] of p.fields) g.add(sheetOf(x0, x1, F + a, b >= 2400 ? TOP : F + b, WALL_Z, paintOf(surface, c), [1000, 1000].map((_, i) => ({ smooth: [1000, 1000], roller: [900, 900], limewash: [1500, 1500], plaster: [1300, 1300], panel: [950, 950], brick: [1040, 1050] })[surface][i])))
  if (p.stripe) g.add(sheetOf(x0, x1, F + p.stripe[1], F + p.stripe[1] + p.stripe[2], WALL_Z + 0.5, paintOf(surface, p.stripe[0]), [1000, 1000]))
  const paint = gloss(p.skirt, { rough: 0.5, coat: 0.25, relief: 0.1 }); put(g, solid(x1 - x0, 74, 12, paint, 2), x0, F, WALL_Z + 12)
  const [a, b] = SLOT; const [s0, s1] = DEEP.slot.map((v) => WALL_Z + v); const parts = slots ? [[x0, a, WALL_Z, 3400], [b, x1, WALL_Z, 3400], [a, b, s1, 3400], [a, b, WALL_Z, s0]] : [[x0, x1, WALL_Z, 3400]]
  for (const [m, n, c, d] of parts) { g.add(floor5(p.floor, m, n, F, c, d)); const lid = new Group(); const q = sheetOf(m, n, c, d, 0, soft({ color: '#eef1f3', surface: 'paint', rough: 0.95, relief: 0.2 }), [1000, 1000]); lid.add(q); lid.rotation.x = Math.PI / 2; lid.position.y = TOP; g.add(lid) }
  if (slots) { const st = silver5(); const black = soft({ color: '#050607', rough: 1 }); for (const y of [F - 0.5, TOP - 2.5]) { put(g, solid(b - a + 8, 3, 4, st, 0.6), a - 4, y, s1 + 4); for (const x of [a - 4, b]) put(g, solid(4, 3, s1 - s0, st, 0.6), x, y, s1) } for (const y of [F - 260, TOP + 260]) put(g, solid(b - a, 2, s1 - s0, black, 0), a, y, s1).userData.soft = true }
  g.traverse((o) => { if (o.isMesh) o.castShadow = false }); return g
}
const black = () => gloss('#191b1d', { rough: 0.5, coat: 0.25, relief: 0.35 })
/** The height of the letters on all labels in the one view of the room: 11 px at 1150 × 650. */
export const BIG = 24.6
/** One box: 458 wide, 228 high, 154 deep. Its shadow on the wall moves with it. */
export function box5(b, y, name, m = black(), big = false) {
  const g = new Group(); const [x0, w, d] = [b.left - 9, 458, 154]; const add = (x, yy, ww, hh, dd, z) => put(g, solid(ww, hh, dd, m, 0.9, 4), x, yy, z); add(x0, y - 17, w, 17, d, FRONT); add(x0, y + 199, w, 12, d, FRONT); add(x0, y, 9, 199, d, FRONT); add(x0 + w - 9, y, 9, 199, d, FRONT); add(x0 + 9, y, w - 18, 199, 5, FRONT - d + 5)
  put(g, solid(60, 150, 5.3, steel(), 1), x0 + w / 2 - 30, y + 24, WALL_Z + 18); if (name && big) { const t = Math.max(120, name.length * 12.6 + 8); put(g, strip3(name, t, 26, BIG), b.left + 4, y - 23, FRONT + 0.6) } else if (name) put(g, strip3(name, 146, 17, 14.3), x0 + w / 2 - 73, y - 17.2, FRONT + 0.6); put(g, smudge(w - 20, 208, 26, 0.42), x0 + 10, y - 16, WALL_Z + 1.2); return g
}
/** The screen gives only a weak light to a white wall. */
export const calm = (g) => { g.traverse((o) => { if (o.isPointLight) o.intensity *= 0.05 }); return g }
/** The lift: two rails on the wall, and the rows. `top` is the place of the first row, counted from the cabinet. */
export function lift5({ plan = PLAN5, top = 2, moments = [0], terminal = true, big = false } = {}) {
  const g = new Group(); const st = silver5(); for (const b of COLS) { const x = (b.left + b.right) / 2; for (const e of [-22, 10]) put(g, solid(12, 3200, 12.6, st, 1), x + e, F - 240, WALL_Z + 12.6); put(g, solid(20, 3200, 2, soft({ color: '#3b4044', rough: 0.9 }), 0), x - 10, F - 240, WALL_Z + 2.4) }
  const rows = new Group(); g.add(rows); S.front = FRONT; const m = black(); let from = 0; const extra = moments.length > 1 ? 1 : 0
  for (let r = top + 1; r >= -4; r--) { const y = BASE + r * PITCH; const q = plan[(top - r + plan.length) % plan.length]; const full = r >= -extra || r === -2 || r === -3 || (extra && r === -4); COLS.forEach((b, i) => { rows.add(box5(b, y, full ? q[i][0] : undefined, m, big)); if (full) { fill(rows, b, y, q[i][1], from); from += 31 } }) }
  S.front = 0; const terminals = terminal ? moments.map((t) => { const p = put(g, new Group(), 0, 0, 0); if (big) { const q = put(p, calm(panel3({ row: 4 + t, moving: t % 1 ? 1 : 0 })), 968, 1000, WALL_Z + 60); q.scale.setScalar(1.8); for (const y of [1050, 1270]) put(p, solid(44, 22, 13, st, 1), 1003, y, WALL_Z + 13); return p } put(p, calm(panel3({ row: 4 + t, moving: t % 1 ? 1 : 0 })), 990, 1176, WALL_Z + 40); for (const y of [1200, 1330]) put(p, solid(30, 14, 15, st, 1), 1007, y, WALL_Z + 14.5); return p }) : []
  const set = (k) => { rows.position.y = moments[k] * PITCH; terminals.forEach((p, i) => { p.visible = i === k }) }; set(0); g.userData = { set, rows, terminals }; return g
}
/** The cabinet, and the shade that it makes: below it, on the wall behind it, around its legs, and on the box that goes behind it. */
export function cabinetAt(x = CAB, { labels = true, sills = true, big = false } = {}) {
  const g = new Group(); const back = WALL_Z + DEEP.cabinetBack; const z = WALL_Z + DEEP.cabinetFront; const text = ['Catalog', 'Light table']
  put(g, cabinet5(big ? (d, i, w) => [['Catalog A – M', 'Catalog N – Z'], ['+ New game', 'Light table']][i].forEach((t, n) => put(d, strip3(t, 196, 34, BIG, t[0] === '+' ? '#5fd6e0' : undefined), w * (0.27 + n * 0.46) - 98, 26, 0.6)) : labels ? (d, i, w) => { put(d, strip3(text[i], 150, 28, 22), w / 2 - 75, 22, 0.6) } : undefined), x, F, z)
  if (labels && sills && !big) ['Catalog A – M', 'Catalog N – Z', '+ New game', 'Light table'].forEach((t, i) => put(g, strip3(t, 128, 17, 14.3, t[0] === '+' ? '#5fd6e0' : undefined), x + 1190 * (0.235 + i * 0.1767) - 64, LID5 - 22, z + 3.6))
  put(g, smudge(1130, 300, 46, 0.62, true), x + 30, F + 1, z - 18); put(g, smudge(1170, 560, 60, 0.6), x + 10, F + 40, WALL_Z + 1.6); for (const a of [3, 1165]) for (const c of [z - 3, z - 335]) put(g, smudge(30, 30, 9, 0.75, true), x + a - 4, F + 1.6, c + 4)
  put(g, smudge(940, 30, 17, 0.72), 16, LID5 - 26, back - 9); return g
}
/** The lamp: a red box on a silver arm. */
export function lamp5(x, y, on, cord = -84) {
  const g = new Group(); const m = lacquer5(); const st = silver5(); const [w, h, d] = [230, 92, 170]; const z = WALL_Z + 400; const glow = new MeshBasicMaterial({ color: on ? '#ffe9c8' : '#17120f' }); if (on) glow.color.multiplyScalar(1.3)
  put(g, solid(w, h, d, m, 1.5, 6), x - w / 2, y, z); put(g, solid(w + 5, 13, d + 5, m, 1.5, 6), x - w / 2 - 2.5, y + h, z + 2.5); put(g, solid(w - 14, 2, d - 14, glow, 0), x - w / 2 + 7, y - 1.4, z - 7)
  for (const a of [34, 130]) { const v = new Group(); put(g, v, x - w / 2 + a, y + 24, z); vents5(v, 0, 0, 0, 66, 5, 11, m, 0.6); v.children.forEach((c, i) => { if (i % 2 === 0) c.material = glow }) }
  put(g, solid(16, 16, z - d - WALL_Z - 8, st, 1.4), x - 8, y + 40, z - d); put(g, solid(70, 90, 8, m, 1.5, 6), x - 35, y + 3, WALL_Z + 8.4); for (const a of [-24, 24]) for (const b of [16, 80]) put(g, cyl(3.4, 2, steel(), 'z', 3.4, 6), x + a, y + b, WALL_Z + 9.2)
  const e = pull4(); e.scale.setScalar(1.3); put(g, e, x + cord, y - 86, z - 30); g.traverse((o) => { if (o.isMesh) o.castShadow = false }); put(g, smudge(66, 84, 9, 0.4), x - 33, y + 2, WALL_Z + 1); return g
}
/** The wishlist cart: 236 wide, 300 deep, 940 high. */
export function cart5(x, z, big = false) {
  const g = new Group(); const m = lacquer5(); const st = silver5(); const [w, d] = [236, 300]; for (const a of [9, w - 9]) for (const c of [-9, -d + 9]) { put(g, cyl(8, 860, st), x + a, F + 492, z + c); put(g, cyl(25, 18, soft({ color: '#23282b', rough: 0.8 }), 'x'), x + a, F + 25, z + c); put(g, cyl(9, 19, st, 'x'), x + a, F + 25, z + c); put(g, smudge(24, 40, 9, 0.6, true), x + a - 12, F + 1.4, z + c + 20) }
  const ys = [F + 116, F + 392, F + 668]; for (const y of ys) { put(g, solid(w, 5, d, m, 1.5, 6), x, y - 5, z); for (const c of [0, -d + 4]) put(g, solid(w, 30, 4, m, 1.5, 6), x, y - 5, z + c); for (const a of [0, w - 4]) put(g, solid(4, 30, d - 8, m, 1.2, 6), x + a, y - 5, z - 4) }
  for (const c of [-9, -d + 9]) g.add(tube([[x + 9, F + 915, z + c], [x + 10, F + 940, z + c], [x + 34, F + 958, z + c], [x + w / 2, F + 960, z + c], [x + w - 34, F + 958, z + c], [x + w - 10, F + 940, z + c], [x + w - 9, F + 915, z + c]], 8, st, 14)); put(g, big ? strip3('Wishlist', 136, 28, BIG) : strip3('Wishlist', 96, 18, 15), x + w / 2 - (big ? 68 : 48), ys[2] + (big ? -8 : 1), z + 0.8)
  bare(() => ys.forEach((y, r) => { let a = x + 20; for (let i = 0; i < 14 - r; i++) { const c = case3(90 + r * 17 + i, { shelf: false }); if (a + c.userData.w > x + w - 20) break; put(g, c, a, y + 0.4, z - 22); a += c.userData.w + 0.8 } })); put(g, smudge(w - 20, d - 30, 30, 0.45, true), x + 10, F + 1, z - 15); if (big) { const q = put(g, calm(cartPanel(0, 12, 0, 14, {})), x + w - 9, F + 730, z + 4); q.scale.setScalar(1.75) } else put(g, calm(cartPanel(x + w - 9, x + w + 8, F + 760, z + 14, {})), 0, 0, 0); return g
}
/** "Give away": the crate, 340 × 230 × 280 mm, on its trapdoor. */
export function crate5(x, z, big = false) {
  const g = new Group(); const m = lacquer5(); const st = silver5(); const [w, h, d] = [340, 230, 280]; for (const [a, c, ww, dd] of [[0, 0, w, 5], [0, -d + 5, w, 5], [0, -5, 5, d - 10], [w - 5, -5, 5, d - 10]]) { put(g, solid(ww, h, dd, m, 1.5, 6), x + a, F + 4, z + c); put(g, solid(ww + 2, 7, dd + 2, st, 1.4), x + a - 1, F + h + 2, z + c + 1) }
  put(g, solid(w - 10, 4, d - 10, m, 0), x + 5, F + 4, z - 5); put(g, strip3('Give away', 160, 34, big ? BIG : 22), x + w / 2 - 75, F + 96, z + 0.8); put(g, solid(96, 26, 1, soft({ color: '#0e0203', rough: 1 }), 0.4), x + w / 2 - 48, F + 178, z + 0.5)
  bare(() => range(6, 204, (i) => i).forEach((i, n) => { const c = case3(i, { shelf: false }); c.rotation.x = -0.1; put(g, c, x + 20 + n * 17, F + 10, z - 40) })); for (const [a, c, ww, dd] of [[-22, 22, w + 44, 6], [-22, -d - 16, w + 44, 6], [-22, 16, 6, d + 32], [w + 16, 16, 6, d + 32]]) put(g, solid(ww, 1.6, dd, st, 0.4), x + a, F, z + c); put(g, smudge(w - 10, d - 10, 26, 0.6, true), x + 5, F + 2.4, z - 5); return g
}
/** The complete room. */
export function room5(all, { night = false, surface, palette, plan, top, moments, things = true, big = false } = {}) {
  S.night = night; const g = new Group(); const parts = { house: house5({ surface, palette }), lift: lift5({ plan, top, moments, big }), cabinet: cabinetAt(CAB, { big }) }
  if (things && big) {
    // One view of the complete room. The devices with a text are 1.6 to 1.8 times as large, so their text is as large as the labels.
    const grown = (make, k, x, y) => { const o = new Group(); const q = make(); q.position.set(0, 0, -WALL_Z); o.add(q); o.scale.setScalar(k); o.position.set(x, y, WALL_Z); return calm(o) }; const sign = grown(() => { const q = new Group(); const c = corner3(0, 'Films', -1); c.position.set(0, -731, 0); q.add(c); return q }, 1.7, -430, 1180)
    Object.assign(parts, { cart: cart5(1092, 70, true), crate: crate5(-530, 250, true), phone: grown(() => phone3('games', 0, 0), 1.7, 1600, 980), spare: grown(() => spare3('games', 0, 0), 1.7, 1600, 880), duster: duster3('games', all.motor, 1600, 815), sign, friends: friends4(738, LID5, 140), lamp: lamp5(1262, 1218, !night) })
  } else if (things) { const sign = corner3(0, 'Films', -1); sign.position.set(972, 1391 - 731, 0); Object.assign(parts, { cart: cart5(1080, 70), crate: crate5(-560, 250), phone: phone3('games', 1022, 1012), spare: spare3('games', 1022, 956), duster: duster3('games', all.motor, 1122, 1345), sign, friends: friends4(330, LID5, 140), lamp: lamp5(1222, 1258, !night) }) }
  g.add(...Object.values(parts)); g.userData = parts; all.scene.add(g); return g
}
void [card, chrome, lock5, P]
