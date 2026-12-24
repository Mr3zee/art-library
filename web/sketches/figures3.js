// Sketch code, not product code. One small figure for each room. The same figures are in the choice of the first room and on the front desk.
import { CylinderGeometry, Matrix4, MeshStandardMaterial } from 'three'
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import * as P from './paint.js'
import { can3 } from './cans3.js'
import { case3 } from './games3.js'
import { Group, brassy, card, cyl, gloss, lathe, put, range, slab, steel, tape } from './kit3.js'
import { race } from './race3.js'
import { M } from './rooms.js'
import { pad3, projector3, walnutWood } from './rooms3.js'
import { RED, lowCabinet, red } from './steel3.js'
import { S, book, solid, texture } from './things.js'

const own = { own: true }
/** A row of real items at a small scale. */
const line = (g, list, x, right, y, z, s) => { for (const o of list) { const w = o.userData.w * s; if (x + w > right) break; o.scale.setScalar(s); put(g, o, x, y, z); x += w + 0.12 } return x }
const bare = (make) => { S.bare = true; const r = make(); S.bare = false; return r }
/** Books: a small oak bookcase with real small books, and a green lamp. */
function books() {
  const g = new Group(); const b = new SolidBuilder(); const w = 112; const d = 36; const h = 93; const add = (x, y, z, ww, hh, dd, o = {}) => b.block({ x, y, z, width: ww, height: hh, depth: dd, bevel: 1, grain: ww > hh ? 'x' : 'y', seed: x + y + 90, ...o })
  add(-w / 2 - 2, 0, -d, w + 4, 6, d + 2, { bevel: 1.4 }); for (const x of [-w / 2, w / 2 - 4]) add(x, 6, -d, 4, h - 6, d); add(-1.6, 6, -d, 3.2, h - 6, d - 1); add(-w / 2 + 2, 6, -d, w - 4, h - 6, 2, { tint: 0.7 }); for (const y of [6, 48]) add(-w / 2 + 3, y, -d + 1, w - 6, 3, d - 2); add(-w / 2 - 1.6, h, -d - 1, w + 3.2, 3, d + 3, { bevel: 1 }); add(-w / 2 - 3.6, h + 3, -d - 2, w + 7.2, 3.4, d + 6, { bevel: 1.5 }); g.add(mesh2(b.build(), M.materials.wood))
  const list = bare(() => range(56, 0, (i) => book(i))); let i = 0; for (const y of [9.2, 51.2]) for (const [x, r] of [[-w / 2 + 4.6, -2.2], [2.2, w / 2 - 4.6]]) { line(g, list.slice(i, i + 14), x, r, y, -4, 0.152); i += 14 }
  const brass = brassy(own); const green = gloss('#1f5a42', { ...own, rough: 0.2, double: true }); put(g, lathe([[0, 3], [4, 2.6], [8, 1.4], [8.6, 0]], brass), 30, h + 6.4, -16); put(g, cyl(0.9, 16, brass), 30, h + 16, -16); put(g, lathe([[13, 0], [12.6, 3], [8, 8], [2.6, 10.4], [0, 10.8]], green), 30, h + 20, -16); put(g, lathe([[0, 2], [1.4, 1.2], [1.6, 0]], brass), 30, h + 30.6, -16); return g
}
function mesh2(geometry, m) { const o = solid(1, 1, 1, m, 0); o.geometry = geometry; return o }
/** Films: a small walnut cabinet with cans and pale drawers, and the projector on it. */
function films() {
  const g = new Group(); const b = new SolidBuilder(); const w = 112; const d = 38; const wood = walnutWood(); const add = (x, y, z, ww, hh, dd, o = {}) => b.block({ x, y, z, width: ww, height: hh, depth: dd, bevel: 1, grain: ww > hh ? 'x' : 'y', seed: x + y + 40, ...o })
  for (const [x, l] of [[-46, 0.16], [46, -0.16]]) for (const z of [-7, -31]) b.add(new CylinderGeometry(2.6, 1.5, 9, 24), new Matrix4().makeTranslation(x - l * 4, 4.5, z).multiply(new Matrix4().makeRotationZ(l)), 0.95, 5)
  add(-w / 2, 8, -d, w, 3, d); add(-w / 2, 22, -d, w, 2.6, d); add(-w / 2 - 1, 62, -d - 1, w + 2, 4, d + 2, { bevel: 1.6 }); for (const x of [-w / 2, w / 2 - 3]) add(x, 10, -d, 3, 53, d - 1); g.add(mesh2(b.build(), wood)); put(g, solid(w - 6, 52, 1, gloss('#1a100b', { ...own, coat: 0, rough: 1 }), 0), -w / 2 + 3, 10, -d + 2)
  const names = ['A', 'F', 'N', '+']; range(4, 0, (i) => { const x = -w / 2 + 4 + i * 26.1; put(g, slab(25, 9.6, 3, i === 3 ? gloss('#e2591b', own) : gloss('#eddfbf', { ...own, rough: 0.5 }), 1, { bevel: 0.5 }), x, 11.8, -1); put(g, lathe([[0, 2.4], [1.2, 2], [0.8, 0]], brassy(own), 'z', 24), x + 12.5, 16.6, -1); void names })
  const list = bare(() => range(26, 3, (i) => can3(i, { own: true }))); line(g, list, -w / 2 + 4, w / 2 - 4, 24.8, -1.6, 0.196)
  const p = projector3(0).children.find((o) => o.isGroup && o.children.length > 40); p.scale.setScalar(0.19); put(g, p, -1, 66, 0); p.position.z = -4; return g
}
/** Games: the low red cabinet, and on it a television, two cases, and a controller. */
function games() {
  const g = new Group(); const c = lowCabinet(462, 0, 190.6); const near = gloss(RED, { ...own, rough: 0.3 }); c.traverse((k) => { if (k.material === red()) k.material = near }); c.scale.setScalar(0.244); put(g, c, -56.4, 0, -4); const y = 46.8; const silver = gloss('#c9ced1', { ...own, rough: 0.35 }); const dark = gloss('#1d2225', own)
  put(g, slab(58, 47, 6, silver, 5, { bevel: 2 }), -46, y + 1.4, -9); put(g, slab(50, 41, 20, gloss('#aeb5b9', own), 5, { bevel: 3 }), -42, y + 3, -14); put(g, slab(36, 2, 18, dark, 1), -35, y, -12); put(g, slab(48, 34, 1, dark, 2.6), -41, y + 10.4, -8.2)
  const m = new MeshStandardMaterial({ color: '#0a0c0e', roughness: 0.2, emissive: '#ffffff', emissiveIntensity: 0.9, emissiveMap: texture(P.canvas(232, 168, 4, (x) => race(x, 232, 168, 0.12))) }); put(g, slab(44, 30, 0.6, m, 1.8), -39, y + 12.4, -7.8).castShadow = false; put(g, cyl(1.5, 0.8, gloss('#17a9b8', own), 'z'), -17, y + 6, -8.6)
  let x = 18; for (const [i, on] of [[4, 'ps2'], [9, 'x360'], [14, 'switch'], [20, 'wii'], [7, 'ps4'], [11, 'xone'], [2, 'other']]) { const k = bare(() => case3(i, { platform: on, own: true })); k.scale.setScalar(0.235); put(g, k, x, y, -10); x += k.userData.w * 0.235 + 0.15 }
  const pad = pad3(0, 0, 0); pad.scale.setScalar(0.26); put(g, pad, 18, y - 0.4, 3); void steel; return g
}
const KINDS = { books: [books, 'Books', '#1f4a3b'], films: [films, 'Films', '#e2591b'], games: [games, 'Games', '#138a98'] }
/** The figure on its oak base with a name plate. The origin is the middle of the front edge of the base, on the ground. */
export function figure3(kind) {
  const [make, name, color] = KINDS[kind]; const g = new Group(); const b = new SolidBuilder(); b.block({ x: -66, y: 0, z: -48, width: 132, height: 13, depth: 60, bevel: 3.4, grain: 'x', seed: 3 + name.length }); b.block({ x: -69, y: 0, z: -51, width: 138, height: 5, depth: 66, bevel: 2, grain: 'x', seed: 9 + name.length, tint: 0.92 }); g.add(mesh2(b.build(), M.materials.wood)); const o = make(); o.scale.setScalar(0.98); put(g, o, 0, 13, 0)
  put(g, slab(56, 15, 1.6, gloss(color, own), 3, { bevel: 0.6 }), -28, 0.4, 16.4); put(g, card(50, 11, (x, w, h) => { P.paper(x, w, h, '#f7efda', 9); P.text(x, name, w / 2, h / 2 + 0.4, 10, P.F.old, P.INKS.INK, 'center', 600) }, { own: true, k: 16 }), -25, 2.4, 17); return g
}
void tape
