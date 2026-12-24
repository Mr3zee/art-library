// Sketch code, not product code. Round two: the room of the 1960s and 1970s, the room of the 2000s, and the passages between the rooms.
import { BufferAttribute, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, Group, LatheGeometry, Matrix4, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, RepeatWrapping, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3 } from 'three'
import { tokens } from '../src/design/design.ts'
import { hash } from '../src/design/noise.ts'
import { WALL_Z } from '../src/world/objects/parts.ts'
import { planCart } from '../src/world/objects/plans.ts'
import { createLamp } from './bookRoom.js'
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import * as P from './paint.js'
import { cradle } from './cans.js'
import { plastic, play, sign } from './cases.js'
import { cover } from './photo.js'
import { M, ROOMS, boardY, bookRoom, buildScene, duster, label } from './rooms.js'
import { matter, measured, mesh, solid, texture } from './things.js'

const at = (x, y, z) => new Matrix4().makeTranslation(x, y, z)
const turnX = (a) => new Matrix4().makeRotationX(a); const turnZ = (a) => new Matrix4().makeRotationZ(a)
const F = bookRoom.floor
export const VIEW = { x: 684, y: 417, height: 838 }
const soft = (o) => matter({ shelf: false, ...o })
const steel = () => soft({ color: '#c4c8ca', surface: 'brass', rough: 0.34, metal: 0.9, relief: 0.9 })
const chrome = () => soft({ color: '#dcdcd8', surface: 'brass', rough: 0.2, metal: 0.95, relief: 0.4 })
const walnut = () => M.styles.films.wood
export const birch = () => M.styles.games.wood
const put = (g, o, x, y, z) => { o.position.set(x, y, z); g.add(o); return o }
const cyl = (r, l, m, axis = 'y', r2 = r) => { const c = new CylinderGeometry(r, r2, l, 40); if (axis === 'x') c.rotateZ(Math.PI / 2); if (axis === 'z') c.rotateX(Math.PI / 2); return mesh(measured(c), m) }
const tube = (pts, r, m) => mesh(measured(new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3(...p))), pts.length * 14, r, 10)), m)

export function prepareEpochs() {
  const color = (o, c) => o.color.set(c)
  color(M.styles.films.wood, '#b0764c'); color(M.styles.games.wood, '#ffe3bc')
}
/** A wallpaper with all its colors. `tile` is the size of the repeat in millimeters. */
export function wallpaper(from, to, y0, y1, tile, paint, rough = 0.95) {
  const w = to - from; const h = y1 - y0; const g = new PlaneGeometry(w, h); const uv = g.attributes.uv; const p = g.attributes.position
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + (from + to) / 2) / tile[0], (p.getY(i) + (y0 + y1) / 2) / tile[1])
  const t = texture(P.canvas(tile[0], tile[1], 1024 / tile[0], paint)); t.wrapS = t.wrapT = RepeatWrapping
  return mesh(measured(g), soft({ map: t, rough, relief: 1.2 }), [(from + to) / 2, (y0 + y1) / 2, WALL_Z])
}
/** Rounded drops in three browns, as many papers of the early 1970s. */
const seventies = (x, w, h) => {
  P.rect(x, 0, 0, w, h, '#54301c')
  const drop = (a, b) => { for (const [s, c] of [[1, '#7d431f'], [0.8, '#a8722f'], [0.6, '#54301c'], [0.44, '#96562c'], [0.24, '#c9ab7a']]) { x.fillStyle = c; x.beginPath(); const rx = w * 0.235 * s; const ry = h * 0.46 * s; x.moveTo(a, b - ry); x.bezierCurveTo(a + rx * 1.3, b - ry * 0.75, a + rx * 1.3, b + ry * 0.75, a, b + ry); x.bezierCurveTo(a - rx * 1.3, b + ry * 0.75, a - rx * 1.3, b - ry * 0.75, a, b - ry); x.fill() } }
  for (const [a, b] of [[0.25, 0.5], [0.75, 0], [0.75, 1]]) drop(w * a, h * b)
}
/** Three stripes that run along the wall and turn upward: a painted "supergraphic" in quiet colors. */
export const plainWall = (c) => (x, w, h) => { P.rect(x, 0, 0, w, h, c); for (let i = 0; i < 900; i++) { x.fillStyle = i % 2 ? 'rgba(255,255,255,.03)' : 'rgba(0,0,0,.035)'; x.fillRect(hash(i, 1, 3) * w, hash(i, 2, 3) * h, 1 + 4 * hash(i, 3, 3), 1) } }
export function stripes(from, to, cs = ['#d9742a', '#e6cf9a', '#2f7f88']) {
  const g = new Group()
  cs.forEach((c, i) => {
    const w = 26; const y = 610 - i * 32; const m = soft({ color: c, surface: 'paint', rough: 0.85, relief: 1 }); const turn = 1010; const r = 150 + i * 32
    const flat = (x0, x1, y0, h) => { if (x1 > x0) put(g, solid(x1 - x0, h, 0.6, m, 0), x0, y0, WALL_Z + 0.7) }
    flat(from, Math.min(to, turn), y, w); if (to > turn) {
      const pts = []; const N = 40; for (let q = 0; q <= N; q++) { const a = -Math.PI / 2 + (q / N) * (Math.PI / 2); pts.push([Math.cos(a), Math.sin(a)]) }
      const pg = new PlaneGeometry(1, 1, N, 1); const p = pg.attributes.position; for (let q = 0; q < p.count; q++) { const [ca, sa] = pts[q % (N + 1)]; const rr = r - 32 * 0 + (q > N ? w : 0) - w; p.setXYZ(q, turn + ca * rr, y + r + sa * rr, WALL_Z + 0.75) } pg.computeVertexNormals(); const nn = pg.attributes.normal; for (let q = 0; q < nn.count; q++) nn.setXYZ(q, 0, 0, 1)
      m.side = DoubleSide; g.add(mesh(measured(pg), m)); put(g, solid(w, 900, 0.6, m, 0), turn + r - w, y + r, WALL_Z + 0.7)
    }
  }); return g
}
export function wall2(kind, from, to) {
  const g = new Group(); const w = new SolidBuilder(); const n = Math.round((to - from) / 46)
  if (kind === 'films') {
    g.add(wallpaper(from, to, F + 290, F + 2300, [150, 190], seventies)); const s = (to - from) / n
    for (let i = 0; i < n; i++) w.block({ x: from + i * s + 1.2, y: F, z: WALL_Z - 8, width: s - 2.4, height: 296, depth: 10, bevel: 2, grain: 'y', seed: 40 + (i % 13), tint: 0.82 + 0.2 * hash(i, 5, 2) })
    w.block({ x: from, y: F + 294, z: WALL_Z - 6, width: to - from, height: 13, depth: 17, bevel: 3, grain: 'x', seed: 7 }); w.block({ x: from, y: F, z: WALL_Z - 6, width: to - from, height: 30, depth: 16, bevel: 2, grain: 'x', seed: 9, tint: 0.7 }); g.add(mesh(w.build(), walnut()))
  } else if (kind === 'games') {
    g.add(wallpaper(from, to, F, F + 2300, [300, 300], plainWall('#8fa3a4'), 0.9), stripes(from, to)); w.block({ x: from, y: F, z: WALL_Z - 6, width: to - from, height: 46, depth: 15, bevel: 3, grain: 'x', seed: 9 }); g.add(mesh(w.build(), birch()))
  } else {
    // The passage belongs to the house: plain plaster and the oak of the first room.
    g.add(wallpaper(from, to, F + 250, F + 2300, [300, 300], plainWall('#a8875a'), 0.95)); const m = Math.max(2, Math.round((to - from) / 230)); const s = (to - from) / m
    w.block({ x: from, y: F, z: WALL_Z - 8, width: to - from, height: 260, depth: 9, bevel: 0.5, grain: 'x', seed: 5, tint: 0.8 }); for (let i = 0; i <= m; i++) w.block({ x: from + i * s - 17, y: F + 20, z: WALL_Z - 4, width: 34, height: 240, depth: 11, bevel: 3, grain: 'y', seed: 11 + i }); for (let i = 0; i < m; i++) w.block({ x: from + i * s + 27, y: F + 74, z: WALL_Z - 5, width: s - 54, height: 146, depth: 10, bevel: 4, grain: 'y', seed: 31 + i })
    w.block({ x: from, y: F, z: WALL_Z - 6, width: to - from, height: 62, depth: 19, bevel: 4, grain: 'x', seed: 9 }); w.block({ x: from, y: F + 252, z: WALL_Z - 6, width: to - from, height: 15, depth: 25, bevel: 5, grain: 'x', seed: 8 }); g.add(mesh(w.build(), M.materials.wood))
  } return g
}
/** Round posts carry thin walnut boards over a low cabinet with drawers and a door of slats. The type is a wall unit of about 1965. */
function wallUnit() {
  const g = new Group(); const room = ROOMS.films; const { opening: o, bays, plank } = room; const w = new SolidBuilder(); const br = new SolidBuilder(); const dark = new SolidBuilder(); const top = o.top + 26; const D = 200
  const low = F + 58; const high = o.bottom
  for (const [x, lean] of [[o.left + 46, -0.12], [o.right - 46, 0.12], [(o.left + o.right) / 2, 0]]) for (const z of [-34, -166]) { const c = new CylinderGeometry(9.5, 5.4, 56, 28); w.add(c, at(x + Math.sin(lean) * 26, F + 31, z).multiply(turnZ(lean)), 0.9, 4); const f = new CylinderGeometry(5.9, 5.1, 14, 28); br.add(f, at(x + Math.sin(lean) * 47, F + 8, z).multiply(turnZ(lean))) }
  dark.block({ x: o.left + 8, y: low + 6, z: -D + 4, width: o.right - o.left - 16, height: high - low - 10, depth: D - 24, bevel: 0.5, grain: 'x', seed: 1 })
  w.block({ x: o.left, y: low, z: -D, width: o.right - o.left, height: 13, depth: D, bevel: 4, grain: 'x', seed: 11 }); for (const x of [o.left, o.right - 13]) w.block({ x, y: low + 6, z: -D, width: 13, height: high - low - 6, depth: D, bevel: 4, grain: 'y', seed: 12 })
  // Small drawers for the index cards, then the door of slats.
  const x0 = o.left + 17; const cols = 4; const dw = (bays[0].right - x0 + 6) / cols; const dh = (high - low - 21) / 2
  for (let c = 0; c < cols; c++) for (let r = 0; r < 2; r++) { const x = x0 + c * dw; const y = low + 16 + (1 - r) * dh; w.block({ x: x + 1.2, y: y + 1, z: -14, width: dw - 2.4, height: dh - 2.6, depth: 13, bevel: 2, grain: 'x', seed: 50 + c * 3 + r, tint: 1.05 }); g.add(label(x + dw / 2 - 24, y + dh * 0.5, 0, 48, 13, [['A – C', 'D – G', 'H – L', 'M – O'], ['P – R', 'S – T', 'U – Z', 'New card']][r][c], { size: 8.6 })); br.add(new SphereGeometry(4.6, 20, 14), at(x + dw / 2, y + dh * 0.27, 3.4)); br.add(new CylinderGeometry(1.8, 2.4, 5, 16), at(x + dw / 2, y + dh * 0.27, 0.6).multiply(turnX(Math.PI / 2))) }
  const s0 = x0 + cols * dw + 10; const sn = 46; const sw = (o.right - 17 - s0) / sn; for (let i = 0; i < sn; i++) { const c = new CylinderGeometry(sw * 0.56, sw * 0.56, high - low - 24, 12); w.add(c, at(s0 + (i + 0.5) * sw, (high + low) / 2 + 1, -9), 0.86 + 0.24 * hash(i, 4, 4), 30 + i) } w.block({ x: s0 - 9, y: low + 12, z: -16, width: 9, height: high - low - 14, depth: 14, bevel: 2, grain: 'y', seed: 3 }); w.block({ x: (s0 + o.right) / 2 - 4, y: low + 40, z: -4, width: 8, height: 46, depth: 9, bevel: 3.6, grain: 'y', seed: 8 })
  const ys = [boardY('films', 1), boardY('films', 0)]
  for (const [i, y] of ys.entries()) { w.block({ x: o.left - (i ? 0 : 6), y: y - plank, z: -D, width: o.right - o.left + (i ? 0 : 12), height: plank, depth: D + (i ? 0 : 5), bevel: 6, grain: 'x', seed: 20 + i }); for (const b of bays) cradle(w, b.left, y - 0.5, 440, 60 + i) }
  w.block({ x: o.left - 6, y: o.top + 3, z: -D, width: o.right - o.left + 12, height: 17, depth: D + 4, bevel: 6, grain: 'x', seed: 25 })
  for (const x of [o.left, ...bays.map((b) => b.right)].map((x) => x + 11.5)) for (const z of [-13, -D + 14]) { w.add(new CylinderGeometry(7.6, 7.6, top - high + 14, 32), at(x, (top + high) / 2 + 6, z), 0.95, 71); br.add(new CylinderGeometry(4, 7.9, 9, 32), at(x, top + 17, z)); for (const y of [...ys.map((q) => q - plank - 3), o.top]) br.add(new CylinderGeometry(9, 9, 3, 32), at(x, y + 1, z)) }
  // Thin crossing rods hold the back.
  for (const b of bays) for (const s of [-1, 1]) br.add(new CylinderGeometry(1.4, 1.4, 620, 8), at((b.left + b.right) / 2, (o.top + o.bottom) / 2 + 8, -D + 6).multiply(turnZ(s * 0.79)))
  g.add(mesh(w.build(), walnut()), mesh(br.build(), M.materials.brass), mesh(dark.build(), new MeshStandardMaterial({ color: '#120a06', roughness: 1 }))); return g
}
/** Layers of the edge of birch plywood. */
export function ply(b, { x, y, width, height, z = -200, depth = 200, grain, seed }) {
  b.block({ x, y, z, width, height, depth, bevel: 1, grain, seed }); const n = 7; const v = grain === 'y'
  for (let i = 0; i < n; i++) if (i % 2) b.block(v ? { x: x + (i * width) / n, y: y + 1, z: z + depth - 1, width: width / n, height: height - 2, depth: 1.25, bevel: 0.1, grain: 'z', seed: seed + i, tint: 0.52 } : { x: x + 1, y: y + (i * height) / n, z: z + depth - 1, width: width - 2, height: height / n, depth: 1.25, bevel: 0.1, grain: 'z', seed: seed + i, tint: 0.52 })
}
/** A media wall of birch plywood on legs of steel tube, with drawers of frosted orange and blue plastic. The type is of about 2002. */
function mediaUnit() {
  const g = new Group(); const room = ROOMS.games; const { opening: o, bays, plank } = room; const w = new SolidBuilder(); const st = new SolidBuilder(); const D = 200; const low = F + 30; const high = o.bottom
  for (const x of [o.left + 40, (o.left + o.right) / 2, o.right - 40]) for (const z of [-26, -170]) { st.add(new CylinderGeometry(8, 8, 32, 28), at(x, F + 16, z)); st.add(new CylinderGeometry(13, 13, 3, 28), at(x, F + 1.5, z)) }
  ply(w, { x: o.left, y: low, width: o.right - o.left, height: 12, grain: 'x', seed: 11 })
  for (const x of [o.left, ...bays.map((b) => b.right)]) ply(w, { x, y: low + 12, width: 23, height: o.top + 20 - low - 12, grain: 'y', seed: 31 + x })
  for (const [i, y] of [boardY('games', 1), boardY('games', 0)].entries()) for (const b of bays) ply(w, { x: b.left, y: y - plank, width: 440, height: plank, grain: 'x', seed: 41 + i * 3 })
  ply(w, { x: o.left, y: o.top + 6, width: o.right - o.left, height: 20, grain: 'x', seed: 71 })
  w.block({ x: o.left + 10, y: low + 10, z: -D, width: o.right - o.left - 20, height: o.top - low, depth: 6, bevel: 0.2, grain: 'y', seed: 5, tint: 0.62 })
  const colors = ['#e8762a', '#3a9ab0', '#dfe4e2', '#e8762a', '#dfe4e2', '#3a9ab0']; const names = ['A – D', 'E – H', 'I – M', 'N – R', 'S – Z', 'New card']; let i = 0
  for (const b of bays) for (let q = 0; q < 3; q++, i++) {
    const dw = 440 / 3 - 3; const x = b.left + 2 + q * (440 / 3); const y = low + 15; const dh = high - low - 18
    // Behind the frosted front, the edges of the cards show as a soft shadow.
    const m = plastic('#ffffff', { map: texture(P.canvas(dw, dh, 6, (c) => { const k = new Color(colors[i]); const dark = `#${k.clone().multiplyScalar(0.42).getHexString()}`; const gr = c.createLinearGradient(0, 0, 0, dh); gr.addColorStop(0, colors[i]); gr.addColorStop(0.35, colors[i]); gr.addColorStop(1, dark); c.fillStyle = gr; c.fillRect(0, 0, dw, dh); c.filter = 'blur(5px)'; c.globalAlpha = 0.4; for (let z = 0; z < 22; z++) P.rect(c, 6 + z * ((dw - 12) / 22), dh * (0.42 + 0.1 * hash(z, i, 3)), 3.4, dh, z % 3 ? '#fff3da' : dark); c.filter = 'none'; c.globalAlpha = 1; c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1; c.strokeRect(1.5, 1.5, dw - 3, dh - 3) })), rough: 0.5, coat: 0.5, shelf: false })
    put(g, solid(dw, dh, 9, m, 4, 5), x, y, -3); st.block({ x: x + dw / 2 - 24, y: y + dh - 10, z: 4, width: 48, height: 4, depth: 7, bevel: 1.8, grain: 'x', seed: 2 }); g.add(label(x + dw / 2 - 25, y + 6, -1.6, 50, 11, names[i], { font: 'Avenir Next', size: 7.6 }))
  }
  g.add(mesh(w.build(), birch()), mesh(st.build(), steel())); return g
}
export function shelfName(x, y, t, kind) {
  const g = new Group(); const w = 104
  if (kind === 'films') { put(g, solid(w, 14, 2, soft({ color: '#c9a45c', surface: 'brass', rough: 0.4, metal: 0.9, relief: 0.8 }), 1.4), x, y, 6.4); g.add(label(x + 4, y + 1.8, 6.9, w - 8, 10.4, t, { font: 'Futura', size: 7.4 })) }
  else { put(g, solid(w, 14, 2, plastic('#e6ebea', { shelf: false }), 1), x, y, 1.6); g.add(label(x + 5, y + 2, 2.1, w - 10, 10, t, { font: 'Avenir Next', size: 7.4, color: '#f4f4f0' })) } return g
}
/** A tea trolley on two large wheels, and a trolley of steel tube. */
export function trolley(kind, items = [[], []]) {
  const g = new Group(); const c = bookRoom.cart; const plan = planCart(1, bookRoom, tokens); const film = kind === 'films'; const w = new SolidBuilder(); const br = new SolidBuilder(); const metal = film ? soft({ color: '#c9a04c', surface: 'brass', rough: 0.36, metal: 0.8, relief: 0.8 }) : steel(); const { left: L, right: R } = c; const topY = plan.top + 16; const D = 190
  const ys = [0, 1].map((r) => plan.top - (r + 1) * bookRoom.row + bookRoom.plank)
  for (const x of [L + 9, R - 9]) for (const z of [-12, -D + 12]) { if (film) w.add(new CylinderGeometry(6, 4.4, topY - F - 36, 28), at(x, (topY + F + 36) / 2, z), 1, 5); else br.add(new CylinderGeometry(6, 6, topY - F - 34, 28), at(x, (topY + F + 34) / 2, z)) }
  for (const y of ys) { if (film) { w.block({ x: L + 1, y: y - 14, z: -D, width: R - L - 2, height: 14, depth: D, bevel: 5, grain: 'x', seed: 6 }); br.block({ x: L + 14, y: y + 26, z: -9, width: R - L - 28, height: 3, depth: 3, bevel: 1.2, grain: 'x', seed: 3 }); if (items[0]?.[0]?.film) cradle(w, L + 18, y - 0.5, R - L - 36, 8) } else { ply(w, { x: L + 2, y: y - 12, width: R - L - 4, height: 12, z: -D, depth: D, grain: 'x', seed: 6 }); br.add(new CylinderGeometry(3, 3, R - L - 24, 16), at((L + R) / 2, y + 26, -8).multiply(turnZ(Math.PI / 2))) } }
  const handle = (z) => tube(film ? [[L + 9, topY - 8, z], [L + 9, topY + 16, z], [L + 26, topY + 26, z], [R - 26, topY + 26, z], [R - 9, topY + 16, z], [R - 9, topY - 8, z]] : [[L + 9, topY - 4, z], [L + 10, topY + 22, z], [L + 34, topY + 34, z], [R - 34, topY + 34, z], [R - 10, topY + 22, z], [R - 9, topY - 4, z]], film ? 3 : 6, metal)
  g.add(handle(-12), handle(-D + 12))
  const rubber = M.materials.rubber
  for (const x of [L + 12, R - 12]) { const r = film ? 33 : 17; for (const z of [2, -D + 10]) { const t = new TorusGeometry(r - 4, 4, 14, 56); put(g, mesh(measured(t), rubber), x, F + r, z); if (film) { for (let q = 0; q < 8; q++) br.add(new CylinderGeometry(0.9, 0.9, r - 5, 8), at(x, F + r, z).multiply(turnZ((q * Math.PI) / 4)).multiply(at(0, (r - 5) / 2, 0))); br.add(new CylinderGeometry(6, 6, 7, 24), at(x, F + r, z).multiply(turnX(Math.PI / 2))) } else put(g, cyl(r - 5, 7, plastic('#e8762a', { shelf: false }), 'z'), x, F + r, z) } }
  g.add(mesh(w.build(), film ? walnut() : birch()), mesh(br.build(), metal)); g.add(label((L + R) / 2 - 52, topY + 5, -8, 104, 16, 'Wishlist', { font: film ? 'Futura' : 'Avenir Next', size: 9.6 }))
  items.forEach((list, r) => { let x = L + 18; for (const it of list) { if (x + it.userData.w > R - 17) break; it.position.set(x, ys[r] + (it.film ? 2 : 0), -14); x += it.userData.w + 0.6; g.add(it) } }); return g
}
/** "Give away": a crate of walnut boards with a rope, and a milk crate of plastic. */
function crate2(kind) {
  const g = new Group(); const x = bookRoom.crate.x - 64; const w = 128; const h = 104; const d = 96; const z = 78
  if (kind === 'films') { const b = new SolidBuilder(); for (let i = 0; i < 3; i++) { b.block({ x, y: F + 3 + i * 34, z: z - 8, width: w, height: 31, depth: 8, bevel: 2, grain: 'x', seed: 5 + i, tint: 1.1 }); b.block({ x: x + 8, y: F + 3 + i * 34, z: z - d, width: w - 16, height: 31, depth: 8, bevel: 2, grain: 'x', seed: 9 + i, tint: 0.6 }); for (const a of [x, x + w - 8]) b.block({ x: a, y: F + 3 + i * 34, z: z - d, width: 8, height: 31, depth: d - 9, bevel: 1, grain: 'z', seed: 15 + i }) } const br = new SolidBuilder(); for (const a of [x - 0.6, x + w - 12]) br.block({ x: a, y: F + 1, z: z - 1, width: 12.6, height: h, depth: 2.2, bevel: 0.8, grain: 'y', seed: 3 }); g.add(mesh(b.build(), walnut()), mesh(br.build(), M.materials.brass)) }
  else { const m = plastic('#2f7f9a', { shelf: false, rough: 0.6, coat: 0.25 }); for (const zz of [z, z - d + 6]) { for (const y of [0, 92]) put(g, solid(w, 12, 6, m, 1.4), x, F + 2 + y, zz); for (let i = 0; i <= 8; i++) put(g, solid(i % 8 ? 4 : 9, 88, 5, m, 1), x + i * ((w - (i === 8 ? 9 : 4)) / 8), F + 8, zz - 0.5); for (let i = 1; i < 5; i++) put(g, solid(w - 6, 4, 5, m, 1), x + 3, F + 6 + i * 18, zz - 0.4) } for (const a of [x, x + w - 6]) for (let i = 0; i < 6; i++) put(g, solid(6, i ? 4 : 12, d, m, 1), a, F + 4 + i * 18, z - 0.5) }
  const dark = put(g, solid(w - 12, 1, d - 10, new MeshBasicMaterial({ color: '#0a0705' }), 0), x + 6, F + 12, z - 6); dark.castShadow = false
  g.add(label(x + w / 2 - 33, F + 42, z + 1.6, 66, 24, 'Give away', { font: kind === 'films' ? P.F.type : 'Avenir Next', size: 9 })); return g
}
/** The phone on the wall calls the front desk, as the bell in the room of the books. The address book hangs under it. */
function phone(kind, x = 1062, y = F + 280) {
  const g = new Group(); const z = WALL_Z + 2; const w = 70
  if (kind === 'films') {
    const m = plastic('#c4511c', { shelf: false, rough: 0.35 }); put(g, solid(w, 128, 26, m, 9, 6), x - w / 2, y, z + 26); put(g, cyl(27, 5, plastic('#efe2c4', { shelf: false }), 'z'), x, y + 46, z + 28); put(g, cyl(11, 6, soft({ color: '#fff4dc' }), 'z'), x, y + 46, z + 29)
    for (let i = 0; i < 10; i++) { const a = -0.9 + i * 0.5; put(g, cyl(3.9, 5.6, soft({ color: '#3a2016' }), 'z'), x + Math.cos(a) * 19, y + 46 + Math.sin(a) * 19, z + 28.2) }
    put(g, solid(94, 20, 20, m, 9.5, 6), x - 47, y + 96, z + 52); for (const a of [-37, 37]) put(g, cyl(16, 20, m, 'z', 14), x + a, y + 103, z + 40)
  } else {
    const m = plastic('#d4d8da', { shelf: false }); put(g, solid(w, 130, 18, plastic('#8e979b', { shelf: false }), 7, 5), x - w / 2, y, z + 18); put(g, solid(38, 142, 18, m, 9, 6), x - 28, y - 4, z + 36); const lcd = put(g, solid(26, 20, 0.6, new MeshStandardMaterial({ color: '#9ac47a', emissive: '#6a9a4a', emissiveIntensity: 0.5, roughness: 0.3 }), 0), x - 22, y + 92, z + 36.6); lcd.castShadow = false
    for (let i = 0; i < 12; i++) put(g, solid(6.6, 6, 2, plastic('#f4f6f6', { shelf: false }), 1), x - 21 + (i % 3) * 8.8, y + 74 - Math.floor(i / 3) * 10, z + 37.4); put(g, solid(14, 8, 2, plastic('#e8762a', { shelf: false }), 3), x - 16, y + 18, z + 37.6)
  }
  const pts = []; for (let i = 0; i < 120; i++) { const u = i / 119; pts.push([x - 30 + Math.sin(u * Math.PI) * -16 + Math.cos(i * 0.9) * 3, y + (kind === 'films' ? 96 : 4) - Math.sin(u * Math.PI) * 74 - u * (kind === 'films' ? 90 : 4), z + 26 + Math.sin(i * 0.9) * 3]) }
  g.add(tube(pts, 1.1, plastic(kind === 'films' ? '#a03e14' : '#9aa2a6', { shelf: false }))); g.add(label(x - 31, y - 17, z + 4, 62, 12, 'Front desk', { font: kind === 'films' ? 'Futura' : 'Avenir Next', size: 7.4 }))
  const book = solid(58, 66, 9, soft({ color: kind === 'films' ? '#6b1f1c' : '#2a5560', surface: 'leather', rough: 0.6 }), 2); put(g, book, x - 27, y - 98, z + 12); g.add(label(x - 21, y - 62, z + 12.6, 46, 17, 'Friends', { font: kind === 'films' ? 'Futura' : 'Avenir Next', size: 8 })); return g
}
/** Two half balls of enamel, as a lamp of 1968, and a ball of rice paper. */
export function epochLamp(kind, motor, night) {
  const lamp = createLamp({ materials: M.materials, room: ROOMS[kind], motor }); lamp.setShadowSize(4096); lamp.setOn(!night); for (let i = 0; i < 400; i++) motor.tick(0.05); lamp.key.visible = lamp.cone.visible = !night; lamp.moon.visible = night
  const { body, drop } = lamp; for (const i of [0, 1, 2]) body.children[i].visible = false
  const half = (r, up) => { const g = new SphereGeometry(r, 64, 28, 0, Math.PI * 2, 0, Math.PI / 2); if (!up) g.rotateX(Math.PI); return measured(g) }
  if (kind === 'films') { const m = plastic('#c4511c', { shelf: false, double: true, rough: 0.3 }); const inside = new MeshStandardMaterial({ color: '#ffe6c0', emissive: '#ffb060', emissiveIntensity: night ? 0 : 0.8, side: DoubleSide }); const q = [[half(58, true), m, -46], [half(28, false), m, -52]]; for (const [g, mm, y] of q) { const s = mesh(g, mm, [0, -drop + y, 0]); s.castShadow = false; body.add(s) } const c = mesh(half(56.6, true), inside, [0, -drop - 46.4, 0]); c.castShadow = false; body.add(c); const rim = mesh(measured(new TorusGeometry(58, 1.2, 8, 80).rotateX(Math.PI / 2)), chrome(), [0, -drop - 46, 0]); body.add(rim); for (let i = 0; i < 3; i++) { const a = i * 2.09 + 0.5; body.add(mesh(measured(new CylinderGeometry(0.8, 0.8, 34, 8)), chrome(), [Math.cos(a) * 24, -drop - 36, Math.sin(a) * 24])) } }
  else { const m = new MeshStandardMaterial({ color: '#f6ead0', roughness: 1, emissive: '#ffcf90', emissiveIntensity: night ? 0 : 0.62 }); const b = mesh(new SphereGeometry(62, 72, 40), m, [0, -drop - 44, 0]); b.castShadow = false; body.add(b); const wire = soft({ color: '#d8b888', rough: 0.9 }); for (let i = 1; i < 15; i++) { const a = -Math.PI / 2 + (i / 15) * Math.PI; const t = new TorusGeometry(Math.cos(a) * 62.2, 0.55, 6, 72); t.rotateX(Math.PI / 2); const s = mesh(measured(t), wire, [0, -drop - 44 + Math.sin(a) * 62.2, 0]); s.castShadow = false; body.add(s) } }
  return lamp
}
/** Small things of the time on the top of the cabinet. */
function trinkets(kind) {
  const g = new Group(); const top = kind === 'films' ? ROOMS.films.opening.top + 20 : ROOMS.games.opening.top + 26
  const vase = (x, z, prof, color) => put(g, mesh(measured(new LatheGeometry(prof.map(([a, b]) => new Vector2(a, b)), 56)), soft({ color, rough: 0.3, relief: 0.6, coat: 0.7, double: true })), x, top, z)
  if (kind === 'films') {
    vase(96, -90, [[0, 0], [24, 0], [34, 14], [36, 34], [24, 56], [10, 68], [9, 84], [13, 90]], '#b85a1c'); vase(152, -110, [[0, 0], [16, 0], [22, 10], [20, 26], [11, 36], [12, 44]], '#6b7a3a')
    // A small camera for 8 mm film.
    const x = 690; put(g, solid(66, 44, 26, soft({ color: '#2b2826', surface: 'leather', rough: 0.7 }), 5, 4), x, top + 26, -70); put(g, solid(66, 12, 27, chrome(), 3), x, top + 62, -69.4); put(g, cyl(13, 22, chrome(), 'z'), x + 20, top + 48, -62); put(g, cyl(10, 2, plastic('#141a2a', { shelf: false }), 'z'), x + 20, top + 48, -50.5); put(g, solid(16, 30, 20, soft({ color: '#2b2826', surface: 'leather' }), 5, 4), x + 26, top, -73); put(g, solid(34, 3, 34, chrome(), 1), x + 17, top, -66)
  } else {
    // A clear ball controller stand, two speakers, and figures of a game that nobody made.
    for (const x of [64, 420]) { put(g, solid(52, 84, 60, plastic('#c6cbce', { shelf: false }), 9, 6), x, top, -60); for (const [y, r] of [[30, 19], [64, 9]]) { put(g, cyl(r, 3, soft({ color: '#1c1f22', rough: 0.6 }), 'z'), x + 26, top + y, -60); put(g, mesh(measured(new TorusGeometry(r, 1.4, 10, 48)), chrome()), x + 26, top + y, -58.4) } }
    for (const [i, c] of ['#e8762a', '#3a9ab0', '#e6cf5a'].entries()) { const x = 640 + i * 46; put(g, mesh(measured(new SphereGeometry(16, 32, 20)), plastic(c, { shelf: false })), x, top + 38, -70); put(g, cyl(9, 26, plastic(c, { shelf: false }), 'y', 13), x, top + 13, -70); for (const e of [-1, 1]) put(g, mesh(measured(new SphereGeometry(3, 12, 10)), soft({ color: '#16120e', rough: 0.2 })), x + e * 5.6, top + 40, -55) }
    g.add(gamepad(300, top + 8, -50))
  } return g
}
/** A controller with a form of its own: a bean with two round pads. */
export function gamepad(x, y, z, color = '#c9ced0') { const g = new Group(); const m = plastic(color, { shelf: false }); put(g, solid(58, 30, 18, m, 8.8, 6), x, y, z); for (const a of [-4, 40]) { const s = put(g, mesh(measured(new SphereGeometry(13, 24, 18)), m), x + a + 11, y + 6, z - 9); s.scale.set(0.9, 1.2, 0.75) } for (const [a, c] of [[14, '#3a4044'], [44, '#e8762a']]) put(g, cyl(6, 4, plastic(c, { shelf: false }), 'z'), x + a, y + 18, z + 1); return g }

const PIER = 118
/** An oak column of the house with the names of the rooms at its left and right side. */
export function pier(x, left, right) {
  const g = new Group(); const b = new SolidBuilder(); const br = new SolidBuilder(); const w = PIER; const H = 1500
  b.block({ x: x - w / 2, y: F, z: WALL_Z, width: w, height: H, depth: 196, bevel: 4, grain: 'y', seed: 301 }); b.block({ x: x - w / 2 + 17, y: F + 104, z: WALL_Z + 190, width: w - 34, height: H, depth: 11, bevel: 5, grain: 'y', seed: 302, tint: 1.07 }); b.block({ x: x - w / 2 - 8, y: F, z: WALL_Z, width: w + 16, height: 76, depth: 210, bevel: 6, grain: 'x', seed: 303 }); b.block({ x: x - w / 2 - 4, y: F + 74, z: WALL_Z, width: w + 8, height: 9, depth: 204, bevel: 4, grain: 'x', seed: 304 })
  g.add(mesh(b.build(), M.materials.wood)); const z = WALL_Z + 203
  const names = [left, right].filter(Boolean); names.forEach(({ t, dir }, i) => {
    const W = 104; const h = 30; const y = 500 - i * 40; const plate = solid(W, h, 2.6, matter({ map: texture(P.canvas(W, h, 9, (c) => { P.rect(c, 0, 0, W, h, '#22463a'); c.strokeStyle = '#efe4c6'; c.lineWidth = 0.8; c.strokeRect(2.2, 2.2, W - 4.4, h - 4.4); const a = dir < 0 ? 12 : W - 12; P.poly(c, [[a - dir * 4, h / 2 - 5], [a + dir * 5, h / 2], [a - dir * 4, h / 2 + 5]], '#f3e9cd'); P.text(c, t, W / 2 - dir * 5, h / 2 + 0.6, 15.5, P.F.old, '#f3e9cd', 'center', 600) })), rough: 0.35, relief: 0.3, shelf: false }), 1.3); put(g, plate, x - W / 2, y, z); for (const s of [x - W / 2 + 4.6, x + W / 2 - 4.6]) br.add(new SphereGeometry(1.6, 12, 10), at(s, y + h - 4.6, z))
  }); g.add(mesh(br.build(), M.materials.brass)); return g
}
/** A flag sign at the edge of a column: the part of the passage that each window shows. */
export function flag(x, dir, t) {
  const g = new Group(); const br = new SolidBuilder(); const w = 34; const h = 158; const y = 420; const z = WALL_Z + 236
  put(g, solid(w, h, 3, matter({ map: texture(P.canvas(w, h, 9, (c) => { P.rect(c, 0, 0, w, h, '#22463a'); c.strokeStyle = '#efe4c6'; c.lineWidth = 0.8; c.strokeRect(2.2, 2.2, w - 4.4, h - 4.4); P.poly(c, [[w / 2 - dir * 5, 12], [w / 2 + dir * 7, 18.5], [w / 2 - dir * 5, 25]], '#f3e9cd'); c.save(); c.translate(w / 2, h / 2 + 12); c.rotate(-Math.PI / 2); P.text(c, t, 0, 1, 20, P.F.old, '#f3e9cd', 'center', 600); c.restore() })), rough: 0.35, relief: 0.3, shelf: false }), 1.4), x - w / 2, y, z); br.block({ x: x - w / 2 - 6, y: y + h + 1, z: z - 3, width: w + 12, height: 4, depth: 4, bevel: 1.6, grain: 'x', seed: 2 }); g.add(mesh(br.build(), M.materials.brass)); return g
}
export const NAMES = { books: 'Books', films: 'Films', games: 'Games' }
const ROW = ['books', 'films', 'games']
/** The columns stand here, seen from the room: only their edges with the flag signs are in the usual view. */
export const LEFT = -118; export const RIGHT = 1500
export function room2(kind, { motor, night = false, x = 0, items, from, to, sides = true, extra = true, lampOn = true } = {}) {
  if (kind === 'books') { const g = buildScene('books', { motor, night, x, from: from ?? -2600, to: to ?? 4000, cartItems: items, withLamp: lampOn }); if (sides) g.add(pier(RIGHT, { t: 'Books', dir: -1 }, { t: 'Films', dir: 1 }), flag(RIGHT - PIER / 2 - 16, 1, 'Films')); return g }
  const g = new Group(); g.position.x = x; const i = ROW.indexOf(kind); g.add(wall2(kind, from ?? (sides ? LEFT : -1400), to ?? (sides ? RIGHT : 2600)), kind === 'films' ? wallUnit() : mediaUnit(), trolley(kind, items), crate2(kind), phone(kind)); if (extra) g.add(trinkets(kind))
  const all = duster(bookRoom, motor); for (const n of ['duster', 'lever', 'cartLever']) { all[n].group.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true }); g.add(all[n].group) }
  if (lampOn) { const lamp = epochLamp(kind, motor, night); g.add(lamp.group); g.userData.lamp = lamp }
  if (sides) { g.add(pier(LEFT, { t: NAMES[ROW[i - 1]], dir: -1 }, { t: NAMES[kind], dir: 1 }), flag(LEFT + PIER / 2 + 16, -1, NAMES[ROW[i - 1]])); if (ROW[i + 1]) g.add(pier(RIGHT, { t: NAMES[kind], dir: -1 }, { t: NAMES[ROW[i + 1]], dir: 1 }), flag(RIGHT - PIER / 2 - 16, 1, NAMES[ROW[i + 1]])); else g.add(pier(RIGHT, { t: NAMES[kind], dir: -1 }, null)) }
  return g
}
// The things between the rooms.
function framed(it, x, y, w, h, wood) { const g = new Group(); const b = new SolidBuilder(); for (const [a, c, ww, hh] of [[0, 0, w, 9], [0, h - 9, w, 9], [0, 0, 9, h], [w - 9, 0, 9, h]]) b.block({ x: x + a, y: y + c, z: WALL_Z, width: ww, height: hh, depth: 12, bevel: 2.4, grain: ww > hh ? 'x' : 'y', seed: a + c }); g.add(mesh(b.build(), wood)); const m = matter({ map: texture(P.canvas(w - 16, h - 16, 4, (c, a, q) => { P.rect(c, 0, 0, a, q, '#efe6d2'); c.drawImage(cover(it), 12, 14, a - 24, q - 28) })), rough: 0.6, coat: 0.6, shelf: false, relief: 0.4 }); put(g, solid(w - 16, h - 16, 1, m, 0), x + 8, y + 8, WALL_Z + 6); return g }
function plant(x, z, kind) {
  const g = new Group(); const film = kind === 'films'; put(g, mesh(measured(new LatheGeometry([[0, 0], [52, 0], [66, 70], [64, 96], [58, 96], [58, 84]].map(([a, b]) => new Vector2(a, b)), 60)), soft({ color: film ? '#c98a4a' : '#d9dcd8', rough: 0.7, double: true })), x, F + 34, z); for (let i = 0; i < 3; i++) put(g, cyl(4, 44, walnut(), 'y', 3), x + Math.cos(i * 2.1) * 42, F + 18, z + Math.sin(i * 2.1) * 42)
  const leaf = (len, wid, bend) => { const p = new PlaneGeometry(wid, len, 8, 24); const q = p.attributes.position; for (let i = 0; i < q.count; i++) { const v = q.getY(i) / len + 0.5; const s = film ? Math.sin(Math.PI * Math.min(1, v * 0.96 + 0.02)) ** 0.7 : (1 - v ** 3) * (0.6 + 0.4 * v); const u = q.getX(i) / wid; q.setXYZ(i, u * wid * s, v * len * Math.cos(bend * v * 0.6), Math.abs(u) * wid * 0.35 * s + Math.sin(bend * v) * len * 0.36) } p.computeVertexNormals(); return measured(p) }
  const green = ['#2f5230', '#3f6a38', '#274a34'].map((c) => soft({ color: c, surface: 'leather', rough: 0.4, relief: 0.4, double: true, coat: 0.3 })); const n = film ? 26 : 15
  for (let i = 0; i < n; i++) { const a = i * 2.4; const o = new Group(); const l = film ? mesh(leaf(108, 54, 1), green[i % 3]) : mesh(leaf(230 + 90 * hash(i, 2, 2), 26, 0.25), green[i % 3]); const lift = film ? 130 + i * 11 : 118; l.rotation.x = film ? 0.9 - i * 0.022 : 0.05 + 0.18 * hash(i, 3, 3); l.position.set(0, 0, film ? 8 : 16 * hash(i, 4, 4)); o.add(l); o.rotation.y = a; put(g, o, x, F + lift, z) } if (film) for (let s = 0; s < 2; s++) g.add(tube([[x + s * 8, F + 110, z], [x - 8 + s * 14, F + 260, z], [x + s * 6, F + 430 - s * 90, z]], 3.2, walnut())); return g
}
function wallShelf(x, y, w, wood) { const b = new SolidBuilder(); b.block({ x, y, z: WALL_Z, width: w, height: 14, depth: 78, bevel: 4, grain: 'x', seed: 6 }); for (const a of [x + 26, x + w - 34]) b.block({ x: a, y: y - 30, z: WALL_Z, width: 8, height: 30, depth: 46, bevel: 3, grain: 'y', seed: 7 }); return mesh(b.build(), wood) }
function lenses(x, y) { const g = new Group(); [[17, 46], [22, 34], [13, 58], [26, 28], [15, 40]].reduce((a, [r, l], i) => { put(g, cyl(r, l, i % 2 ? chrome() : M.materials.brass), a + r, y + l / 2, WALL_Z + 42); put(g, cyl(r + 2.4, 6, soft({ color: '#1d1b1a', rough: 0.5 })), a + r, y + l * 0.3, WALL_Z + 42); put(g, cyl(r - 2.6, 1, plastic('#1c2a4a', { shelf: false, rough: 0.1 })), a + r, y + l + 0.4, WALL_Z + 42); return a + 2 * r + 13 }, x); return g }
function coats(x, y) { const g = new Group(); const b = new SolidBuilder(); b.block({ x, y, z: WALL_Z, width: 300, height: 26, depth: 14, bevel: 4, grain: 'x', seed: 6 }); g.add(mesh(b.build(), M.materials.wood)); const hooks = [36, 112, 188, 264]; for (const h of hooks) { put(g, cyl(4, 34, M.materials.brass, 'z'), x + h, y + 14, WALL_Z + 28); put(g, mesh(measured(new SphereGeometry(8, 20, 14)), M.materials.brass), x + h, y + 14, WALL_Z + 46) }
  // A scarf over a hook, and a hat.
  const s = new PlaneGeometry(46, 330, 24, 40); const p = s.attributes.position; for (let i = 0; i < p.count; i++) { const v = p.getY(i) / 330 + 0.5; p.setX(i, p.getX(i) * (1 - 0.55 * v ** 6)); p.setZ(i, Math.sin(p.getX(i) * 0.42) * 6 * (0.6 + v * 0.6)) } s.computeVertexNormals(); const t = texture(P.canvas(46, 330, 4, (c, w, h) => { P.rect(c, 0, 0, w, h, '#7a2a22'); for (let i = 0; i < 24; i++) P.rect(c, 0, i * 14, w, 5, i % 3 ? '#d9b36a' : '#23433a') })); put(g, mesh(measured(s), soft({ map: t, surface: 'cloth', rough: 1, double: true, sheen: 0.3 })), x + 112, y - 148, WALL_Z + 40)
  const hat = new LatheGeometry([[0, 44], [22, 45], [31, 38], [34, 6], [62, 0], [64, 2]].map(([a, c]) => new Vector2(a, c)), 60); const hm = mesh(measured(hat), soft({ color: '#4a3a2a', surface: 'cloth', rough: 1, double: true, sheen: 0.3 })); hm.rotation.x = 1.15; put(g, hm, x + 264, y + 2, WALL_Z + 52); return g }
/** A folding seat of a cinema: cast iron, plywood, and velvet. */
function seat(x) { const g = new Group(); const v = soft({ color: '#7a1f1c', surface: 'cloth', rough: 1, sheen: 0.4, relief: 0.8 }); const iron = soft({ color: '#2b2926', rough: 0.5, metal: 0.5, surface: 'brass' }); for (const s of [0, 1]) for (const a of [0, 168]) { put(g, solid(12, 250, 40, iron, 5, 4), x + a + s * 168, F, -90); put(g, solid(18, 12, 130, walnut(), 5, 4), x + a - 3 + s * 168, F + 246, -34); put(g, solid(18, 8, 110, iron, 3), x + a - 3 + s * 168, F, -50) } for (const s of [0, 1]) { const back = put(g, solid(146, 190, 24, v, 11, 6), x + 17 + s * 168, F + 170, -124); back.rotation.x = -0.12; const q = put(g, solid(146, 130, 30, v, 13, 6), x + 17 + s * 168, F + 92, -66); q.rotation.x = -0.22; put(g, solid(22, 14, 1.6, M.materials.brass, 1), x + 79 + s * 168, F + 334, -113) } return g }
function projector2(x) { const g = new Group(); const m = plastic('#8a8f7a', { shelf: false, coat: 0.2, rough: 0.5 }); const y = F + 292; for (const [a, z] of [[-80, -50], [80, -50], [-60, -190], [60, -190]]) { const l = cyl(5, 290, chrome(), 'y', 3.4); l.rotation.z = a * 0.0011; put(g, l, x + a * 0.86, F + 146, z) } put(g, solid(210, 11, 170, walnut(), 4), x - 105, y - 11, -40); put(g, solid(86, 108, 74, m, 8, 6), x - 34, y + 6, -86); put(g, solid(120, 9, 88, soft({ color: '#2b2926', rough: 0.6 }), 3), x - 52, y, -80); put(g, cyl(16, 50, chrome(), 'x'), x - 58, y + 52, -122); put(g, cyl(20, 12, soft({ color: '#1d1b1a' }), 'x'), x - 82, y + 52, -122); for (const [a, b] of [[-40, 150], [56, 134]]) { const f = put(g, cyl(33, 9, soft({ color: '#2a1d17', rough: 0.35 }), 'z'), x + a, y + b, -84); void f; for (const z of [-78, -90]) { put(g, mesh(measured(new TorusGeometry(46, 2, 10, 64)), chrome()), x + a, y + b, z); for (let i = 0; i < 3; i++) { const s = solid(4, 92, 1.4, chrome(), 0.4); s.geometry.translate(-2, -46, 0); s.rotation.z = (i * Math.PI) / 3; put(g, s, x + a, y + b, z) } } } for (let i = 0; i < 6; i++) put(g, solid(34, 3, 1.4, soft({ color: '#2b2926' }), 0.5), x + 8, y + 26 + i * 8, -85.4); put(g, cyl(8, 6, plastic('#c4511c', { shelf: false }), 'z'), x - 14, y + 90, -84); return g }
function screen2(x) { const g = new Group(); const b = chrome(); put(g, cyl(5, 620, b), x, F + 330, -150); for (const a of [-1, 1]) { const l = cyl(4, 200, b); l.rotation.z = a * 0.85; put(g, l, x + a * 70, F + 60, -130) } const pic = texture(P.canvas(330, 250, 4, (c, w, h) => { P.rect(c, 0, 0, w, h, '#17130f'); P.rect(c, 9, 9, w - 18, h - 18, '#e9e2cf') })); put(g, solid(330, 250, 2, soft({ map: pic, surface: 'cloth', rough: 0.8, relief: 0.4 }), 0), x - 165, F + 330, -140); put(g, cyl(10, 348, soft({ color: '#4a5a50', rough: 0.4 }), 'x'), x, F + 322, -138); put(g, cyl(5, 342, b, 'x'), x, F + 583, -138); return g }
/** A silver television with a tube, on a low bench of birch, with a console and a tidy cable. */
function tv2(x, night) {
  const g = new Group(); const w = new SolidBuilder(); ply(w, { x: x - 190, y: F + 118, width: 380, height: 16, z: -220, depth: 200, grain: 'x', seed: 4 }); ply(w, { x: x - 190, y: F + 26, width: 380, height: 14, z: -220, depth: 200, grain: 'x', seed: 5 }); for (const a of [-190, 176]) ply(w, { x: x + a, y: F + 40, width: 14, height: 78, z: -220, depth: 200, grain: 'y', seed: 6 }); g.add(mesh(w.build(), birch())); for (const a of [-170, 170]) for (const z of [-40, -200]) put(g, cyl(7, 28, steel()), x + a, F + 14, z)
  const y = F + 134; put(g, solid(290, 218, 150, plastic('#c4c9cc', { shelf: false }), 13, 7), x - 145, y + 6, -44); put(g, solid(230, 172, 4, soft({ color: '#202326', rough: 0.4 }), 8, 5), x - 115, y + 42, -41)
  const f = play(10); const pic = P.canvas(200, 150, 5, (c) => { const q = cover({ ...f, scene: 'racing' }, 0.71, false); c.drawImage(q, 0, q.height * 0.36, q.width, q.width * 0.75, 0, 0, 200, 150); P.rect(c, 10, 128, 60, 8, 'rgba(0,0,0,.6)'); P.rect(c, 11, 129, 38, 6, '#ffe23a'); P.text(c, 'LAP 2/3', 190, 16, 11, 'Avenir Next', '#fff', 'right', 800); for (let i = 0; i < 150; i += 1.4) P.rect(c, 0, i, 200, 0.5, 'rgba(0,0,0,.3)'); const v = c.createRadialGradient(100, 75, 60, 100, 75, 128); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.8)'); c.fillStyle = v; c.fillRect(0, 0, 200, 150) })
  const s = mesh(new PlaneGeometry(212, 157, 20, 20), new MeshPhysicalMaterial({ color: '#0a0c0e', roughness: 0.2, clearcoat: 1, emissive: '#fff', emissiveMap: texture(pic), emissiveIntensity: night ? 0.6 : 0.85 }), [x, y + 128, -39.6]); const p = s.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, 4 * (1 - (p.getX(i) / 106) ** 2) * (1 - (p.getY(i) / 78) ** 2)); s.geometry.computeVertexNormals(); s.castShadow = false; g.add(s)
  for (let i = 0; i < 5; i++) put(g, cyl(3, 3, chrome(), 'z'), x + 60 + i * 13, y + 25, -43); const l = new PointLight('#9ac4ff', night ? 16000 : 5000, 900, 2); l.position.set(x, y + 120, 60); g.add(l)
  // The console stands upright in the bench beside two cases.
  put(g, solid(170, 44, 130, plastic('#23262c', { shelf: false }), 6, 5), x - 150, F + 41, -56); put(g, solid(90, 3, 1, soft({ color: '#0b0c0e', rough: 0.3 }), 0), x - 130, F + 66, -55.4); sign2(g, x - 10, F + 50); const cable = []; for (let i = 0; i < 60; i++) cable.push([x + 66 + Math.cos(i * 0.62) * (26 - i * 0.12), F + 44 + i * 0.12, -80 + Math.sin(i * 0.62) * 20]); g.add(tube(cable, 2.2, plastic('#2b2f34', { shelf: false }))); put(g, solid(8, 10, 9, soft({ color: '#e8762a', surface: 'cloth' }), 2), x + 88, F + 42, -58); g.add(gamepad(x + 94, y + 1, -26)); return g
}
function sign2(g, x, y) { put(g, solid(10, 10, 0.5, matter({ map: texture(P.canvas(10, 10, 12, (c) => { P.rect(c, 0, 0, 10, 10, '#23262c'); sign(c, 'ps2', 5, 5, 3.4, '#9ac4ff') })), shelf: false }), 0), x, y, -55.2) }
/** A bag filled with beads, in wide corduroy. */
function beanbag(x) { const g = new SphereGeometry(150, 96, 64); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { let [a, b, c] = [p.getX(i) / 150, p.getY(i) / 150, p.getZ(i) / 150]; const t = Math.atan2(c, a); const w = 1 + 0.045 * Math.sin(t * 3 + b * 4) + 0.03 * Math.sin(t * 7); const top = b > 0 ? 1 - 0.36 * b * b : 1.04; a *= w * top * 1.12; c *= w * top * 0.72; b = b > 0 ? b * 0.98 - 0.16 * Math.exp(-((a + 0.1) ** 2) * 9) * b : b * 0.56; const rib = 1 + 0.008 * Math.sin(t * 70); p.setXYZ(i, a * 150 * rib, b * 150, c * 150 * rib) } g.computeVertexNormals(); return mesh(measured(g), soft({ color: '#c8602a', surface: 'cloth', rough: 1, sheen: 0.5, relief: 1.4 }), [x, F + 84, 40]) }
function pegs(x, y) { const g = new Group(); const b = new SolidBuilder(); ply(b, { x, y: y + 46, width: 330, height: 20, z: WALL_Z, depth: 14, grain: 'x', seed: 5 }); g.add(mesh(b.build(), birch())); for (const [i, c] of ['#c9ced0', '#3a2f74', '#e8762a', '#e8e8e6'].entries()) { const a = x + 20 + i * 78; put(g, cyl(4, 34, steel(), 'z'), a + 29, y + 54, WALL_Z + 28); g.add(tube([[a + 29, y + 14, WALL_Z + 24], [a + 22, y + 40, WALL_Z + 30], [a + 29, y + 60, WALL_Z + 34], [a + 37, y + 40, WALL_Z + 34], [a + 34, y - 60, WALL_Z + 30], [a + 24, y - 96, WALL_Z + 28], [a + 44, y - 100, WALL_Z + 28]], 1.6, plastic('#2b2f34', { shelf: false }))); g.add(gamepad(a, y - 18, WALL_Z + 34, c)) } return g }
/** The sign that hangs in the middle of a passage and names both rooms. */
function hanging(x, a, b) { const g = new Group(); const w = 420; const h = 72; const y = 652; const br = new SolidBuilder(); for (const s of [x - 130, x + 130]) br.add(new CylinderGeometry(1.6, 1.6, 700, 10), at(s, y + h + 346, -60)); g.add(mesh(br.build(), M.materials.brass)); put(g, solid(w, h, 9, [M.materials.wood, M.materials.wood, M.materials.wood, M.materials.wood, matter({ map: texture(P.canvas(w, h, 5, (c) => { P.rect(c, 0, 0, w, h, '#22463a'); c.strokeStyle = '#efe4c6'; c.lineWidth = 1.2; c.strokeRect(4, 4, w - 8, h - 8); P.poly(c, [[32, h / 2 - 9], [16, h / 2], [32, h / 2 + 9]], '#f3e9cd'); P.poly(c, [[w - 32, h / 2 - 9], [w - 16, h / 2], [w - 32, h / 2 + 9]], '#f3e9cd'); P.text(c, a, 44, h / 2 + 1, 31, P.F.old, '#f3e9cd', 'left', 600); P.text(c, b, w - 44, h / 2 + 1, 31, P.F.old, '#f3e9cd', 'right', 600); P.disc(c, w / 2, h / 2, 2.4, '#f3e9cd') })), rough: 0.35, relief: 0.3, shelf: false }), M.materials.wood], 2), x - w / 2, y, -56); return g }
/** The passage is as wide as the window: from the middle of one column to the middle of the next one. Its own origin is its middle. */
export const PASS = 1560
export function passage(a, b, { night = false, x = 0, light = true } = {}) {
  const g = new Group(); g.position.x = x; const h = PASS / 2; g.add(wall2('house', -h, h), pier(-h, { t: NAMES[a], dir: -1 }, { t: NAMES[b], dir: 1 }), pier(h, { t: NAMES[a], dir: -1 }, { t: NAMES[b], dir: 1 }), hanging(0, NAMES[a], NAMES[b]))
  const it = (scene, title, seed, game) => ({ scene, title, seed, game, by: 'Ida Morrow' })
  if (b === 'films') { g.add(framed(it('desert', 'The Salt Lantern', 131), -650, 400, 158, 226, walnut()), framed(it('duo', 'Nine Winters', 134), -462, 376, 158, 226, walnut()), wallShelf(-270, 470, 270, walnut()), lenses(-252, 484), coats(80, 575), plant(610, -150, 'films'), seat(-330), umbrella(440)) }
  else { g.add(screen2(-520), projector2(-250), wallShelf(-66, 420, 244, walnut()), lenses(-52, 434), pegs(190, 520), tv2(250, night), beanbag(600), plant(-690, -170, 'games')) }
  if (light) { const l = new PointLight(night ? '#9ab4e8' : '#ffd9a8', (night ? 60000 : 520000) * (light === true ? 1 : light), 0, 2); l.position.set(260, 900, 420); l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.radius = 6; l.shadow.bias = -0.002; l.shadow.normalBias = 1; g.add(l) } return g
}
function umbrella(x) { const g = new Group(); put(g, mesh(measured(new LatheGeometry([[0, 0], [34, 0], [38, 150], [35, 150], [33, 8]].map(([a, b]) => new Vector2(a, b)), 48)), soft({ color: '#b98d3e', surface: 'brass', metal: 0.9, rough: 0.4, double: true })), x, F, -150); const u = cyl(15, 250, soft({ color: '#1f3a44', surface: 'cloth', rough: 1 }), 'y', 5); u.rotation.z = -0.07; put(g, u, x + 4, F + 170, -150); const h = tube([[x + 13, F + 290, -150], [x + 16, F + 345, -150], [x + 28, F + 362, -150], [x + 42, F + 350, -150], [x + 42, F + 336, -150]], 4.4, walnut()); g.add(h); return g }
export { MeshBasicMaterial, BufferAttribute }
