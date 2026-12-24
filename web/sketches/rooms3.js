// Sketch code, not product code. The final round: the film room, the games room, the extensions, and the columns.
import { CylinderGeometry, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, SphereGeometry, SpotLight } from 'three'
import { hash } from '../src/design/noise.ts'
import { WALL_Z } from '../src/world/objects/furniture.ts'
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import * as P from './paint.js'
import { stack3 } from './cans3.js'
import { M, ROOMS, boardY, bookRoom, buildScene } from './rooms.js'
import { birch as woodOfGames, epochLamp, gamepad, wallpaper } from './rooms2.js'
import { Group, at, ball, brassy, chrome, clear, cyl, gloss, lathe, put, range, ring, slab, soft, steel, tape, tube, turnX, turnZ } from './kit3.js'
import { SIDE, TOP, lockers } from './steel3.js'
import { grooved } from './groove3.js'
import { F, HAND, cartLever3, cordEnd, crate3, duster3, friends3, lever3, phone3, spare3, trolley3, walnut } from './objects3.js'
import { race } from './race3.js'
import { measured, mesh, solid, texture } from './things.js'

/** The product's own view: 794 mm high. In a window of 16:9, it is 1,411 mm wide. */
export const VIEW3 = { x: 684.5, y: 397, height: 794 }
export const ROOM_W = 1369
export const EXT = 456
export const COL = 118
/** From the origin of one room to the origin of the next one. */
export const PITCH3 = ROOM_W + 2 * EXT + COL
/** The inside of the film cabinet. The games get the same one. */
export const IN = ROOMS.films.opening
export const BAYS = ROOMS.films.bays
export const boardAt = (r) => boardY('films', r)

const speckle = (x, w, h) => { for (let i = 0; i < 2600; i++) { x.fillStyle = i % 2 ? 'rgba(255,245,220,.035)' : 'rgba(40,20,0,.04)'; x.fillRect(hash(i, 1, 3) * w, hash(i, 2, 3) * h, 1 + 3 * hash(i, 3, 3), 0.6) } }
/** Three papers of about 1970 with large, quiet forms. Each is a tone on its own tone. */
export const PAPERS = {
  arches: { name: 'A  Arches, sand', tile: [360, 360], dado: '#2c4547', rail: '#e6d5ac', paint: (x, w, h) => { P.rect(x, 0, 0, w, h, '#cbb082'); const fan = (a, b) => { for (const [r, c] of [[180, '#c4a779'], [146, '#cdb385'], [112, '#c4a779'], [78, '#cdb385'], [44, '#bfa06f']]) { x.fillStyle = c; x.beginPath(); x.arc(a, b, r, Math.PI, 0); x.fill() } }; for (const [r, off] of [[0, 0], [1, 180], [2, 0]]) for (let i = -1; i < 3; i++) fan(i * 360 + off, h - 360 + r * 180); speckle(x, w, h) } },
  ogee: { name: 'B  Long leaves, petrol', tile: [300, 480], dado: '#1f3336', rail: '#d9c79a', paint: (x, w, h) => { P.rect(x, 0, 0, w, h, '#48686a'); const leaf = (a, b) => { for (const [s, c] of [[1, '#517274'], [0.72, '#48686a'], [0.5, '#567779']]) { const rx = w * 0.24 * s; const ry = h * 0.47 * s; x.fillStyle = c; x.beginPath(); x.moveTo(a, b - ry); x.bezierCurveTo(a + rx * 1.3, b - ry * 0.45, a + rx * 1.3, b + ry * 0.45, a, b + ry); x.bezierCurveTo(a - rx * 1.3, b + ry * 0.45, a - rx * 1.3, b - ry * 0.45, a, b - ry); x.fill() } }; for (const [a, b] of [[0.25, 0.5], [0.75, 0], [0.75, 1]]) leaf(w * a, h * b); speckle(x, w, h) } },
  discs: { name: 'C  Round windows, olive', tile: [380, 380], dado: '#4a2f20', rail: '#e0cda0', paint: (x, w, h) => { P.rect(x, 0, 0, w, h, '#8c8a55'); for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]]) for (const [r, c] of [[0.3, '#96945e'], [0.21, '#85834f'], [0.12, '#a09c66']]) P.disc(x, a * w, b * h, r * w, c); speckle(x, w, h) } },
}
export const CHOSEN = 'arches'
/** The wall of a room: calm paper above, and plain paint below a pale rail. */
export function wall3(kind, from, to, paper = CHOSEN) {
  const g = new Group(); const wood = new SolidBuilder()
  if (kind === 'games') {
    // Warm cream with large soft squares, tone on tone, and a white skirting.
    const soft2000 = (x, w, h) => { P.rect(x, 0, 0, w, h, '#dcc49c'); for (const [a, b] of [[0.25, 0.25], [0.75, 0.75]]) for (const [q, c] of [[0.42, '#e0caa4'], [0.3, '#dac198'], [0.17, '#e2cda9']]) { x.fillStyle = c; x.beginPath(); x.roundRect((a - q / 2) * w, (b - q / 2) * h, q * w, q * h, q * w * 0.34); x.fill() } speckle(x, w, h) }
    g.add(wallpaper(from, to, F, F + 2300, [260, 260], soft2000, 0.92)); const white = soft({ color: '#efe6d4', surface: 'paint', rough: 0.5, relief: 0.4, coat: 0.2 }); put(g, solid(to - from, 74, 14, white, 3), from, F, WALL_Z + 14); put(g, solid(to - from, 8, 9, white, 3), from, F + 74, WALL_Z + 9); return g
  }
  const p = PAPERS[paper]; const dado = soft({ color: p.dado, surface: 'paint', rough: 0.7, relief: 0.7 }); const rail = soft({ color: p.rail, surface: 'paint', rough: 0.6, relief: 0.5 }); const w = to - from
  g.add(wallpaper(from, to, F + 270, F + 2300, p.tile, p.paint)); put(g, solid(w, 280, 6, dado, 0), from, F, WALL_Z + 4); put(g, solid(w, 15, 13, rail, 3), from, F + 276, WALL_Z + 11); put(g, solid(w, 5, 9, rail, 2), from, F + 264, WALL_Z + 8); put(g, solid(w, 48, 13, dado, 3), from, F, WALL_Z + 13); return g
}
/** The wall unit of the films: a closed dark back, pale drawers, and a cornice above a shadow gap. */
export function filmUnit({ door = 1 } = {}) {
  const g = new Group(); const o = IN; const w = new SolidBuilder(); const br = new SolidBuilder(); const D = 200; const low = F + 54; const high = o.bottom; const W = o.right - o.left; const plank = ROOMS.films.plank; const top = o.top
  for (const [x, lean] of [[o.left + 46, -0.13], [o.right - 46, 0.13], [(o.left + o.right) / 2, 0]]) for (const z of [-34, -166]) { w.add(new CylinderGeometry(10, 5.6, 52, 36), at(x + Math.sin(lean) * 26, F + 30, z).multiply(turnZ(lean)), 0.9, 4); br.add(new CylinderGeometry(6.1, 5.3, 13, 36), at(x + Math.sin(lean) * 47, F + 7, z).multiply(turnZ(lean))) }
  // The back and the inside are almost black. The wallpaper never shows behind a can.
  const dark = new MeshStandardMaterial({ color: '#1a100b', roughness: 1 }); put(g, solid(W - 10, top - low, 5, dark, 0), o.left + 5, low, -D + 6)
  const side = (x) => w.block({ x, y: low, z: -D, width: 14, height: top + 18 - low, depth: D - 22, bevel: 3, grain: 'y', seed: 12 + (x > 500 ? 1 : 0) }); side(o.left); side(o.right - 14)
  w.block({ x: o.left - 5, y: low, z: -D, width: W + 10, height: 14, depth: D + 3, bevel: 4, grain: 'x', seed: 11 })
  put(g, solid(door < 1 ? BAYS[0].right - o.left - 4 : W - 24, high - low - 20, D - 40, dark, 0), o.left + 12, low + 12, -22)
  // Eight drawers with the index cards. The orange one is for a new card.
  const x0 = o.left + 18; const cols = 4; const dw = (BAYS[0].right - x0 + 8) / cols; const dh = (high - low - 24 - plank) / 2; const pale = gloss('#eddfbf', { shelf: false, rough: 0.5, coat: 0.3 }); const names = ['A – C', 'D – G', 'H – L', 'M – O', 'P – R', 'S – T', 'U – Z', '+ New film']
  for (let i = 0; i < 8; i++) { const x = x0 + (i % 4) * dw; const y = low + 18 + (1 - Math.floor(i / 4)) * dh; const isNew = i === 7; put(g, slab(dw - 5, dh - 5, 16, isNew ? gloss(HAND.films, { rough: 0.3 }) : pale, 3, { bevel: 1.8 }), x + 2.5, y + 2.5, 1); put(g, tape(names[i], { w: isNew ? 76 : 48, h: 11.4 }), x + dw / 2 - (isNew ? 38 : 24), y + dh * 0.55, 1.8); put(g, lathe([[0, 13], [4.4, 12.6], [6.6, 10.4], [6.6, 8], [3.6, 5], [3, 0]], brassy(), 'z', 40), x + dw / 2, y + dh * 0.29, 1) }
  // The sliding door of thin slats.
  const s0 = x0 + cols * dw + 14; const sn = 44; const sw = (o.right - 20 - s0) / sn; const h = high - plank - low - 20; for (let i = 0; i < sn * door; i++) w.add(new CylinderGeometry(sw * 0.54, sw * 0.54, h, 14), at(s0 + (i + 0.5) * sw, low + 16 + h / 2, -7), 0.94 + 0.2 * hash(i, 4, 4), 30 + i); w.block({ x: s0 - 11, y: low + 14, z: -16, width: 9, height: h + 4, depth: 17, bevel: 2, grain: 'y', seed: 3 }); put(g, slab(9, 54, 5, brassy(), 4.4, { bevel: 1.4 }), s0 + (door < 1 ? sn * door * sw - 12 : 14), low + 40, 2)
  // The boards, their rails, and the round posts.
  for (const r of [0, 1]) { grooved(w, { x: o.left - 5, top: boardAt(r), width: W + 10, plank, back: -D, front: 5, seed: 20 + r }) }
  for (const x of [o.left + 11.5, BAYS[0].right + 11.5, o.right - 11.5]) { w.add(new CylinderGeometry(8, 8, top - high + 6, 40), at(x, (top + high) / 2, -9), 1.05, 71); for (const y of [boardAt(1) + 2, boardAt(0) - plank - 2, boardAt(0) + 2, top - 2]) br.add(new CylinderGeometry(9.6, 9.6, 4, 40), at(x, y, -9)) }
  // The cornice: a board, a dark gap, a line of brass, and a wide upper board.
  w.block({ x: o.left - 5, y: top, z: -D, width: W + 10, height: 12, depth: D + 5, bevel: 3, grain: 'x', seed: 25 }); put(g, solid(W - 8, 8, D - 14, dark, 0), o.left + 4, top + 11, -10); br.block({ x: o.left - 8, y: top + 18, z: -D, width: W + 16, height: 2.4, depth: D + 8, bevel: 0.8, grain: 'x', seed: 2 }); w.block({ x: o.left - 12, y: top + 20, z: -D, width: W + 24, height: 20, depth: D + 13, bevel: 6, grain: 'x', seed: 26, tint: 1.08 })
  g.add(mesh(w.build(), walnut()), mesh(br.build(), M.materials.brass)); return g
}
/** A square cell of the shelf unit of the games: 214 wide and 205 high. */
export const CELL = 214
/** The locker wall of the games. */
export const gameUnit = (doors) => lockers({ top: IN.top, floor: F, bays: BAYS, boards: [boardAt(0), boardAt(1)], cell: CELL, doors })
/** A drum of cream fabric between two silver rings. It gives a soft, warm light. */
function drumShade(l, night) {
  const { body, drop } = l; body.children.slice(-15).forEach((o) => { o.visible = false }); const s = new Group(); s.position.y = -drop - 72; body.add(s); const cloth = soft({ color: '#f3e4c6', surface: 'cloth', rough: 1, relief: 1.2, double: true }); cloth.emissive.set('#ffbe78'); cloth.emissiveIntensity = night ? 0 : 0.5
  const q = put(s, lathe([[62, 0], [60, 56]], cloth, 'y', 96), 0, 0, 0); q.castShadow = false; for (const [r, y] of [[62.2, 0.4], [60.2, 56]]) put(s, ring(r, 1.3, steel(), 'y'), 0, y, 0).castShadow = false
  const glow = new MeshBasicMaterial({ color: night ? '#241812' : '#ffdca8' }); put(s, cyl(59, 1, glow), 0, 3, 0).castShadow = false; for (let i = 0; i < 3; i++) { const w = cyl(0.9, 59, steel(), 'x'); w.geometry.translate(30, 0, 0); w.rotation.y = i * 2.094; w.position.y = 55; w.castShadow = false; s.add(w) } put(s, cyl(4, 20, steel()), 0, 62, 0).castShadow = false
}
export function lamp3(kind, motor, night) { const l = epochLamp(kind, motor, night); const { string } = l; for (const c of string.children) c.visible = false; const e = cordEnd(kind); e.position.y = -36; string.add(e); if (kind === 'games') drumShade(l, night); return l }

const GREEN = '#1f4a3b'
const plate = (w, h, t, dir, size) => slab(w, h, 2.6, soft({ map: texture(P.canvas(w, h, 10, (c) => { P.rect(c, 0, 0, w, h, GREEN); c.strokeStyle = '#f3e9cd'; c.lineWidth = h * 0.026; c.beginPath(); c.roundRect(h * 0.08, h * 0.08, w - h * 0.16, h - h * 0.16, h * 0.1); c.stroke(); const s = h * 0.17; const a = dir < 0 ? h * 0.42 : w - h * 0.42; P.poly(c, [[a - dir * s * 0.8, h / 2 - s], [a + dir * s, h / 2], [a - dir * s * 0.8, h / 2 + s]], '#f3e9cd'); P.text(c, t, w / 2 - dir * h * 0.2, h / 2 + h * 0.03, size, P.F.old, '#f3e9cd', 'center', 600) })), surface: 'paint', rough: 0.34, relief: 0.2, coat: 0.5 }), h * 0.14, { bevel: 0.7 })
/** The small sign in the corner of the wall. The view at rest shows it, and the room doesn't get smaller for it. */
export function corner3(x, t, dir) { const g = new Group(); const w = 96; const h = 27; const y = 731; put(g, slab(w + 5, h + 5, 4, brassy(), 5), x - 2.5, y - 2.5, WALL_Z + 4); put(g, plate(w, h, t, dir, 15), x, y, WALL_Z + 6); for (const a of [4.6, w - 4.6]) for (const b of [4.6, h - 4.6]) put(g, lathe([[0, 1.7], [1.7, 1.2], [2.2, 0]], brassy(), 'z', 20), x + a, y + b, WALL_Z + 6); return g }
/** The oak column at the border of two rooms with one sign for each of them. */
export function column3(x, left, right) {
  const g = new Group(); const b = new SolidBuilder(); const w = COL; const H = 1500; const d = 190
  b.block({ x: x - w / 2, y: F, z: WALL_Z, width: w, height: H, depth: d, bevel: 5, grain: 'y', seed: 301 }); b.block({ x: x - w / 2 + 15, y: F + 108, z: WALL_Z + d - 4, width: w - 30, height: H, depth: 10, bevel: 5, grain: 'y', seed: 302, tint: 1.07 }); b.block({ x: x - w / 2 - 9, y: F, z: WALL_Z, width: w + 18, height: 78, depth: d + 16, bevel: 6, grain: 'x', seed: 303 }); b.block({ x: x - w / 2 - 5, y: F + 76, z: WALL_Z, width: w + 10, height: 11, depth: d + 9, bevel: 5, grain: 'x', seed: 304 })
  g.add(mesh(b.build(), M.materials.wood)); const z = WALL_Z + d + 6; [[left, -1], [right, 1]].forEach(([t, dir], i) => { const W = 128; const h = 37; const y = 497 - i * 50; put(g, slab(W + 5, h + 5, 3, brassy(), 7), x - W / 2 - 2.5, y - 2.5, z); put(g, plate(W, h, t, dir, 20), x - W / 2, y, z + 2.6); for (const a of [-1, 1]) put(g, lathe([[0, 1.8], [2, 1.2], [2.6, 0]], brassy(), 'z', 24), x + a * (W / 2 - 5.5), y + h - 5.6, z + 2.8) }); return g
}

/** One seat of an old cinema: red velvet, walnut arms, and an iron foot. The seat is up. */
export function seat3(x) {
  const g = new Group(); const red = soft({ color: '#8a1f22', surface: 'cloth', rough: 0.95, relief: 1.6, sheen: 1 }); const iron = gloss('#23282a', { rough: 0.45 }); const w = 222; const a = x - w / 2; const wood = soft({ color: '#7a3f1e', surface: 'leather', rough: 0.35, relief: 0.4, coat: 0.7 })
  const back = put(g, slab(w, 250, 40, red, [58, 58, 14, 14], { bevel: 14, seg: 8 }), a, F + 178, -120); back.rotation.x = -0.1; for (const e of [0.25, 0.5, 0.75]) { const q = put(g, slab(3, 178, 3, soft({ color: '#5a1014', surface: 'cloth', rough: 1 }), 1.4), a + w * e - 1.5, F + 212, -119.4); q.rotation.x = -0.1 } const s = put(g, slab(w - 34, 176, 44, red, [22, 22, 40, 40], { bevel: 16, seg: 8 }), a + 17, F + 98, -62); s.rotation.x = 0.12
  for (const e of [a - 16, a + w - 2]) { put(g, slab(18, 208, 118, iron, 4, { bevel: 3 }), e, F + 6, -64); put(g, slab(26, 15, 146, wood, 6, { bevel: 5 }), e - 4, F + 212, -46); put(g, slab(34, 9, 150, iron, 3, { bevel: 2 }), e - 8, F, -44); put(g, lathe([[0, 3], [11, 2.4], [13, 0]], brassy(), 'z', 48), e + 9, F + 166, -63.6) } return g
}
/** A reel of 16 mm film: two flanges with windows, the film between them, and the hub. */
function reel3(R, full, m) {
  const g = new Group(); const holes = range(5, 0, (i) => { const a = (i / 5) * 6.283 + 0.31; return [R + Math.cos(a) * R * 0.6, R + Math.sin(a) * R * 0.6, R * 0.255] }); for (const z of [0, -17]) put(g, slab(2 * R, 2 * R, 1.6, m, R - 0.01, { bevel: 0.6, holes }), -R, -R, z); put(g, ring(R - 0.8, 1.5, m), 0, 0, -0.8); put(g, ring(R - 0.8, 1.5, m), 0, 0, -17.8)
  const film = soft({ color: '#3a211a', surface: 'brass', rough: 0.32, relief: 3, coat: 0.4 }); put(g, cyl(R * full, 14, film, 'z', R * full, 128), 0, 0, -9.4); put(g, cyl(R * 0.27, 20, m, 'z'), 0, 0, -9); put(g, lathe([[0, 9], [3.4, 8.6], [4.4, 5], [8, 3.4], [9, 0]], chrome(), 'z', 40), 0, 0, 1); put(g, solid(3, 17, 2.4, chrome(), 0.8), -1.5, -8.5, 7); return g
}
/** The projector for 16 mm film. It looks to the left, and its film side looks to the reader. `x` is its middle. */
export function projector3(x, night = false) {
  const g = new Group(); const wood = new SolidBuilder(); const br = new SolidBuilder(); const top = F + 262; const Z = -66
  // The stand: a walnut table with a raised edge, thin legs with brass ends, and a lower board.
  wood.block({ x: x - 165, y: top - 17, z: -236, width: 330, height: 17, depth: 200, bevel: 6, grain: 'x', seed: 5, tint: 1.05 }); wood.block({ x: x - 145, y: F + 74, z: -216, width: 290, height: 11, depth: 160, bevel: 4, grain: 'x', seed: 15 })
  for (const [a, z] of [[-138, -56], [138, -56], [-138, -214], [138, -214]]) { const l = a * 0.00062; wood.add(new CylinderGeometry(9.5, 6, 220, 36), at(x + a + l * 110, F + 134, z).multiply(turnZ(l)), 1, 6 + a); br.add(new CylinderGeometry(6.2, 5.2, 24, 36), at(x + a + l * 225, F + 13, z).multiply(turnZ(l))); br.add(new CylinderGeometry(10.4, 10.4, 5, 36), at(x + a, top - 20, z)) }
  g.add(mesh(wood.build(), walnut()), mesh(br.build(), M.materials.brass)); const lying = stack3([4, 11, 9], {}); put(g, lying, x - 100, F + 85, -46)
  const p = new Group(); p.position.set(x, top, 0); g.add(p); const sage = soft({ color: '#8d9a84', surface: 'leather', rough: 0.45, relief: 0.35, coat: 0.35 }); const ivory = gloss('#eadfc2', { rough: 0.42 }); const dark = gloss('#26221f', { rough: 0.4 }); const m = chrome(); const s = steel(); const orange = gloss(HAND.films, { rough: 0.25 })
  for (const a of [-98, 88]) for (const z of [Z - 12, Z - 106]) put(p, lathe([[0, 0], [9, 0], [10, 3], [8, 8], [0, 8]], dark), a, 0, z)
  put(p, slab(226, 20, 134, dark, 6, { bevel: 3 }), -118, 7, Z + 8); put(p, solid(222, 1.6, 0.6, m, 0), -116, 22, Z + 8.6)
  // The body, the film side with its pale plate, and the lamp house with its slots.
  put(p, slab(126, 206, 112, sage, [30, 12, 6, 6], { bevel: 6 }), -66, 26, Z); put(p, slab(104, 178, 4, ivory, [20, 6, 4, 4], { bevel: 1.2 }), -57, 38, Z + 3); put(p, slab(54, 152, 118, sage, [6, 24, 6, 6], { bevel: 5 }), 56, 26, Z + 3)
  const glow = new MeshBasicMaterial({ color: night ? '#d06a18' : '#8a4a18' }); put(p, solid(36, 86, 0.4, glow, 0), 65, 78, Z + 3.2).castShadow = false; for (let i = 0; i < 10; i++) { const f = slab(40, 6.4, 3.4, sage, 2, { bevel: 0.8 }); f.rotation.x = -0.42; put(p, f, 63, 76 + i * 8.8, Z + 5.4) } put(p, slab(42, 9, 70, dark, 3), 62, 177, Z - 18)
  put(p, tape('16 mm', { w: 38, h: 10.5 }), -32, 122, Z + 4)
  // The lens with its rings.
  put(p, lathe([[0, 0], [27, 0], [27, 12], [21, 15], [21, 34], [24, 36], [24, 52], [21.4, 54], [21.4, 62], [25, 65], [26, 82], [24, 85], [22, 85], [21, 80], [0, 78]], dark, '-x', 96), -66, 116, Z - 42); for (const [a, r] of [[13, 27.4], [35, 24.4], [53, 24.4], [64, 25.4], [84, 26]]) put(p, ring(r - 0.7, 0.9, m, 'x'), -66 - a, 116, Z - 42); for (let i = 0; i < 44; i++) { const a = (i / 44) * 6.283; put(p, solid(14, 1.2, 1.2, dark, 0.3, 1), -66 - 51, 116 + Math.sin(a) * 24.3 - 0.6, Z - 41.4 + Math.cos(a) * 24.3) }
  // The gate, the sprockets, the rollers, and the film that goes through them.
  put(p, slab(15, 72, 8, s, 3), -52, 80, Z + 9); put(p, slab(11, 30, 4, m, 2), -50, 101, Z + 12); put(p, lathe([[0, 9], [5, 8.6], [6, 5], [4, 0]], orange, 'z', 40), -44.6, 90, Z + 11)
  const wheel = (a, b, r) => { put(p, cyl(r, 14, s, 'z'), a, b, Z + 10); put(p, lathe([[0, 4], [3, 3.4], [r + 2, 1.4], [r + 2.4, 0]], m, 'z', 56), a, b, Z + 17); for (let i = 0; i < 14; i++) { const t = (i / 14) * 6.283; put(p, solid(1.6, 1.6, 2, m, 0.3, 1), a + Math.cos(t) * (r + 0.6) - 0.8, b + Math.sin(t) * (r + 0.6) - 0.8, Z + 5) } }; const roller = (a, b, r = 6) => { put(p, cyl(r, 15, dark, 'z'), a, b, Z + 11); put(p, lathe([[0, 3], [2.4, 2.4], [r + 1, 0.8], [r + 1.2, 0]], m, 'z', 40), a, b, Z + 18) }
  wheel(-8, 182, 13); wheel(-8, 74, 13); roller(-34, 196); roller(14, 198); roller(16, 60); roller(-30, 56); roller(26, 88)
  const A = [-78, 322]; const B = [92, 316]; const R = 78; const web = (pts) => { const N = pts.length; void N; const t = tube(pts.map(([a, b]) => [a, b, 0]), 1.1, soft({ color: '#3a211a', rough: 0.3, coat: 0.5 }), 18); t.scale.z = 6.4; t.position.z = Z + 10; p.add(t) }
  web([[A[0] - R * 0.62, A[1] - 8], [A[0] - R * 0.5, A[1] - 34], [-54, 240], [-41, 204], [-30, 189.6], [-18, 192], [-7, 196], [5, 189], [6, 176], [-4, 168], [-22, 172], [-40, 168], [-45, 152], [-45, 122], [-45, 88], [-42, 72], [-34, 62], [-26, 62], [-16, 63], [-7, 60], [4, 66], [10, 55], [18, 53], [23, 62], [32, 84], [54, 170], [80, 262], [B[0] - 14, B[1] - R * 0.5]])
  // The arms and the reels.
  for (const [[a, b], q, l, from] of [[A, 0.0, 0, [-46, 218]], [B, 0, 0, [40, 218]]]) { void q; void l; const dx = a - from[0]; const dy = b - from[1]; const len = Math.hypot(dx, dy); const arm = slab(22, len + 22, 9, sage, 11, { bevel: 2.6 }); arm.geometry.translate(-11, -11, 0); put(p, arm, ...from, Z - 12, -Math.atan2(dx, dy)); put(p, lathe([[0, 5], [6, 4.6], [9, 2], [9.6, 0]], m, 'z', 40), ...from, Z - 12); put(p, cyl(5, 44, m, 'z'), a, b, Z) }
  const one = reel3(R, 0.74, s); put(p, one, ...A, Z + 23, 0.2); const two = reel3(R, 0.5, s); put(p, two, ...B, Z + 23, -0.5)
  // The controls: one knob with a pointer, two switches, and a small lamp.
  put(p, lathe([[0, 12], [9, 11.4], [11, 9], [11.6, 2], [14, 0]], orange, 'z', 56), 84, 50, Z + 4); put(p, solid(2, 9, 1.4, ivory, 0.4), 83, 51, Z + 17); for (const a of [66, 100]) { put(p, lathe([[0, 2], [4, 1.6], [4.6, 0]], m, 'z', 28), a, 68, Z + 4); const k = lathe([[0, 0], [1.6, 0], [2.6, 11], [0, 12.4]], m, 'z', 24); k.rotation.x = -0.5; put(p, k, a, 68, Z + 5) }
  // The cable goes over the edge of the table to the floor.
  g.add(tube([[x + 106, top + 30, Z - 80], [x + 134, top + 22, Z - 90], [x + 156, top + 6, Z - 96], [x + 171, top - 14, Z - 100], [x + 172, F + 120, Z - 110], [x + 176, F + 20, Z - 116], [x + 190, F + 4, Z - 122], [x + 215, F + 4, Z - 150], [x + 222, F + 6, WALL_Z + 10]], 2.7, dark, 14)); if (night) { const l = new PointLight('#ff9a40', 2600, 260, 2); l.position.set(x + 84, top + 120, Z + 40); g.add(l) } return g
}
/** The television of about 2003 with a flat tube, on a stand of steel and glass, with one console and one controller. */
export function tele3(x, night, moment = 0) {
  const g = new Group(); const top = F + 236; const silver = gloss('#c9ced1', { rough: 0.4 }); const dark = gloss('#1d2225', { rough: 0.35 }); const m = steel(); const glass = clear('#9fc4c8', { opacity: 0.42 })
  for (const a of [-168, 168]) { put(g, cyl(9, 236, m), x + a, F + 118, -70); put(g, cyl(9, 236, m), x + a, F + 118, -216); for (const z of [-70, -216]) put(g, lathe([[0, 0], [15, 0], [15, 4], [9, 7], [0, 7]], dark), x + a, F, z) } for (const y of [top, F + 104]) { put(g, slab(364, 9, 186, glass, 3), x - 182, y - 9, -48); for (const a of [-168, 168]) for (const z of [-70, -216]) put(g, cyl(11, 13, m), x + a, y - 4.5, z) }
  put(g, slab(318, 252, 26, silver, [26, 26, 20, 20], { bevel: 8, seg: 8 }), x - 159, top + 10, -52); put(g, slab(286, 226, 90, gloss('#aeb5b9', { rough: 0.5 }), 26, { bevel: 14, seg: 8 }), x - 143, top + 20, -78); put(g, slab(200, 12, 90, dark, 5), x - 100, top, -70)
  put(g, slab(256, 192, 5, dark, 13, { bevel: 1.6 }), x - 128, top + 56, -47.5); const pic = P.canvas(232, 168, 6, (c) => race(c, 232, 168, moment))
  const tex = texture(pic); const tubeM = new MeshPhysicalMaterial({ color: '#0a0c0e', roughness: 0.18, clearcoat: 1, emissive: '#fff', emissiveMap: tex, emissiveIntensity: night ? 0.7 : 1 }); tubeM.name = 'screen'; put(g, slab(232, 168, 2, tubeM, 9, { bevel: 0.6 }), x - 116, top + 68, -46.4).castShadow = false
  for (const e of [-1, 1]) for (let i = 0; i < 26; i++) for (let r = 0; r < 2; r++) put(g, cyl(1.25, 1, dark, 'z', 1.25, 12), x + e * (46 + i * 3.6), top + 30 + r * 4.4, -51.6); put(g, lathe([[0, 3], [7, 2.6], [8.6, 0]], clear(HAND.games), 'z', 48), x, top + 32, -52); const led = new MeshBasicMaterial({ color: '#7dffa0' }); put(g, cyl(1.4, 1, led, 'z', 1.4, 20), x + 17, top + 32, -51.6)
  // The console: a dark box with a clear door, and the controller in front of it.
  const y = F + 104; put(g, slab(208, 42, 140, dark, 7, { bevel: 3 }), x - 138, y + 3, -66); put(g, slab(118, 14, 3, clear(HAND.games, { opacity: 0.85 }), 4), x - 126, y + 21, -64); put(g, lathe([[0, 3], [5, 2.6], [6, 0]], silver, 'z', 40), x + 48, y + 28, -66); put(g, solid(196, 1, 0.5, silver, 0), x - 132, y + 13, -65.8); const pad = pad3(x + 92, y + 2, -62); g.add(pad)
  g.add(tube([[x + 120, y + 22, -66], [x + 118, y + 34, -80], [x + 100, y + 38, -100], [x + 84, y + 30, -110], [x + 70, y + 22, -100]], 1.8, dark, 16)); for (const [a, y0, z, p] of [[0, top + 130, 90, 1], [-120, F + 60, 150, 0.5]]) { const l = new PointLight('#ff9a6a', (night ? 30000 : 15000) * p, 1100, 2); l.position.set(x + a, y0, z); g.add(l) } return g
}
/** A controller in a form of our own, smooth and with real buttons. */
export function pad3(x, y, z) { const g = new Group(); const m = gloss('#d8dcde', { rough: 0.36 }); const d = gloss('#26292c'); put(g, slab(66, 30, 20, m, 14, { bevel: 7, seg: 8 }), x, y + 10, z); for (const e of [-1, 1]) { const h = mesh(measured(new SphereGeometry(13.6, 48, 36)), m); h.scale.set(0.95, 1.6, 0.8); put(g, h, x + 33 + e * 24, y + 16, z - 9, e * 0.32) } for (const [a, b, r, c] of [[17, 28, 6.4, d], [49, 28, 7.6, d]]) put(g, lathe([[0, 5], [r - 2, 5.4], [r, 3.6], [r - 2.4, 0]], c, 'z', 48), x + a, y + b, z); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; put(g, lathe([[0, 1.6], [1.8, 1.2], [2, 0]], clear([HAND.games, '#e8762a', '#c6de3a', '#f0f0f0'][i], { opacity: 0.95 }), 'z', 24), x + 49 + Math.cos(a) * 4.4, y + 28 + Math.sin(a) * 4.4, z + 5) } return g }

/**
 * One complete room. `fill` puts the items into its cabinet.
 * `ext`: the extensions at the left and at the right that are drawn.
 */
export function room3(kind, { motor, night = false, x = 0, wishes = [[], []], gone = [], paper, ext = [false, false], signs = [null, null], lampOn = true, fill, wide = 0, top = true, door = 1 } = {}) {
  if (kind === 'books') { const g = buildScene('books', { motor, night, x, from: ext[0] ? -EXT : -140 - wide, to: ext[1] ? ROOM_W + EXT : ROOM_W + 140 + wide, cartItems: wishes, withLamp: lampOn }); fill?.(g); if (signs[0]) g.add(corner3(-50, signs[0], -1)); if (signs[1]) g.add(corner3(1348, signs[1], 1)); return g }
  const g = new Group(); g.position.x = x; const from = ext[0] ? -EXT : -140 - wide; const to = ext[1] ? ROOM_W + EXT : ROOM_W + 140 + wide
  g.add(wall3(kind, from, to, paper), kind === 'films' ? filmUnit({ door }) : gameUnit(door === 0))
  const side = kind === 'films' ? IN.right : BAYS[1].right + SIDE; const press = { lever: lever3(kind, side), cartLever: cartLever3(kind, 1316), duster: duster3(kind, motor, kind === 'games' ? 1097 : 1094, 700), phone: phone3(kind, kind === 'films' ? 1048 : 1056, kind === 'films' ? 290 : 272), spare: spare3(kind, 1048, 232), crate: crate3(kind, gone), trolley: trolley3(kind, wishes) }; g.add(...Object.values(press)); g.userData.press = press
  const t = kind === 'films' ? IN.top + 40 : IN.top + TOP; if (top) { press.friends = friends3(kind, 512, t, -60); g.add(press.friends); if (kind === 'films') g.add(vase3(150, t)) }
  if (kind === 'games') g.add(rug3(130, 860)); if (signs[0]) { press.signLeft = corner3(-50, signs[0], -1); g.add(press.signLeft) } if (signs[1]) { press.signRight = corner3(1348, signs[1], 1); g.add(press.signRight) } if (lampOn) { const l = lamp3(kind, motor, night); g.add(l.group); g.userData.lamp = l; press.cord = l.string } fill?.(g); return g
}
/** A rug of soft wool in front of the cabinet: quiet stripes and a short fringe. */
function rug3(from, to) { const g = new Group(); const w = to - from; const d = 480; const m = soft({ map: texture(P.canvas(w, d, 2.4, (x) => { P.rect(x, 0, 0, w, d, '#cdb892'); for (const [a, b, c] of [[20, 16, '#8f2a26'], [44, 5, '#efe3c8'], [60, 26, '#5f8488'], [98, 5, '#efe3c8'], [116, 9, '#b88a3c'], [220, 60, '#b9a27a']]) P.rect(x, 0, a, w, b, c); for (let i = 0; i < 5000; i++) { x.fillStyle = i % 2 ? 'rgba(255,245,220,.10)' : 'rgba(60,30,10,.10)'; x.fillRect(hash(i, 1, 6) * w, hash(i, 2, 6) * d, 5, 0.8) } })), surface: 'cloth', rough: 1, relief: 2.4 }); const p = new PlaneGeometry(w, d); p.rotateX(-Math.PI / 2); p.rotateY(Math.PI); put(g, mesh(measured(p), m), (from + to) / 2, F + 5, 34 + d / 2); put(g, solid(w, 5, d, soft({ color: '#b9a27a', surface: 'cloth', rough: 1 }), 2), from, F, 34 + d); return g }
function vase3(x, top) { const g = new Group(); put(g, lathe([[0, 0], [22, 0], [31, 9], [34, 24], [28, 40], [14, 52], [9.6, 60], [10, 66], [14, 70], [12.6, 70.6], [8, 64], [0, 40]], gloss('#c98a2a', { rough: 0.24 }), 'y', 96), x, top, -100); return g }
/** The soft light over an extension. It has no lamp in the picture: it is the light that a baked wall would have. */
export function wash(x, { night = false, power = 1 } = {}) { const l = new SpotLight(night ? '#9ab4e8' : '#ffd6a0', (night ? 0.5 : 3.6) * 1e6 * power, 0, 0.62, 0.9, 2); l.position.set(x + 160, 1080, 760); l.target.position.set(x, 330, -160); l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.radius = 7; l.shadow.bias = -0.0008; l.shadow.normalBias = 1; l.shadow.camera.near = 200; l.shadow.camera.far = 2400; const g = new Group(); g.add(l, l.target); return g }
export { walnut as walnutWood } from './objects3.js'
export { PlaneGeometry, bookRoom, gamepad, turnX, woodOfGames }
