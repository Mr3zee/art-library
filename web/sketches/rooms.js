// Sketch code, not product code. The furniture and the three rooms.
import { Color, CylinderGeometry, Group, Matrix4, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, SphereGeometry, TorusGeometry } from 'three'
import { tokens } from '../src/design/design.ts'
import { createSolidMaterial, createShelfShadow } from '../src/world/materials/solidMaterial.ts'
import * as furniture from '../src/world/objects/furniture.ts'
import { addFrame, addKnob, WALL_Z } from '../src/world/objects/parts.ts'
import { planCart } from '../src/world/objects/plans.ts'
import { createBodies, createLamp } from './bookRoom.js'
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import { createRoom } from '../src/world/room.ts'
import { Travel } from '../src/world/Travel.ts'
import * as P from './paint.js'
import { S, matter, measured, mesh, solid, texture } from './things.js'

/** The reading wheel took the place of the cart, so the product doesn't have the last two functions any more. A sketch with a cart needs a commit from before b41a5e07. */
const { buildBoards, buildCase, buildRoom, buildCart, buildCartBoards } = furniture

export const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, cartBoardMm: 186 }
export const PITCH = 1369 + 560
export const M = {}
export const bookRoom = createRoom(SHAPE, tokens)

const wood = (color, extra = {}) => createSolidMaterial({ map: S.surfaces.oak.color, color, normalMap: S.surfaces.oak.normal, roughness: tokens['material.wood.roughness'], ...extra }, { hasRoots: true, wear: 0.5 })
const flat = (color, surface, rough) => createSolidMaterial({ color, roughness: rough, normalMap: surface.normal }, { detail: surface.detail, tile: surface.tile })

export function prepareRooms(materials, baker) {
  const deco = baker.draw({ width: 1024, height: 1024, source: DECO, relief: { widthMm: 130, heightMm: 130, strength: 0.8 } })
  const arcs = baker.draw({ width: 1024, height: 1024, source: ARCS, relief: { widthMm: 190, heightMm: 190, strength: 0.7 } })
  const papers = { deco: { detail: deco.look, normal: deco.normal, tile: { width: 130, height: 130 } }, arcs: { detail: arcs.look, normal: arcs.normal, tile: { width: 190, height: 190 } } }
  Object.assign(M, {
    materials,
    styles: {
      books: { wall: materials.wall, wainscot: materials.wainscot, rail: materials.wood, wood: materials.wood, tint: null },
      films: { wall: flat('#6b3230', papers.deco, 0.9), wainscot: wood('#7a4a34', { roughness: 0.42 }), rail: wood('#7a4a34'), wood: wood('#8a5a42', { roughness: 0.42 }), tint: '#8a5a42', enamel: '#4a1518' },
      games: { wall: flat('#a08045', papers.arcs, 0.95), wainscot: flat('#24474c', S.surfaces.paint, 0.8), rail: flat('#24474c', S.surfaces.paint, 0.8), wood: wood('#e0a070', { roughness: 0.55 }), tint: '#e0a070', enamel: '#b8622a', drawer: flat('#2c565b', S.surfaces.paint, 0.62) },
    },
  })
}
const DECO = `float fan(vec2 p) { float r = length(p); float a = atan(p.x, p.y); float ring = smoothstep(0.012, 0.0, abs(fract(r * 6.0) - 0.5) / 6.0 - 0.012); float ray = smoothstep(0.02, 0.0, abs(fract(a * 4.45 + 0.5) - 0.5) * r - 0.006); return max(ring, ray * step(0.17, r)); }
  vec4 surface(vec2 uv) { vec2 q = uv * vec2(2.0, 4.0); float best = 0.0; for (int j = 0; j < 4; j++) { float rowAt = floor(q.y) - float(j); float shift = mod(rowAt, 2.0) * 0.5; float col = floor(q.x - shift + 0.5); vec2 d = vec2(q.x - shift - col, (q.y - rowAt) * 0.5); if (length(d) < 0.5 && d.y >= 0.0) best = fan(d * 1.0) + 0.0001; else if (best == 0.0) continue; } float pulp = layers(uv, ivec2(30), 3, 53); float age = layers(uv, ivec2(3), 4, 57);
  float print = clamp(best, 0.0, 1.0); return vec4(0.46 + print * 0.3 + (age - 0.5) * 0.16 + (pulp - 0.5) * 0.08, 1.0 - 0.4 * print, print, print * 0.4 + pulp * 0.12); }`
const ARCS = `vec4 surface(vec2 uv) { vec2 q = uv * 2.0; ivec2 c = ivec2(floor(q)); vec2 f = fract(q); if (c.x % 2 == 0) f.x = 1.0 - f.x; if (c.y % 2 == 0) f.y = 1.0 - f.y; float r = length(f); float band = 0.0; for (int i = 1; i <= 4; i++) band += smoothstep(0.012, 0.0, abs(r - float(i) * 0.235) - 0.07) * (i % 2 == 0 ? 0.55 : 1.0);
  float pulp = layers(uv, ivec2(30), 3, 53); float age = layers(uv, ivec2(3), 4, 57); band = clamp(band, 0.0, 1.0); return vec4(0.4 + band * 0.24 + (age - 0.5) * 0.14 + (pulp - 0.5) * 0.08, 1.0 - 0.2 * band, band, band * 0.3 + pulp * 0.12); }`

/** A part of the wall with the look of its room. */
function wallPart(style, from, to, room) {
  const g = new Group(); const [wall, low, rail] = [new SolidBuilder(), new SolidBuilder(), new SolidBuilder()]; const ground = room.floor; const H = 300; const width = to - from
  wall.block({ x: from, y: ground + H - 20, z: WALL_Z - 10, width, height: 2400, depth: 10, bevel: 0.1, grain: 'x', seed: 3 })
  low.block({ x: from, y: ground, z: WALL_Z - 6, width, height: H, depth: 6, bevel: 0.1, grain: 'x', seed: 5, tint: 0.86 })
  const n = Math.max(1, Math.round(width / 210)); const field = width / n
  for (let i = 0; i < n; i++) low.block({ x: from + i * field + 26, y: ground + 100, z: WALL_Z, width: field - 52, height: H - 150, depth: 5, bevel: 3.4, grain: 'y', seed: 9 + i, tint: 1.04 })
  low.molding([[17, 0], [17, 44], [16, 47], [11.4, 49.6], [8, 56], [5, 63.4], [0, 64.4]].map(([z, y]) => [WALL_Z + z, ground + y]), from, to, 5)
  low.molding([[0, -16], [5, -15], [6.6, -8], [15, -3], [17.4, 4], [12, 8.4], [8, 12], [0, 14.6]].map(([z, y]) => [WALL_Z + z, ground + H + y]), from, to, 6)
  rail.molding([[0, -9], [4, -8], [9, -2.4], [11, 3], [7, 8], [0, 9]].map(([z, y]) => [WALL_Z + z, room.height - 18 + y]), from, to, 17)
  for (const [b, m] of [[wall, style.wall], [low, style.wainscot], [rail, style.rail]]) g.add(mesh(b.build(), m))
  return g
}

/** The case, its boards, and its drawers. `kind` is the style of the medium. */
function cabinet(kind, room, tok) {
  const g = new Group(); const st = M.styles[kind]; const { opening, bookcase, bays, floor } = room; const w = new SolidBuilder(); const brass = new SolidBuilder(); const dark = new SolidBuilder(); const stile = tokens['size.stile']; const depth = tokens['size.board-depth']
  const { left, right, top } = bookcase; const width = right - left
  if (kind === 'books') g.add(mesh(buildCase(room, tokens).wood, st.wood))
  else {
    for (const [i, x] of [opening.left, ...bays.map((b) => b.right)].entries()) {
      w.block({ x, y: opening.bottom - 8, z: -depth - 8, width: stile, height: opening.top - opening.bottom + 20, depth: depth + 8, bevel: kind === 'games' ? 6 : 2, grain: 'y', seed: 101 + i })
      if (kind === 'films') for (const s of [0.24, 0.5, 0.76]) w.block({ x: x + stile * s - 1.8, y: opening.bottom + 18, z: -1, width: 3.6, height: opening.top - opening.bottom - 36, depth: 3, bevel: 1.4, grain: 'y', seed: 121 + i, tint: 1.1 })
    }
    const base = opening.bottom - floor
    if (kind === 'films') {
      // A chest with flat drawers for posters.
      w.block({ x: left - 5, y: floor, z: -depth, width: width + 10, height: 14, depth: depth + 8, bevel: 2, grain: 'x', seed: 12 })
      w.block({ x: left, y: floor + 10, z: -depth, width, height: base - 16, depth: depth - 8, bevel: 1, grain: 'x', seed: 11, tint: 0.35 })
      w.block({ x: left - 6, y: opening.bottom - 9, z: -depth, width: width + 12, height: 9, depth: depth + 9, bevel: 3, grain: 'x', seed: 14 })
      const tiers = 3; const dh = (base - 14 - 9 - 6) / tiers
      for (let t = 0; t < tiers; t++) for (const [b, bay] of bays.entries()) { const y = floor + 16 + t * dh; const x = bay.left - 6; const dw = room.bayWidth + 12
        w.block({ x, y, z: -14, width: dw, height: dh - 3, depth: 12, bevel: 2, grain: 'x', seed: 41 + t * 3 + b })
        addFrame(brass, x + dw / 2 - 31, y + dh / 2 - 9, -2, 62, 15, 1.4); g.add(label(x + dw / 2 - 30, y + dh / 2 - 8, -1.2, 60, 13, [['A – F', 'G – M'], ['N – S', 'T – Z'], ['Posters', 'Programs']][2 - t][b]))
        for (const s of [0.14, 0.86]) cup(brass, x + dw * s, y + dh / 2, -2) }
      for (const [i, [o, h]] of [[4, 12], [11, 9], [18, 8]].entries()) w.block({ x: left - o, y: opening.top + [0, 12, 21][i], z: -depth, width: width + 2 * o, height: h + 0.5, depth: depth + o, bevel: 2, grain: 'x', seed: 20 + i })
      brass.block({ x: left - 5, y: opening.top + 5, z: 4, width: width + 10, height: 2, depth: 1.2, bevel: 0.5, grain: 'x', seed: 2 })
    } else {
      // Drawers with painted fronts over round legs.
      for (const x of [left + 26, left + width / 2, right - 26]) for (const z of [-22, -depth + 22]) { const c = new CylinderGeometry(9, 6, 30, 28); w.add(c, new Matrix4().makeTranslation(x, floor + 15, z), 0.9, 7) }
      w.block({ x: left, y: floor + 28, z: -depth, width, height: base - 28, depth: depth - 4, bevel: 5, grain: 'x', seed: 11, tint: 0.8 })
      const fronts = new SolidBuilder(); const n = 6; const dw = (width - 12) / n; const dh = base - 28 - 12
      for (let i = 0; i < n; i++) { const x = left + 6 + i * dw; fronts.block({ x: x + 1.5, y: floor + 34, z: -5, width: dw - 3, height: dh, depth: 8, bevel: 2.5, grain: 'x', seed: 41 + i }); const hole = new CylinderGeometry(8, 8, 1, 32); hole.rotateX(Math.PI / 2); dark.add(hole, new Matrix4().makeTranslation(x + dw / 2, floor + 34 + dh * 0.72, 3)); const ring = new TorusGeometry(8.4, 1.1, 10, 40); brass.add(ring, new Matrix4().makeTranslation(x + dw / 2, floor + 34 + dh * 0.72, 3.2)); g.add(label(x + dw / 2 - 24, floor + 37, 3.2, 48, 11, ['A – D', 'E – H', 'I – M', 'N – R', 'S – T', 'U – Z'][i])) }
      g.add(mesh(fronts.build(), st.drawer), mesh(dark.build(), new MeshStandardMaterial({ color: '#0d0806', roughness: 1 })))
      w.block({ x: left - 9, y: opening.top + 0, z: -depth, width: width + 18, height: top - opening.top, depth: depth + 9, bevel: 9, grain: 'x', seed: 20 })
    }
    if (kind === 'films') void dark
    g.add(mesh(w.build(), st.wood))
  }
  if (kind !== 'books') g.add(mesh(brass.build(), M.materials.brass))
  // The boards.
  const shelfU = { uRange: { value: [opening.bottom, opening.top] }, uRow: { value: [room.row, room.plank] } }
  const m = createSolidMaterial({ map: S.surfaces.oak.color, ...(st.tint ? { color: st.tint } : {}), normalMap: S.surfaces.oak.normal, roughness: 0.5 }, { hasRoots: true, wear: 0.5, shelf: shelfU })
  const boards = mesh(buildBoards(room, room.visibleRows, tok).wood, m, [0, opening.top, 0]); boards.customDepthMaterial = createShelfShadow(shelfU); g.add(boards)
  return g
}
function cup(brass, x, y, z) { const s = new SphereGeometry(11, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2); brass.add(s, new Matrix4().makeTranslation(x, y - 3, z).multiply(new Matrix4().makeScale(1.25, 0.72, 0.8))) }
/** A paper with printed words. */
export function label(x, y, z, w, h, t, { font = P.F.type, size = h * 0.62, color = tokens['color.paper.base'], seed = 1 } = {}) {
  const s = solid(w, h, 0.5, matter({ map: texture(P.canvas(w, h, 9, (c) => { P.paper(c, w, h, color, seed); const f = P.words(c, t, w - 5, size, font, { upper: false, max: 1, weight: 500, spacing: 0 }); P.text(c, t, w / 2, h / 2 + 0.3, f.size, font, P.INKS.INK, 'center') })), rough: 0.95, shelf: false }), 0)
  s.position.set(x, y, z); return s
}
/** The brass holder with the name of a shelf. */
export function shelfLabel(x, y, t) {
  const g = new Group(); const b = new SolidBuilder(); const w = 104
  for (const s of [0, w - 9]) { b.plate({ x: x + s, y, z: 4.4, width: 9, height: 15, depth: 2.4, bevel: 0.8, round: 2 }); addKnob(b, x + s + 4.5, y + 7.5, 6.6, 1.3) }
  g.add(mesh(b.build(), M.materials.brass), label(x + 6, y + 0.8, 5, w - 12, 13.4, t, { font: P.F.old, size: 9.4 })); return g
}
const roomTokens = { books: tokens, films: { ...tokens, 'size.base': 54 + 2 * (289 - 226) }, games: { ...tokens, 'size.base': 54 + 2 * (289 - 271) } }
export const ROOMS = { books: bookRoom, films: createRoom({ ...SHAPE, spaceMm: 205 }, roomTokens.films), games: createRoom({ ...SHAPE, spaceMm: 250 }, roomTokens.games) }

/** The place of the upper side of a board. */
export const boardY = (kind, r) => ROOMS[kind].opening.top - (r + 1) * ROOMS[kind].row + ROOMS[kind].plank

export function cart(items = [[], []], sign = 'Wishlist') {
  const g = new Group(); const room = bookRoom; const plan = planCart(1, room, tokens); const c = buildCart(room, plan, tokens); const { materials } = M
  g.add(mesh(c.wood, materials.wood), mesh(c.brass, materials.brass), mesh(c.rubber, materials.rubber))
  const b = mesh(buildCartBoards(room, plan.rows, tokens).wood, materials.wood); b.position.y = plan.top; g.add(b)
  items.forEach((list, r) => { let x = room.cart.boardLeft + 1; const y = plan.top - (r + 1) * room.row + room.plank; for (const it of list) { if (x + it.userData.w > room.cart.boardLeft + room.cart.boardWidth) break; it.position.set(x, y, -14); x += it.userData.w + 0.5; g.add(it) } })
  g.add(label(room.cart.left + 46, plan.top + 13, -2, 118, 17, sign, { font: P.F.old, size: 11 }))
  g.userData = { plan }
  return g
}
function lampOf(kind, room, motor) {
  const { materials } = M; const st = M.styles[kind]
  const own = st.enamel ? Object.assign(materials.enamel.clone(), { color: new Color(st.enamel) }) : materials.enamel
  return createLamp({ materials: { ...materials, enamel: own }, room, motor })
}
export function duster(room, motor) { const travel = () => new Travel(motor, 300, () => undefined); const all = createBodies({ materials: M.materials, room, cart: planCart(1, room, tokens), motor, travels: { bookcase: travel(), cart: travel() } }); return all }

/** A room with its wall, its furniture, and its lamp. The names of the real objects of today are in `keep`. */
/** The sign to the other rooms stands on two brass feet on the cabinet, where each window shows it. */
function waySign(kind) {
  const g = new Group(); const b = new SolidBuilder(); const w = 212; const h = 27; const x = 742; const y = bookRoom.bookcase.top + 6; const z = -14
  const [left, right] = { books: [null, 'Films'], films: ['Books', 'Games'], games: ['Films', null] }[kind]
  const paint = (c) => { P.rect(c, 0, 0, w, h, '#22463a'); c.strokeStyle = '#efe4c6'; c.lineWidth = 0.8; c.strokeRect(2.2, 2.2, w - 4.4, h - 4.4); const cream = '#f3e9cd'
    if (left) { P.poly(c, [[17, h / 2 - 5], [8, h / 2], [17, h / 2 + 5]], cream); P.text(c, left, 23, h / 2 + 0.6, 14, P.F.old, cream, 'left', 600) } if (right) { P.poly(c, [[w - 17, h / 2 - 5], [w - 8, h / 2], [w - 17, h / 2 + 5]], cream); P.text(c, right, w - 23, h / 2 + 0.6, 14, P.F.old, cream, 'right', 600) } if (left && right) P.rect(c, w / 2 - 0.4, 6, 0.8, h - 12, cream) }
  const plate = solid(w, h, 2.4, matter({ map: texture(P.canvas(w, h, 8, paint)), rough: 0.35, relief: 0.3, shelf: false }), 1.2); plate.position.set(x, y, z); g.add(plate)
  for (const a of [x + 18, x + w - 34]) { b.block({ x: a, y: y - 6, z: z - 12, width: 16, height: 7, depth: 18, bevel: 1.4, grain: 'x', seed: 4 }); addKnob(b, a + 8, y + 4, z, 1.2) }
  g.add(mesh(b.build(), M.materials.brass)); return g
}
export function buildScene(kind, { sign = false, motor, x = 0, night = false, keep = ['duster', 'crate', 'lever', 'cartLever', 'bell'], from = -2600, to = 4000, withCart = true, cartItems, withLamp = true, withCase = true } = {}) {
  const g = new Group(); g.position.x = x; const room = ROOMS[kind]; const st = M.styles[kind]
  g.add(wallPart(st, from, to, room))
  if (withCase) g.add(cabinet(kind, room, roomTokens[kind]))
  if (sign) g.add(waySign(kind))
  if (withCart) g.add(cart(cartItems))
  const all = duster(bookRoom, motor); for (const name of keep) { all[name].group.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true }); g.add(all[name].group) }
  if (keep.includes('crate')) g.add(label(bookRoom.crate.x - 31, bookRoom.floor + 44, 78, 62, 25, 'Give away', { size: 9.4 }))
  let lamp = null
  if (withLamp) { lamp = lampOf(kind, room, motor); lamp.setShadowSize(4096); lamp.setOn(!night); for (let i = 0; i < 400; i++) motor.tick(0.05); lamp.key.visible = lamp.cone.visible = !night; lamp.moon.visible = night; g.add(lamp.group) }
  g.userData = { room, lamp }
  return g
}
export function floorOf(from, to) { const f = buildRoom({ ...bookRoom, width: Math.max(400, to - 2600) }).floor; void from; return mesh(f, M.materials.floor) }

/** The end of the wall between two rooms, in oak, with the beam above it and the sign to the next room. */
export function pilaster(x, signs) {
  const g = new Group(); const b = new SolidBuilder(); const br = new SolidBuilder(); const f = bookRoom.floor; const H = bookRoom.height; const w = 116
  b.block({ x: x - w / 2, y: f, z: WALL_Z, width: w, height: 2300, depth: 46, bevel: 3, grain: 'y', seed: 301 })
  b.block({ x: x - w / 2 + 16, y: f + 96, z: WALL_Z + 40, width: w - 32, height: H - f - 190, depth: 10, bevel: 5, grain: 'y', seed: 302, tint: 1.06 })
  b.block({ x: x - w / 2 - 9, y: f, z: WALL_Z, width: w + 18, height: 78, depth: 58, bevel: 5, grain: 'x', seed: 303 })
  b.block({ x: x - w / 2 - 12, y: H - 66, z: WALL_Z, width: w + 24, height: 20, depth: 62, bevel: 6, grain: 'x', seed: 304 })
  b.block({ x: x - w / 2, y: H - 46, z: WALL_Z, width: w, height: 120, depth: 330, bevel: 4, grain: 'z', seed: 305 })
  br.block({ x: x - 7, y: f - 1, z: WALL_Z, width: 14, height: 1.8, depth: 1400, bevel: 0.6, grain: 'z', seed: 3 })
  g.add(mesh(b.build(), M.materials.wood))
  signs.forEach(([t, dir], i) => {
    const y = 560 - i * 42; const sw = 128; const sh = 30; const sx = x - sw / 2
    const plate = solid(sw, sh, 2.4, matter({ map: texture(P.canvas(sw, sh, 8, (c) => { P.rect(c, 0, 0, sw, sh, '#22463a'); c.strokeStyle = '#efe4c6'; c.lineWidth = 0.9; c.strokeRect(2.4, 2.4, sw - 4.8, sh - 4.8); P.text(c, t, sw / 2 + (dir < 0 ? 7 : -7), sh / 2 + 0.6, 15, P.F.old, '#f3e9cd', 'center', 600); const a = dir < 0 ? 14 : sw - 14; P.poly(c, [[a - dir * 5, sh / 2 - 5], [a + dir * 5, sh / 2], [a - dir * 5, sh / 2 + 5]], '#f3e9cd') })), rough: 0.35, relief: 0.3, shelf: false }), 1.2)
    plate.position.set(sx, y, WALL_Z + 58); g.add(plate); for (const s of [sx + 5, sx + sw - 5]) addKnob(br, s, y + sh / 2, WALL_Z + 58, 1.4)
  })
  g.add(mesh(br.build(), M.materials.brass))
  return g
}
/** A velvet curtain with folds. */
export function curtain(x, w, color = '#5e1a20') {
  const h = 820; const geo = new PlaneGeometry(w, h, 160, 12); const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) / w + 0.5; const v = p.getY(i) / h + 0.5; const tie = 1 - 0.32 * Math.exp(-(((v - 0.36) / 0.16) ** 2)); p.setX(i, (u - 0.1) * w * tie + 0.1 * w); p.setZ(i, Math.sin(u * Math.PI * 2 * 9 + Math.sin(v * 3) * 0.5) * 13 * tie + Math.sin(u * 23) * 4) }
  geo.computeVertexNormals(); const g = new Group()
  g.add(mesh(measured(geo), matter({ color, surface: 'cloth', rough: 1, relief: 0.4, sheen: 0.25, double: true, shelf: false }), [x + w / 2, h / 2 + 30, WALL_Z + 70]))
  const b = new SolidBuilder(); const c = new CylinderGeometry(5, 5, w + 24, 24); b.add(c, new Matrix4().makeTranslation(x + w / 2, 786, WALL_Z + 70).multiply(new Matrix4().makeRotationZ(Math.PI / 2))); const band = new TorusGeometry(1, 0.1, 10, 40); b.add(band, new Matrix4().makeTranslation(x + w * 0.4, 30 + h * 0.36, WALL_Z + 74).multiply(new Matrix4().makeRotationX(Math.PI / 2)).multiply(new Matrix4().makeScale(w * 0.32, 26, 30)))
  g.add(mesh(b.build(), M.materials.brass)); return g
}
/** A small projector on a table with thin legs. */
export function projector(x) {
  const g = new Group(); const f = bookRoom.floor; const t = new SolidBuilder(); const b = new SolidBuilder()
  t.block({ x: x - 100, y: f + 270, z: -200, width: 200, height: 14, depth: 160, bevel: 4, grain: 'x', seed: 5 }); for (const a of [-86, 78]) for (const z of [-192, -58]) t.block({ x: x + a, y: f, z, width: 9, height: 270, depth: 9, bevel: 2, grain: 'y', seed: 6 })
  const enamel = matter({ color: '#4c5a50', surface: 'leather', rough: 0.5, relief: 0.25, shelf: false }); const y = f + 284
  const body = solid(74, 92, 62, enamel, 9, 6); body.position.set(x - 26, y + 6, -92); g.add(body)
  const foot = solid(104, 9, 78, enamel, 4); foot.position.set(x - 40, y, -84); g.add(foot)
  const lens = (r, l, px) => { const c = new CylinderGeometry(r, r, l, 40); b.add(c, new Matrix4().makeTranslation(px, y + 48, -122).multiply(new Matrix4().makeRotationZ(Math.PI / 2))) }
  lens(13, 30, x - 40); lens(16, 9, x - 56)
  for (const [px, py, r] of [[x - 34, y + 128, 42], [x + 52, y + 112, 42]]) { const o = new TorusGeometry(r, 2.4, 10, 64); b.add(o, new Matrix4().makeTranslation(px, py, -76)); const film = new CylinderGeometry(r * 0.72, r * 0.72, 9, 64); film.rotateX(Math.PI / 2); g.add(mesh(measured(film), matter({ color: '#2a2320', rough: 0.4, relief: 0.3, shelf: false }), [px, py, -80])); for (let i = 0; i < 5; i++) { const s = new CylinderGeometry(2.2, 2.2, r, 10); b.add(s, new Matrix4().makeTranslation(px, py, -76).multiply(new Matrix4().makeRotationZ((i / 5) * Math.PI * 2)).multiply(new Matrix4().makeTranslation(0, r / 2, 0))) } }
  for (let i = 0; i < 5; i++) b.block({ x: x + 4, y: y + 28 + i * 9, z: -92, width: 34, height: 3, depth: 1.4, bevel: 0.6, grain: 'x', seed: 3 })
  addKnob(b, x - 8, y + 24, -92, 4)
  g.add(mesh(t.build(), M.styles.films.wood), mesh(b.build(), M.materials.brass)); return g
}
/** A small wooden television on a stool. Its picture is the cover of the game that the user played last. */
export function television(x, night, paint) {
  const g = new Group(); const f = bookRoom.floor; const t = new SolidBuilder(); const b = new SolidBuilder()
  t.block({ x: x - 120, y: f + 216, z: -210, width: 240, height: 16, depth: 180, bevel: 6, grain: 'x', seed: 5 }); for (const a of [-92, 80]) for (const z of [-196, -56]) t.block({ x: x + a, y: f, z, width: 12, height: 216, depth: 12, bevel: 4, grain: 'y', seed: 6 })
  const y = f + 232; t.block({ x: x - 98, y: y + 8, z: -190, width: 196, height: 152, depth: 140, bevel: 9, grain: 'x', seed: 8 }); for (const a of [-76, 60]) t.block({ x: x + a, y, z: -170, width: 16, height: 10, depth: 100, bevel: 3, grain: 'x', seed: 9, tint: 0.5 })
  const front = solid(180, 136, 6, matter({ color: '#d8c9a4', surface: 'paint', rough: 0.55, relief: 0.4, shelf: false }), 5); front.position.set(x - 90, y + 16, -45); g.add(front)
  const pic = P.canvas(120, 96, 5, (c) => { paint(c, 120, 96); for (let i = 0; i < 96; i += 1.2) { c.fillStyle = 'rgba(0,0,0,.22)'; c.fillRect(0, i, 120, 0.5) } const v = c.createRadialGradient(60, 48, 30, 60, 48, 82); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.9)'); c.fillStyle = v; c.fillRect(0, 0, 120, 96) })
  const geo = new PlaneGeometry(120, 96, 30, 30); const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) / 60; const v = p.getY(i) / 48; p.setZ(i, 7 * (1 - u * u) * (1 - v * v)); p.setX(i, p.getX(i) * (1 - 0.05 * v * v)); p.setY(i, p.getY(i) * (1 - 0.05 * u * u)) } geo.computeVertexNormals()
  const glow = texture(pic); g.add(mesh(geo, new MeshStandardMaterial({ color: '#0c0f10', roughness: 0.12, emissive: '#ffffff', emissiveMap: glow, emissiveIntensity: night ? 0.55 : 0.8 }), [x - 22, y + 84, -44.6])); g.children.at(-1).castShadow = false
  const rim = new TorusGeometry(1, 0.03, 8, 80); void rim
  for (const [i, yy] of [116, 88].entries()) { addKnob(b, x + 66, y + yy, -44, 7 - i) } for (let i = 0; i < 6; i++) b.block({ x: x + 52, y: y + 34 + i * 6, z: -45, width: 28, height: 2, depth: 1.2, bevel: 0.5, grain: 'x', seed: 2 })
  const l = new PointLight('#a8c8b8', night ? 9000 : 5000, 700, 2); l.position.set(x - 22, y + 84, 30); g.add(l)
  // The controller has a cable, and it lies on the stool.
  const pad = solid(58, 9, 34, matter({ color: '#4a4640', surface: 'leather', rough: 0.7, relief: 0.4, shelf: false }), 4); pad.position.set(x + 40, y + 0.2, -36); g.add(pad); b.add(new SphereGeometry(4.4, 16, 10), new Matrix4().makeTranslation(x + 54, y + 12, -52))
  g.add(mesh(t.build(), M.styles.games.wood), mesh(b.build(), M.materials.brass)); return g
}
/** The dark air behind an open item. */
export function veil(opacity = 0.74) { const m = mesh(new PlaneGeometry(9000, 5000), new MeshBasicMaterial({ color: '#0c0603', transparent: true, opacity, depthWrite: false }), [700, 400, 170]); m.castShadow = m.receiveShadow = false; return m }
