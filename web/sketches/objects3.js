// Sketch code, not product code. The final round: the objects that a user presses, in the style of each room.
import { Color, CylinderGeometry, DoubleSide, InstancedMesh, LatheGeometry, Matrix4, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry, TorusGeometry, Vector2 } from 'three'
import { CapsuleGeometry } from 'three'
import { tokens } from '../src/design/design.ts'
import { hash } from '../src/design/noise.ts'
import { WALL_Z } from '../src/world/objects/parts.ts'
import { planCart } from '../src/world/objects/plans.ts'
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import * as P from './paint.js'
import { GROOVE, grooved } from './groove3.js'
import { can3 } from './cans3.js'
import { M, bookRoom, duster, label } from './rooms.js'
import { measured, mesh, solid, S } from './things.js'
import { lock, louvers, red, strip3 } from './steel3.js'
import { cartLeverFilms, leverFilms } from './filmLever3.js'
import { cartPanel, leverPanel } from './panel3.js'
import { Group, at, brassy, card, chrome, clear, cyl, gloss, helix, lathe, put, range, ring, slab, soft, steel, tape, tube, turnX, turnZ } from './kit3.js'

const F = bookRoom.floor
/** The color of the hand: in each room, the part that you touch has one color that nothing else has. */
export const HAND = { films: '#e2591b', games: '#17a9b8' }
const IVORY = '#f0e4c6'
const SILVER = '#c9ced1'
export const walnut = () => M.styles.films.wood
export const birch = () => M.styles.games.wood

/** `side` is the outer side of the cabinet, and `post` is the right front post of the trolley. */
export const lever3 = (kind, side) => (kind === 'films' ? leverFilms(side, side + 18, 500, 676) : leverPanel(side, side + 17, 478))
export const cartLever3 = (kind, post) => (kind === 'films' ? cartLeverFilms(post, 1335, 290) : cartPanel(post, 1331, 292, 6))

/** The feather duster of today with an orange handle, and a duster of microfiber on a steel handle. */
export function duster3(kind, motor, x, y) {
  const g = new Group()
  if (kind === 'films') {
    const d = duster(bookRoom, motor).duster.group; const orange = gloss(HAND.films, { rough: 0.25 }); d.traverse((o) => { if (!o.isMesh && !o.isInstancedMesh) return; o.castShadow = o.receiveShadow = true; const ms = M.materials; if (o.material === ms.wood) o.material = orange; else if (o.material === ms.brass) o.material = chrome() })
    const o = new Group(); o.add(d); d.position.x -= bookRoom.duster.x; d.position.y -= bookRoom.duster.y; o.scale.set(0.74, 0.86, 0.8); o.position.set(x, y, WALL_Z * 0.2); g.add(o); return g
  }
  put(g, slab(30, 34, 5, gloss(SILVER), 9), x - 15, y - 14, WALL_Z + 5); put(g, cyl(3, 20, steel(), 'z'), x, y, WALL_Z + 14)
  const z = WALL_Z + 24; put(g, ring(5.4, 1.5, steel()), x, y - 3, z); put(g, cyl(3, 34, steel()), x, y - 26, z); put(g, lathe([[0, 0], [5.6, 1], [7, 6], [6.2, 20], [7.4, 34], [5.6, 42], [0, 43]], clear(HAND.games)), x, y - 80, z); put(g, cyl(2.6, 90, steel()), x, y - 120, z)
  // 900 soft loops of fiber around the rod.
  const n = 1000; const fibre = new InstancedMesh(measured(new CapsuleGeometry(2.2, 11, 4, 8)), soft({ color: '#ffffff', surface: 'cloth', rough: 1, sheen: 0.5 }), n); const o = new Matrix4(); const c = new Color()
  for (let i = 0; i < n; i++) { const u = i / n; const a = i * 2.39996; const r = 8 + 7 * Math.sin(Math.PI * Math.min(1, u * 0.96 + 0.06)) ** 0.6; const h = -92 - u * 98; o.makeTranslation(x + Math.cos(a) * r, y + h, z + Math.sin(a) * r).multiply(new Matrix4().makeRotationY(-a)).multiply(turnZ(1.15 + 0.5 * hash(i, 3, 3))); fibre.setMatrixAt(i, o); fibre.setColorAt(i, c.set(i % 5 ? '#c6de3a' : '#a9c62a').multiplyScalar(0.8 + 0.4 * hash(i, 5, 5))) }
  fibre.castShadow = fibre.receiveShadow = true; g.add(fibre, put(new Group(), cyl(7.5, 92, soft({ color: '#8aa31f', surface: 'cloth', rough: 1 })), x, y - 141, z)); return g
}
/** The phone calls the front desk. Films: a wall phone with a dial, about 1968. Games: a door station of about 2003. */
export function phone3(kind, x, y) {
  const g = new Group(); const z = kind === 'films' ? WALL_Z + 13 : WALL_Z
  if (kind === 'films') {
    const m = gloss(HAND.films, { rough: 0.24 }); const w = 82
    put(g, slab(w + 22, 96, 16, chrome({ rough: 0.3 }), 9, { bevel: 1.2 }), x - w / 2 - 11, y + 6, z + 4); for (const a of [-1, 1]) for (const b of [y + 13, y + 95]) put(g, lathe([[0, 2], [2.4, 1.6], [3.2, 0]], brassy(), 'z', 28), x + a * (w / 2 + 5.4), b, z + 4)
    put(g, slab(w, 118, 30, m, [22, 22, 12, 12], { bevel: 7 }), x - w / 2, y, z + 31)
    // The dial: a pale ring with ten round holes, and a plate that turns.
    const d = [x, y + 48]; put(g, lathe([[0, 2], [30, 2], [32.4, 1], [33, 0]], gloss(IVORY), 'z', 96), ...d, z + 31); const plate = slab(56, 56, 2.4, chrome({ rough: 0.3 }), 27.9, { bevel: 0.7, holes: range(10, 0, (i) => { const a = -0.55 + i * 0.52; return [28 + Math.cos(a) * 20, 28 + Math.sin(a) * 20, 4.6] }) }); put(g, plate, d[0] - 28, d[1] - 28, z + 37)
    put(g, lathe([[0, 2.4], [9, 2], [11, 0]], gloss(IVORY), 'z'), ...d, z + 37); put(g, solid(8, 2, 3, chrome(), 0.8), d[0] + 20, d[1] - 19, z + 38, -0.7)
    // The receiver lies across the top in two forks.
    const yy = y + 108; for (const a of [-27, 27]) put(g, lathe([[0, 0], [7, 0], [6, 10], [8, 13], [0, 13]], chrome(), 'z'), x + a, yy, z + 26); const h = tube([[x - 47, yy - 1, z + 54], [x - 34, yy + 5, z + 56], [x - 16, yy + 9, z + 57], [x + 16, yy + 9, z + 57], [x + 34, yy + 5, z + 56], [x + 47, yy - 1, z + 54]], 8.6, m, 16); g.add(h)
    for (const e of [-1, 1]) put(g, lathe([[0, 0], [15, 0], [17, 3], [16, 10], [11, 18], [7, 22], [0, 23]], m), x + e * 45, yy - 15, z + 54)
    // The cord is a real coil.
    const p = []; for (let i = 0; i <= 420; i++) { const u = i / 420; const a = i * 0.62; const cy = yy - 16 - Math.sin(u * Math.PI) * 48 - u * 62; const cx = x - 45 + Math.sin(u * Math.PI) * -7 + u * 24; p.push([cx + Math.cos(a) * 3.1, cy, z + 50 - u * 26 + Math.sin(a) * 3.1]) } g.add(tube(p, 1, gloss('#a53a0e'), 3))
    put(g, slab(102, 20, 3, chrome({ rough: 0.3 }), 3), x - 51, y - 19, z + 3); put(g, tape('Front desk', { w: 98, h: 16.6, size: 14.8, color: '#1d1a19' }), x - 49, y - 17.3, z + 3.8); return g
  }
  const w = 74; put(g, slab(w + 8, 136, 5, red(), 3, { bevel: 1.2 }), x - w / 2 - 4, y - 4, z + 5); put(g, slab(w, 128, 14, gloss(SILVER, { rough: 0.42 }), 4, { bevel: 2.4 }), x - w / 2, y, z + 19)
  const lcd = new MeshStandardMaterial({ color: '#a9c98f', emissive: '#7fae62', emissiveIntensity: 0.35, roughness: 0.25 }); put(g, slab(54, 32, 2, gloss('#1d2225'), 5), x - 27, y + 86, z + 20.4); put(g, slab(48, 26, 1, lcd, 2), x - 24, y + 89, z + 21); put(g, card(48, 28, (k, a, b) => { P.rect(k, 0, 0, a, b, '#a9c98f'); P.text(k, 'Front', a / 2, b * 0.28, 14.8, 'Menlo', '#1d2a18', 'center', 700); P.text(k, 'desk', a / 2, b * 0.76, 14.8, 'Menlo', '#1d2a18', 'center', 700) }, { t: 0.2, k: 14, relief: 0 }), x - 24, y + 88, z + 21.4)
  louvers(g, x - 24, y + 61, z + 19, 48, 3, 7.6, gloss(SILVER, { rough: 0.42 }))
  put(g, ring(19.5, 1.2, chrome()), x, y + 32, z + 20); put(g, lathe([[0, 7], [10, 6.6], [16, 5], [18, 2], [18, 0]], clear(HAND.games), 'z'), x, y + 32, z + 19); const bell = card(15, 15, (k) => { k.clearRect(0, 0, 15, 15); k.fillStyle = '#ffffff'; k.beginPath(); k.moveTo(2.4, 11.4); k.quadraticCurveTo(4, 9.6, 4, 6.4); k.bezierCurveTo(4, 1.6, 11, 1.6, 11, 6.4); k.quadraticCurveTo(11, 9.6, 12.6, 11.4); k.fill(); k.beginPath(); k.arc(7.5, 12.6, 1.5, 0, 7); k.fill() }, { t: 0.1, k: 14, relief: 0 }); bell.material.transparent = true; bell.castShadow = false; put(g, bell, x - 7.5, y + 24.5, z + 26.4); return g
}
/** The holder for a spare shelf label. A new shelf starts with it. */
export function spare3(kind, x, y) {
  const g = new Group(); const z = WALL_Z + (kind === 'films' ? 8 : 4)
  if (kind === 'films') { put(g, slab(126, 28, 4, gloss(IVORY), 6), x - 63, y - 6, z); put(g, tape('+ New shelf', { w: 106, h: 16.8, size: 14.8, color: HAND.films }), x - 53, y, z + 0.9); for (const a of [-58, 58]) put(g, lathe([[0, 1.4], [1.7, 1], [2, 0]], chrome(), 'z', 20), x + a, y + 8, z); return g }
  put(g, slab(118, 32, 4, red(), 0.6, { bevel: 0.5, seg: 2 }), x - 59, y - 8, z); put(g, strip3('+ New shelf', 92, 17.4, 14.6, '#5fd6e0'), x - 37, y - 0.5, z + 0.6); lock(g, x - 47, y + 8, z, 5); return g
}
/** The name of a shelf at the front edge of its board. */
export function name3(kind, x, y, t) {
  const g = new Group(); const w = kind === 'films' ? t.length * 8.5 + 8 : 146; const a = x + 56 - w / 2
  if (kind === 'films') { put(g, slab(w + 8, 19, 2.4, chrome({ rough: 0.3 }), 3), a - 4, y - 2, 7); put(g, tape(t, { w, h: 15.4, size: 13.6 }), a, y - 0.2, 7.9) } else put(g, strip3(t, w, 16.4, 13.6), a, y - 0.8, y < 300 ? 20.6 : -2.4); return g
}
const pull = (g, x, y, z, kind) => { const m = kind === 'films' ? brassy() : steel(); put(g, lathe([[0, 2], [3, 1.6], [4, 0]], m, 'z', 28), x, y, z); put(g, tube([[x, y, z + 3], [x + 0.6, y - 10, z + 4.5], [x, y - 18, z + 4]], 0.9, soft({ color: '#d8c49a', surface: 'cloth', rough: 1 }), 10)); put(g, ring(12.4, 2, kind === 'films' ? brassy() : clear(HAND.games, { opacity: 0.95 })), x, y - 31, z + 3.6) }
/** "Give away": the crate with the ring that opens the trapdoor below it. */
export function crate3(kind, items) {
  const g = new Group(); const w = kind === 'films' ? 116 : 126; const x = kind === 'films' ? 977 : 973; const h = 100; const z = 78; const d = 206
  if (kind === 'films') {
    // A transport box of a film exchange: ivory paint, steel edges, and a dark inside.
    const b = new SolidBuilder(); const m = gloss('#eadcb8', { rough: 0.6, coat: 0.15, relief: 1.2 }); for (const [a, c, zz, ww, hh, dd] of [[x, F + 3, z, w, h - 3, 8], [x, F + 3, z - d + 8, w, h - 3, 8], [x, F + 3, z - 8, 8, h - 3, d - 16], [x + w - 8, F + 3, z - 8, 8, h - 3, d - 16]]) put(g, solid(ww, hh, dd, m, 1.6), a, c, zz); void b
    for (const a of [x - 0.8, x + w - 13.2]) for (const c of [F + 2, F + h - 13]) { put(g, slab(14, 14, 2.4, chrome({ rough: 0.34 }), 3), a, c, z + 1.4); put(g, lathe([[0, 1.6], [1.6, 1], [2, 0]], chrome(), 'z', 20), a + 7, c + 7, z + 1.4) }
    put(g, solid(w - 66, 5, 0.6, gloss(HAND.films), 0), x + 15, F + 12, z + 0.4); put(g, solid(w - 66, 2, 0.6, gloss(HAND.films), 0), x + 15, F + 20, z + 0.4)
  } else {
    // The same sheet steel as the cabinet, with a silver edge.
const m = red(); for (const q of [z, z - d + 4]) put(g, slab(w, h, 4, m, 0.6, { bevel: 0.5, seg: 2 }), x, F + 4, q); for (const a of [x, x + w - 4]) put(g, solid(4, h, d - 8, m, 1), a, F + 4, z - 4); for (const [a, b, ww, hh] of [[x - 1.4, F + h - 1, w + 2.8, 6], [x - 1.4, F, w + 2.8, 6]]) put(g, solid(ww, hh, 5, steel(), 1.2), a, b, z + 1.2); louvers(g, x + 12, F + 15, z, 62, 4, 8.6)
  }
  const bottom = put(g, solid(w - 16, 1, d - 16, new MeshBasicMaterial({ color: '#0d0805' }), 0), x + 8, F + 6, z - 8); bottom.castShadow = false
  let a = x + 12; for (const it of items ?? []) { it.position.set(a, F + 8, z - 12); g.add(it); a += it.userData.w + 1.4 }
  // The paper on its pin, and the ring that hangs on a cord.
  if (kind === 'games') put(g, strip3('Give away', 74, 19, 13.6), x + 9, F + 62, z + 1); else put(g, card(78, 27, (k, ww, hh) => { P.paper(k, ww, hh, '#fbf2dc', 3); P.disc(k, ww / 2, 3.4, 1.2, '#8a6a3a'); P.text(k, 'Give away', ww / 2, hh / 2 + 2, 13.6, kind === 'films' ? P.F.type : 'Avenir Next', P.INKS.INK, 'center', 600) }, { t: 0.6, k: 12 }), x + 9, F + 60, z + 2.4, -0.012); pull(g, x + w - 25, F + 62, z + 1, kind); return g
}
/** The rolling shelf for wishes. */
export function trolley3(kind, items = [[], []]) {
  const g = new Group(); const c = bookRoom.cart; const plan = planCart(1, bookRoom, tokens); const film = kind === 'films'; const w = new SolidBuilder(); const { left: L, right: R } = c; const topY = plan.top - 38; const D = 200; const m = film ? brassy() : steel(); const grip = film ? gloss(HAND.films, { rough: 0.25 }) : clear(HAND.games, { opacity: 0.95 })
  const ys = [0, 1].map((r) => plan.top - (r + 1) * bookRoom.row + bookRoom.plank); const mid = (L + R) / 2
  for (const x of [L + 9, R - 9]) for (const z of [-12, -D + 12]) { if (film) w.add(new CylinderGeometry(6, 4.8, topY - F - 30, 36), at(x, (topY + F + 30) / 2, z), 1, 5); else put(g, cyl(6, topY - F - 28, m), x, (topY + F + 28) / 2, z) }
  for (const y of ys) { if (film) { grooved(w, { x: L + 1, top: y, width: R - L - 2, plank: 15, back: -D, front: 0, seed: 6 }); put(g, solid(R - L - 26, 2.4, 2.4, m, 1), L + 13, y + 24, -6) } else { put(g, slab(R - L - 4, 17, D, red(), 1.4, { bevel: 1.2 }), L + 2, y - 15, 0); put(g, solid(R - L - 8, 0.5, D - 8, soft({ color: '#c3cacb', surface: 'paint', rough: 0.7 }), 0), L + 4, y + 1.9, -4);  put(g, cyl(2.6, R - L - 24, m, 'x'), mid, y + 26, -8) } }
  if (film) g.add(mesh(w.build(), walnut()))
  const bow = (z) => tube([[L + 9, topY - 6, z], [L + 9.4, topY + 13, z], [L + 17, topY + 25, z], [L + 34, topY + 30, z], [mid, topY + 30, z], [R - 34, topY + 30, z], [R - 17, topY + 25, z], [R - 9.4, topY + 13, z], [R - 9, topY - 6, z]], film ? 3.6 : 5.6, m, 18); g.add(bow(-12), bow(-D + 12)); put(g, cyl(film ? 6.6 : 8, 84, grip, 'x'), mid, topY + 30, -12); for (const a of [-43, 43]) put(g, cyl(film ? 7.4 : 9, 3, film ? m : gloss('#33393d'), 'x'), mid + a, topY + 30, -12)
  for (const x of [L + 13, R - 13]) for (const z of [4, -D + 10]) { const r = film ? 25 : 17; put(g, ring(r - 4, 4, soft({ color: '#231d1a', rough: 0.8 })), x, F + r, z); put(g, ring(r - 8.6, 1.4, film ? m : gloss('#33393d')), x, F + r, z); if (film) for (let q = 0; q < 10; q++) { const s = cyl(0.8, r - 8, m, 'y', 0.8, 10); s.geometry.translate(0, (r - 8) / 2, 0); put(g, s, x, F + r, z, (q * Math.PI) / 5) } else put(g, lathe([[0, 5], [8, 4.4], [9, 0]], grip, 'z'), x, F + r, z); put(g, lathe([[0, 6], [4, 5.4], [6, 0]], film ? grip : chrome(), 'z'), x, F + r, z) }
  const y = topY + 1; if (film) put(g, card(100, 17, (k, a, b) => { P.rect(k, 0, 0, a, b, '#0b0908'); P.text(k, 'WISHLIST', a / 2, b / 2 + 0.6, 13.6, 'Helvetica Neue', '#c9bfa8', 'center', 700, 1.4) }, { r: 1, t: 0.8, k: 12, rough: 1, relief: 0 }), mid - 50, y - 4, -7); else put(g, card(84, 17, (k, a, b) => { P.rect(k, 0, 0, a, b, '#3f050c'); P.text(k, 'Wishlist', a / 2, b / 2 + 0.4, 13.6, 'Avenir Next', '#c9bfa8', 'center', 700) }, { r: 1, t: 1, k: 12, rough: 1, relief: 0 }), mid - 42, y - 4, -7); put(g, slab(film ? 108 : 94, 23, 2, film ? chrome({ rough: 0.35 }) : gloss('#33393d'), 5), mid - (film ? 54 : 47), y - 7, -8); for (const a of [-1, 1]) put(g, cyl(1.6, 22, m), mid + a * 34, y + 18, -11)
  items.forEach((list, r) => { let x = L + 19; for (const it of list) { if (x + it.userData.w > R - 18) break; it.position.set(x, ys[r] + (film ? -GROOVE.deep : 2), -12); x += it.userData.w + 0.8; g.add(it) } }); return g
}
/** The names and the addresses of friends. Films: a metal list finder of the 1960s. Games: a notebook in a clear stand. */
export function friends3(kind, x, y, z = -70) {
  const g = new Group(); g.position.set(x, y, z)
  if (kind === 'films') {
    // The stand is a wedge, so the lid looks to the reader. The slider at the side selects a letter.
    for (const a of [0, 98]) put(g, slab(6, 62, 44, gloss('#23160f'), 2), a, 0, 0); const lid = new Group(); lid.position.set(-3, 5, 8); lid.rotation.x = -0.24; put(lid, slab(110, 74, 9, gloss(HAND.films, { rough: 0.28 }), 7, { bevel: 2.4 }), 0, 0, 0); put(lid, slab(80, 56, 1, gloss(IVORY), 4), 7, 9, 0.8); put(lid, tape('Friends', { w: 72, h: 16, size: 13.6 }), 11, 40, 1.6); for (let i = 0; i < 3; i++) put(lid, solid(62, 0.6, 0.2, soft({ color: '#8a7350' }), 0), 16, 17 + i * 7, 1.2)
    ;for (let i = 0; i < 7; i++) put(lid, slab(8, 5.4, 1.4, gloss(IVORY), 1.6, { bevel: 0.5 }), 92.4, 59 - i * 8.4, 1.4); put(lid, slab(8, 6, 4, chrome(), 2), 100, 33, 3); g.add(lid)
  } else {
    for (const zz of [0, -26]) { const s = slab(92, zz ? 74 : 30, 3, clear('#bfe6ea', { opacity: 0.3 }), 5); s.rotation.x = -0.14; put(g, s, 0, 0, zz) } put(g, solid(92, 3, 32, clear('#bfe6ea', { opacity: 0.4 }), 1), 0, 0, 2); const b = new Group(); b.position.set(6, 4, -8); b.rotation.x = -0.14; put(b, solid(80, 94, 10, soft({ color: '#f4f1e8' }), 1), 0, 0, -1); put(b, slab(82, 98, 1.6, clear(HAND.games, { opacity: 0.88, rough: 0.3 }), 6), -1, -2, 1.4); put(b, card(54, 20, (k, a, c) => { P.rect(k, 0, 0, a, c, '#f7f9f9'); P.text(k, 'Friends', a / 2, c / 2 + 0.4, 14.4, 'Avenir Next', '#16262a', 'center', 700) }, { r: 3, t: 0.4, k: 12, rough: 0.4 }), 13, 58, 2); for (let i = 0; i < 13; i++) put(b, ring(3.6, 0.7, steel(), 'y'), 3 + i * 0 - 2, 5 + i * 7, -2); g.add(b)
  } return g
}
/** The knob at the end of the lamp's cord. */
export function cordEnd(kind) { const g = new Group(); const wire = soft({ color: '#e8dcc0', surface: 'cloth', rough: 1 }); put(g, cyl(0.9, 40, wire), 0, 20, 0); if (kind === 'films') { put(g, lathe([[0, 0], [5, 1.4], [8, 6], [8, 11], [5, 16], [2, 18], [0, 18]], gloss(HAND.films, { rough: 0.25 })), 0, -14, 0); put(g, cyl(3, 3, chrome()), 0, 4.6, 0) } else { put(g, slab(17, 17, 13, clear(HAND.games, { opacity: 0.95 }), 4, { bevel: 2.4 }), -8.5, -13, 6.5); put(g, cyl(3, 3, chrome()), 0, 5, 0) } return g }
export { can3, birch as wood2, helix, label, turnX, LatheGeometry, SphereGeometry, TorusGeometry, Vector2, DoubleSide, F, S }
