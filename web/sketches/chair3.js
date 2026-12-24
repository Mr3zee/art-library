// Sketch code, not product code. The reading chair of the book room: worn leather, tufts, brass nails, and a small round table with an open book.
import { CylinderGeometry, ExtrudeGeometry, LatheGeometry, Matrix4, PlaneGeometry, Shape, SphereGeometry, Vector2 } from 'three'
import { hash } from '../src/design/noise.ts'
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import * as P from './paint.js'
import { Group, brassy, lathe, put, slab, soft, tube } from './kit3.js'
import { M, bookRoom } from './rooms.js'
import { measured, mesh, texture } from './things.js'

const F = bookRoom.floor
const HIDE = '#6a2616'
/** Worn leather: darker in the folds, and pale where people sit and hold the arms. */
const worn = (w, h, light = 0.5) => texture(P.canvas(w, h, 5, (x) => { P.rect(x, 0, 0, w, h, HIDE); const g = x.createRadialGradient(w / 2, h * 0.55, 8, w / 2, h * 0.55, w * 0.62); g.addColorStop(0, `rgba(186,104,58,${light})`); g.addColorStop(1, 'rgba(60,14,6,.25)'); x.fillStyle = g; x.fillRect(0, 0, w, h); for (let i = 0; i < 240; i++) { const [a, b, l] = [hash(i, 1, 51) * w, hash(i, 2, 51) * h, 4 + 16 * hash(i, 3, 51)]; const t = (hash(i, 4, 51) - 0.5) * 2.4; x.strokeStyle = i % 3 ? 'rgba(40,8,4,.20)' : 'rgba(224,150,100,.14)'; x.lineWidth = 0.25 + hash(i, 5, 51) * 0.4; x.beginPath(); x.moveTo(a, b); x.quadraticCurveTo(a + l * 0.5, b + t * 5, a + l, b + t * 3); x.stroke() } }))
const leather = (o = {}) => soft({ color: HIDE, surface: 'leather', rough: 0.44, relief: 1.1, coat: 0.22, ...o })
/** A soft cushion. `e` near 0 is a box, and 1 is an egg. The leather has shallow folds that come from the edges. */
function pillow(w, h, d, e, m, fold = 1.4, seed = 1) {
  const g = new SphereGeometry(1, 128, 80); const p = g.attributes.position; const pw = (v, k) => Math.sign(v) * Math.abs(v) ** k
  for (let i = 0; i < p.count; i++) { const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)]; let [x, y, z] = [pw(a, e), pw(b, e * 1.5), pw(c, e)]; const edge = Math.max(Math.abs(x), Math.abs(z)); const k = fold * edge ** 3 * (Math.sin(x * 17 + z * 5 + seed) * 0.5 + Math.sin(z * 21 - x * 4 + seed * 2) * 0.5); y = (y * h) / 2 + k * Math.sign(y) * (Math.abs(b) > 0.2 ? 1 : 0.3); p.setXYZ(i, (x * w) / 2, y, (z * d) / 2) }
  g.computeVertexNormals(); return mesh(measured(g), m)
}
/** The tufted back: a diamond net of buttons, deep folds between them, and round leather in each diamond. */
function tufts(w, h, m) {
  const g = new Group(); const [sx, sy] = [47, 42]; const geo = new PlaneGeometry(w, h, 260, 220); const p = geo.attributes.position
  const at = (x, y) => { const u = x / sx + (y + 4) / sy; const v = x / sx - (y + 4) / sy; const puff = Math.abs(Math.sin((Math.PI * u) / 1) * Math.sin((Math.PI * v) / 1)) ** 0.38; const [ex, ey] = [Math.min(1, (w / 2 - Math.abs(x)) / 20), Math.min(1, (h / 2 - Math.abs(y)) / 20)]; const side = Math.sqrt(Math.max(0, 1 - (1 - ex) ** 2)) * Math.sqrt(Math.max(0, 1 - (1 - ey) ** 2)); return side * (14 + puff * 11 + Math.sin(x * 0.4 + y * 0.23) * 0.35) }
  for (let i = 0; i < p.count; i++) p.setZ(i, at(p.getX(i), p.getY(i))); geo.computeVertexNormals(); g.add(mesh(measured(geo), m)); const b = leather({ rough: 0.36 })
  for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) { if ((i + j) % 2) continue; const [x, y] = [(i * sx) / 2, (j * sy) / 2 - 4]; if (Math.abs(x) > w / 2 - 17 || Math.abs(y) > h / 2 - 15) continue; put(g, lathe([[0, 3.4], [2.6, 2.8], [4, 1], [4.2, 0]], b, 'z', 28), x, y, at(x, y) - 0.6) }
  return g
}
/** The front of an arm: a round scroll above a narrow post. */
const scroll = (r, h, foot) => { const s = new Shape(); s.moveTo(-foot, 0); s.lineTo(foot, 0); s.bezierCurveTo(foot, h * 0.4, r * 0.55, h - r * 2, r * 0.8, h - r * 1.6); s.absarc(0, h - r, r, -0.64, Math.PI + 0.64, false); s.bezierCurveTo(-r * 0.55, h - r * 2, -foot, h * 0.4, -foot, 0); return s }
/** The chair. `x` is the middle of the extension: the chair stands at its left, and the table at its right. */
export function chair3(x) {
  const all = new Group(); const g = new Group(); g.position.set(x - 52, F, -92); g.rotation.y = 0.2; all.add(g); const m = leather(); const brass = brassy({ rough: 0.26 }); const wood = new SolidBuilder(); const W = 262; const low = 46
  const nail = (parent, a, b, c) => put(parent, lathe([[0, 1.9], [1.7, 1.5], [2.6, 0.4], [2.7, 0]], brass, 'z', 18), a, b, c)
  // The body, and the back with a round top that leans to the wall.
  put(g, slab(W - 34, 62, 168, m, 8, { bevel: 7, seg: 8 }), -(W - 34) / 2, low, 78); const back = new Group(); back.position.set(0, low + 92, -52); back.rotation.x = -0.13; g.add(back); put(back, slab(232, 222, 46, m, [64, 64, 10, 10], { bevel: 19, seg: 12 }), -116, -44, 10)
  const t = tufts(186, 168, soft({ map: worn(186, 168, 0.42), surface: 'leather', rough: 0.4, relief: 0.8, coat: 0.25 })); put(back, t, 0, 84, 5)
  const edge = tube([[-106, -20, 11], [-107, 60, 12], [-104, 116, 12], [-86, 150, 12], [-56, 166, 12], [0, 170, 12], [56, 166, 12], [86, 150, 12], [104, 116, 12], [107, 60, 12], [106, -20, 11]], 2.6, m, 14); back.add(edge)
  // The arms are round rolls. Brass nails follow the scroll at the front.
  for (const s of [-1, 1]) {
    const r = 29; const h = 136; const e = new ExtrudeGeometry(scroll(r - 5, h - 5, 13), { depth: 150, bevelEnabled: true, bevelSize: 5, bevelThickness: 5, bevelSegments: 7, curveSegments: 40 }); const arm = put(g, mesh(measured(e), m), s * (W / 2 - 12), low, -70); void arm
    const pts = scroll(r - 7, h - 9, 11).getSpacedPoints(46); pts.forEach((q) => { if (q.y > 6) nail(g, s * (W / 2 - 12) + q.x, low + q.y + 2, 84.6) }); const k = put(g, pillow(47, 15, 148, 0.5, soft({ map: null, color: '#8a3d22', surface: 'leather', rough: 0.36, relief: 0.9, coat: 0.3 }), 0.8, s), s * (W / 2 - 12), low + h - 4, 2); k.castShadow = false
  }
  // One loose cushion with a seam, and the low front with a row of nails.
  const c = put(g, pillow(190, 50, 168, 0.3, soft({ color: '#7c321c', surface: 'leather', rough: 0.4, relief: 1, coat: 0.26 }), 2.4, 3), 0, low + 80, 16); c.rotation.x = 0.03; const seam = []; for (let i = 0; i <= 40; i++) { const a = (i / 40) * 6.283; const q = (v) => Math.sign(v) * Math.abs(v) ** 0.3; seam.push([q(Math.cos(a)) * 95.4, low + 88 + Math.sin(a * 6) * 0.5, 16 + q(Math.sin(a)) * 84.4]) } g.add(tube(seam, 1.7, m, 6))
  put(g, slab(192, 40, 8, m, 6, { bevel: 3 }), -96, low + 4, 84); for (let i = 0; i <= 30; i++) nail(g, -90 + i * 6, low + 9, 84.4)
  // Turned oak feet on brass wheels.
  const turned = (list) => new LatheGeometry(list.map(([a, b]) => new Vector2(a, b)), 48); for (const [a, b] of [[-W / 2 + 24, 66], [W / 2 - 24, 66], [-W / 2 + 34, -66], [W / 2 - 34, -66]]) { wood.add(turned([[0, 13], [6, 13], [8, 18], [6.4, 22], [11, 30], [13, 39], [11, 48], [0, 48]]), new Matrix4().makeTranslation(a, 0, b), 0.95, a + 200); put(g, lathe([[0, 9], [7.4, 9], [7.8, 14], [0, 14]], brass), a, 0, b); const q = new CylinderGeometry(6.4, 6.4, 6, 32); q.rotateX(Math.PI / 2); put(g, mesh(measured(q), brass), a, 6.4, b) } g.add(mesh(wood.build(), M.materials.wood))
  all.add(table(x + 146)); return all
}
/** A round table on one turned pillar with three feet. A book lies on it with its pages down, as a reader leaves it for a minute. */
function table(x) {
  const g = new Group(); g.position.set(x, F, -70); const b = new SolidBuilder(); const H = 196; const turned = (list) => new LatheGeometry(list.map(([a, c]) => new Vector2(a, c)), 72); const none = new Matrix4()
  b.add(turned([[0, H - 9], [54, H - 9], [57, H - 6], [55.4, H - 4], [58, H - 2], [57, H], [0, H]]), none, 1.05, 3); b.add(turned([[0, 30], [10, 30], [15, 36], [15, 44], [9, 50], [7, 58], [12, 72], [15, 88], [12, 106], [7, 128], [6, 146], [10, 154], [7, 160], [12, 172], [20, H - 9], [0, H - 9]]), none, 0.98, 8)
  for (let i = 0; i < 3; i++) { const a = 0.52 + i * 2.094; const s = new Shape(); s.moveTo(6, 30); s.bezierCurveTo(26, 34, 32, 14, 50, 0); s.lineTo(58, 0); s.bezierCurveTo(52, 26, 34, 48, 6, 46); s.lineTo(6, 30); const f = new ExtrudeGeometry(s, { depth: 8, bevelEnabled: true, bevelSize: 1.6, bevelThickness: 1.6, bevelSegments: 4, curveSegments: 20 }); f.translate(0, 0, -4); b.add(f, new Matrix4().makeRotationY(a), 0.96, 14 + i) } g.add(mesh(b.build(), M.materials.wood))
  const cover = soft({ color: '#1f4a3b', surface: 'cloth', rough: 0.85, relief: 1.2, double: true }); const page = soft({ color: '#ece0c2', surface: 'paper', rough: 1 }); const o = new Group(); o.position.set(-2, H, 4); o.rotation.y = 0.5; g.add(o); const lean = 0.3
  for (const s of [-1, 1]) { const half = new Group(); half.position.set(0, 13, 0); half.rotation.z = -s * lean; o.add(half); const c = slab(40, 2, 58, cover, 0.8, { bevel: 0.6 }); put(half, c, s > 0 ? 0 : -40, 0, 29); const q = slab(36, 5.4, 53, page, 0.8, { bevel: 0.5 }); put(half, q, s > 0 ? 1 : -37, -5.6, 26.5) }
  const spine = new CylinderGeometry(5, 5, 58, 32, 1, true, 0, Math.PI * 2); spine.rotateX(Math.PI / 2); put(o, mesh(measured(spine), cover), 0, 10.4, 0); for (const z of [-20, 20]) { const r = new CylinderGeometry(5.3, 5.3, 1.2, 32, 1, true); r.rotateX(Math.PI / 2); put(o, mesh(measured(r), brassy()), 0, 10.4, z) } return g
}
