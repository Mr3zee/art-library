// Sketch code, not product code. The items in front of the reader.
import { CylinderGeometry, Group, Matrix4, RingGeometry, SpotLight, TorusGeometry } from 'three'
import { hash } from '../src/design/noise.ts'
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import * as P from './paint.js'
import { M } from './rooms.js'
import { SERIES, archiveBox, boxSet, cartridge, film, filmCan, filmTape, game, matter, measured, mesh, platformMark, ribbon, solid, texture } from './things.js'

export const NEAR = 2007
const near = { shelf: false, own: true }
const { PEN, RED, INK, FADED } = P.INKS
/** Things that lie on a plane which looks to the reader. The origin is the middle of the view. */
export function openStage(scene, x, y, h) {
  const g = new Group(); g.position.set(x, y, NEAR); scene.add(g)
  const l = new SpotLight('#ffe6c6', 2.1e6 * (h / 240) ** 2, 0, 0.5, 0.7, 2); l.position.set(x + h * 1.5, y + h * 1.9, NEAR + h * 2.1); l.target.position.set(x, y, NEAR); l.castShadow = true; l.shadow.mapSize.set(4096, 4096); l.shadow.camera.near = 100; l.shadow.camera.far = 1600; l.shadow.radius = 5; l.shadow.normalBias = 0.25; l.shadow.bias = -0.0004
  scene.add(l, l.target); return g
}
export function sheet(w, h, paint, { t = 0.4, k = 8, seed = 1, rough = 0.95, relief = 1, color } = {}) {
  const m = matter({ map: texture(P.canvas(w, h, k, (x) => { if (color) P.paper(x, w, h, color, seed); paint(x, w, h) })), rough, relief, ...near }); return solid(w, h, t, m, 0)
}
const put = (g, o, x, y, z, turn = 0) => { o.position.set(x, y, z); o.rotation.z = turn; g.add(o); return o }
const board = (color, o = {}) => matter({ color, rough: 0.95, relief: 1.5, ...near, ...o })

export function discOf(paint, r = 60) {
  const g = new Group(); const face = matter({ map: texture(P.canvas(2 * r, 2 * r, 8, (x) => { x.beginPath(); x.arc(r, r, r, 0, 7); x.clip(); paint(x, 2 * r, 2 * r) })), rough: 0.6, relief: 0.35, ...near })
  const ring = new RingGeometry(11, r - 1, 128); const uv = ring.attributes.uv; const p = ring.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / (2 * r) + 0.5, p.getY(i) / (2 * r) + 0.5)
  const metal = matter({ color: '#c9c6bd', surface: 'brass', rough: 0.35, metal: 0.9, relief: 0.4, ...near })
  const body = new CylinderGeometry(r, r, 1.2, 128); body.rotateX(Math.PI / 2); g.add(mesh(measured(body), metal, [0, 0, 0.6])); g.add(mesh(measured(ring), face, [0, 0, 1.32]))
  const hub = new CylinderGeometry(7.4, 7.4, 3, 48); hub.rotateX(Math.PI / 2); g.add(mesh(measured(hub), matter({ color: '#8a5a42', surface: 'cloth', rough: 1, ...near }), [0, 0, 1.4]))
  return g
}
/** The paper pocket with the card in it, and the folded private note beside it. */
export function pocket(g, x, y, w, card, { cardH, note = true, words = 'Art Library', color = '#efdfb8' } = {}) {
  const c = sheet(w - 12, cardH, card, { k: 9 }); put(g, c, x + 6, y + 16, 1.2, -0.006)
  if (note) put(g, sheet(38, 30, (s, a, b) => { P.paper(s, a, b, '#dfeaf0', 4); P.text(s, 'Private note', 3, 5, 5, P.F.hand, '#5d5347') }), x + 4, y + 20, 2, 0.012)
  put(g, sheet(w, 38, (s, a, b) => { P.paper(s, a, b, color, 6); s.fillStyle = 'rgba(90,60,20,.25)'; s.fillRect(0, 0, a, 0.4); P.text(s, words, a / 2, b / 2, 4.6, P.F.type, FADED, 'center') }, { t: 0.8 }), x, y, 2.9)
}
const filmLog = (f) => (x, w, h) => P.logCard(x, w, h, { by: f.by, title: f.title, left: 'Date watched', lines: [{ hint: 'Write a line' }, { date: '12 Nov 2026', rating: 9.25 }, { note: 'Louder than I remembered.' }, { note: 'Saw it with Mira.' }, { date: 'May 2019', rating: 8 }, { note: 'The ferry scene!' }] })
const titleDisc = (f) => (x, w) => { const p = P.PALETTES[f.pal]; P.art(x, w, w, f.seed, p, f.art); x.fillStyle = `${p[0]}cc`; x.fillRect(0, w * 0.66, w, w * 0.2); const q = P.words(x, f.title, w * 0.62, 11, f.font, { max: 1 }); P.text(x, q.lines[0], w / 2, w * 0.735, q.size, f.font, p[1], 'center', 600); P.text(x, `${f.by} · ${f.year}`, w / 2, w * 0.81, 3.6, P.F.geo, p[1], 'center', 600) }

/** An open case: the pocket with the card at the left, the disc on its felt at the right. */
export function openCase(g, x, y, f, card, { h = 190, w = 136, right, inside = '#e4d3a8', status = 'read', words } = {}) {
  const p = P.PALETTES[f.pal]; const cover = board(p[0]); const hinge = 14
  const one = (a, b) => { const s = solid(b, h, 5, cover, 1); put(g, s, a, y, 0); const lining = sheet(b - 5, h - 5, (c, m, n) => { P.paper(c, m, n, inside, 3) }, { t: 0.5 }); put(g, lining, a + 2.5, y + 2.5, 0.5) }
  one(x, w); one(x + w + hinge, w); put(g, solid(hinge + 1, h, 3, board(p[0]), 0.6), x + w - 0.5, y, -2)
  pocket(g, x + 14, y + 12, w - 26, card, { cardH: h - 32, words })
  const rib = ribbon(10, h, status, h + 16); put(g, rib, x + w + hinge / 2 - 5, y, 1.6)
  const cx = x + w + hinge + w / 2; const cy = y + h * 0.57
  if (right) right(cx, cy)
  else {
    const well = new CylinderGeometry(63.5, 63.5, 0.6, 96); well.rotateX(Math.PI / 2); g.add(mesh(measured(well), matter({ color: P.lum(p[2]) > 0.6 ? p[3] : p[2], surface: 'cloth', rough: 1, relief: 1.2, sheen: 0.6, ...near }), [cx, cy, 0.9]))
    const d = discOf(titleDisc(f)); put(g, d, cx, cy, 1.3, -0.12)
    put(g, sheet(112, 28, (s, a, b) => { P.text(s, f.meta ?? `${f.year} · 104 minutes`, a / 2, 8, 5.4, P.F.old, INK, 'center'); P.text(s, f.meta2 ?? 'Directed by ' + f.by, a / 2, 16, 5.4, P.F.old, INK, 'center'); void b }, { t: 0.1, color: inside }), cx - 56, y + 6, 1.02)
  }
}
const poster = (f, w, h) => solid(w, h, 13, [board(P.PALETTES[f.pal][0]), board('#d9cba8'), board('#d9cba8'), board('#d9cba8'), matter({ map: texture(P.canvas(w, h, 8, (x) => { P.poster(x, w, h, f); P.wear(x, w, h, f.seed, 1.4) })), rough: 0.72, relief: 0.9, ...near }), board('#d9cba8')], 0.9)

export const opened = {
  filmCase(g) { const f = film(2); put(g, poster(f, 135, 190), -222, -95, 0, 0.012); openCase(g, -68, -95, f, filmLog(f)) },
  filmTape(g) {
    const f = film(6); put(g, poster(f, 103, 188), -222, -94, 0, 0.01)
    const shell = matter({ color: '#2c2825', surface: 'leather', rough: 0.62, relief: 0.35, ...near }); const t = new Group(); t.add(solid(187, 103, 24, shell, 2.4))
    for (const x of [44, 143]) { const w = solid(46, 34, 1, matter({ color: '#120e0c', rough: 0.25, relief: 0.2, ...near }), 2); w.position.set(x - 23, 34, 0.7); t.add(w); const reel = new CylinderGeometry(13, 13, 1, 40); reel.rotateX(Math.PI / 2); t.add(mesh(measured(reel), matter({ color: '#d8ccb0', rough: 0.6, ...near }), [x, 51, 0.8])); for (let i = 0; i < 6; i++) { const s = solid(2, 5, 1, shell, 0); s.position.set(x - 1, 46, 1.6); s.rotation.z = 0; t.add(s) } }
    const l = sheet(154, 24, (c, w, h) => { P.paper(c, w, h, '#f0e4c8', 2); c.fillStyle = RED; c.fillRect(0, 0, w, 3); for (const y of [12, 20]) { c.fillStyle = P.INKS.RULE; c.fillRect(4, y, w - 8, 0.3) } P.text(c, f.title, 6, 9, 8, P.F.hand, PEN, 'left', 600); P.text(c, `${f.by}, ${f.year} – 97 min`, 6, 17.4, 6, P.F.hand, PEN) }); l.position.set(16, 73, 0.5); t.add(l)
    put(g, t, -103, -10, 0, -0.015)
    const strip = ribbon(8, 188, 'read', 210); put(g, strip, -132, -94, 0.4)
    put(g, sheet(116, 172, filmLog(f), { k: 9 }), 100, -86, 1, -0.012)
    put(g, sheet(150, 62, (c, w, h) => { P.paper(c, w, h, '#efdfb8', 8); P.text(c, 'Private note', 5, 8, 6, P.F.hand, '#5d5347'); c.fillStyle = 'rgba(80,60,20,.25)'; c.fillRect(0, h / 2, w, 0.4) }, { seed: 4 }), -84, -88, 0, 0.02)
  },
  filmCan(g) {
    const f = film(0); const r = 89; const tin = matter({ color: '#9a968c', surface: 'brass', rough: 0.5, metal: 0.85, relief: 2.2, ...near }); const inner = matter({ color: '#7c786e', surface: 'brass', rough: 0.6, metal: 0.8, relief: 2, ...near })
    for (const [x, kind] of [[-97, 'reel'], [97, 'lid']]) {
      const c = new Group(); const base = new CylinderGeometry(r, r, 1, 128); base.rotateX(Math.PI / 2); c.add(mesh(measured(base), inner, [0, 0, 0])); const wall = new CylinderGeometry(r, r, 17, 128, 1, true); wall.rotateX(Math.PI / 2); const wm = matter({ color: '#8f8b81', surface: 'brass', rough: 0.5, metal: 0.85, double: true, ...near }); c.add(mesh(measured(wall), wm, [0, 0, 8.5])); const rim = new TorusGeometry(r, 1.3, 12, 128); c.add(mesh(measured(rim), tin, [0, 0, 17]))
      if (kind === 'reel') {
        const coil = P.canvas(168, 168, 8, (s) => { P.rect(s, 0, 0, 168, 168, '#2c1f18'); for (let i = 0; i < 150; i++) { s.strokeStyle = `rgba(${150 + 60 * hash(i, 2, 2)},${100 + 40 * hash(i, 3, 2)},70,${0.1 + 0.3 * hash(i, 1, 2)})`; s.lineWidth = 0.22; s.beginPath(); s.arc(84, 84, 25 + i * 0.39, 0, 7); s.stroke() } })
        const m = new CylinderGeometry(83, 83, 12, 128, 1, true); m.rotateX(Math.PI / 2); c.add(mesh(measured(m), matter({ color: '#2a1c14', rough: 0.35, ...near }), [0, 0, 7])); const face = new RingGeometry(24, 83, 128); c.add(mesh(measured(face), matter({ map: texture(coil), rough: 0.42, relief: 0.4, ...near }), [0, 0, 13.1]))
        const hub = new CylinderGeometry(25, 25, 14, 64); hub.rotateX(Math.PI / 2); c.add(mesh(measured(hub), matter({ color: '#c9a86a', rough: 0.8, ...near }), [0, 0, 7.4])); const hole = new CylinderGeometry(6, 6, 0.6, 32); hole.rotateX(Math.PI / 2); c.add(mesh(measured(hole), matter({ color: '#1a120c', rough: 1, ...near }), [0, 0, 14.4]))
      } else pocket(c, -52, -66, 104, (s, w, h) => P.logCard(s, w, h, { by: f.by, title: f.title, left: 'Date watched', lines: [{ hint: 'Write a line' }, { date: '3 Oct 2026', rating: 8.75 }, { note: 'Rain on the lens.' }, { date: '1998', rating: 7 }] }), { cardH: 112 })
      put(g, c, x, 0, 0)
    }
    put(g, ribbon(8, 70, 'read', 70), -128, 24, 18)
  },
  boxSet(g) {
    const s = boxSet(0, { own: true, shelf: false, out: [0, 0, 0, 0, 0] }); put(g, s, -214, -97, 0)
    const seed = 502; put(g, solid(132, 189, 13, [board('#4f7371'), board('#4f7371'), board('#d9cba8'), board('#d9cba8'), matter({ map: texture(P.canvas(132, 189, 8, (x, w, h) => { P.poster(x, w, h, { title: 'Season 3', by: 'The Weather Station', seed, pal: 8, font: P.F.modern, art: 9 }); P.wear(x, w, h, seed, 1) })), rough: 0.75, ...near }), board('#4f7371')], 0.9), -126, -94, 0, 0.012)
    put(g, sheet(150, 188, (x, w, h) => P.punchCard(x, w, h, { title: SERIES[0][0], sub: '5 seasons · 2009 – 2014', seasons: [{ count: 10, seen: 10, rating: 8.5, date: 'Mar 2025' }, { count: 10, seen: 10, rating: 9, date: 'Jun 2025', note: 'The flood!' }, { count: 12, seen: 12, rating: 7.75, date: 'Dec 2025' }, { count: 10, seen: 4, date: 'now' }, { count: 8, seen: 0 }] }), { k: 9 }), 34, -95, 1, -0.01)
  },
  seasonRun(g) {
    const f = { ...film(0), title: 'The Weather Station', by: 'Season 3', year: 2011, pal: 8, art: 3, font: P.F.modern, meta: '2011 · 12 episodes', meta2: 'Season 3 of 5' }
    put(g, poster(f, 135, 190), -222, -95, 0, 0.012)
    openCase(g, -68, -95, f, (x, w, h) => P.punchCard(x, w, h, { title: f.title, sub: 'Season 3', first: 3, seasons: [{ count: 12, seen: 9, rating: 0, date: 'now' }] }), { status: 'reading' })
  },
  archiveBox(g) {
    const [title, n] = SERIES[0]; const cloth = matter({ color: '#27404a', surface: 'cloth', rough: 0.95, relief: 1.3, sheen: 0.4, ...near }); const lining = (w, h) => sheet(w, h, (x) => P.paper(x, w, h, '#d8c79c', 5), { t: 0.6 })
    put(g, solid(160, 206, 4, cloth, 1.4), -208, -103, 0); put(g, lining(150, 196), -203, -98, 0.4); put(g, solid(40, 206, 3, cloth, 1), -47, -103, -1.5); put(g, solid(160, 206, 4, cloth, 1.4), -6, -103, 0)
    for (const [x, y, w, h] of [[-4, -101, 156, 5], [-4, 98, 156, 5], [-4, -101, 5, 204], [147, -101, 5, 204]]) put(g, solid(w, h, 26, cloth, 1), x, y, 24)
    pocket(g, -194, -86, 132, (x, w, h) => P.punchCard(x, w, h, { title, sub: '5 seasons', seasons: [{ count: 10, seen: 10, rating: 8.5, date: 'Mar 2025' }, { count: 10, seen: 10, rating: 9, date: 'Jun 2025' }, { count: 12, seen: 5, date: 'now' }, { count: 10, seen: 0 }] }), { cardH: 168 })
    for (let i = n - 1; i >= 0; i--) { const y = -94 + i * 7; const c = ['#c9a86a', '#b98d5a', '#c4b184', '#a8925e', '#cdb98a'][i]; put(g, sheet(134, 150, (x, w, h) => { P.paper(x, w, h, c, 20 + i); if (i === 0) { P.text(x, title, w / 2, 40, 9, P.F.type, INK, 'center'); P.text(x, 'Season 1', w / 2, 56, 7, P.F.type, FADED, 'center'); P.text(x, '10 episodes · 2009', w / 2, 68, 5, P.F.type, FADED, 'center'); P.stamp(x, 'Watched', 46, 84, 7, -0.05); P.art(((x.translate(30, 104)), x), 74, 44, 501, P.PALETTES[8], 4) } }, { t: 1 }), 6, y, 4 + (n - i) * 3.4); put(g, sheet(24, 12, (x, w, h) => { P.paper(x, w, h, c, 30 + i); P.text(x, `S ${i + 1}`, w / 2, 6, 6.4, P.F.type, INK, 'center') }, { t: 1 }), 10 + i * 25.6, y + 149.6, 4 + (n - i) * 3.4) }
  },
  gameBox(g) {
    const f = { ...game(0), rating: 9 }; const p = P.PALETTES[f.pal]; const [w, h] = [186, 236]
    const face = matter({ map: texture(P.canvas(w, h, 7, (x) => { P.poster(x, w, h, f); P.rect(x, 0, 0, w, 14, '#c8553d'); platformMark(x, 'pc', 10, 7, 4, '#f3e6c8'); P.wear(x, w, h, f.seed, 2.4) })), rough: 0.72, relief: 1.4, ...near }); const lid = board(p[0])
    put(g, solid(w, h, 20, [lid, lid, lid, lid, face, lid], 1), -262, -118, 0, 0.012)
    // The lower part of the box with its tray of gray board.
    const kraft = board('#b79a6c', { surface: 'cloth', relief: 0.4 }); put(g, solid(w, h, 2, kraft, 0.5), -66, -118, 0)
    for (const [a, b, c, d] of [[-66, -118, w, 3], [-66, 115, w, 3], [-66, -118, 3, h], [117, -118, 3, h]]) put(g, solid(c, d, 24, [lid, kraft, kraft, kraft, board('#d9cba8'), lid], 0.4), a, b, 24)
    put(g, solid(w - 8, 6, 14, kraft, 1), -62, -28, 14)
    // The booklet, the disk, and a map on cloth.
    put(g, sheet(82, 122, (x, a, b) => { P.paper(x, a, b, '#e9dcb8', 3); P.art(((x.save(), x.translate(9, 34)), x), a - 18, 58, f.seed + 2, p, f.art); x.restore(); const q = P.words(x, f.title, a - 12, 12, f.font, { max: 2 }); q.lines.forEach((l, i) => P.text(x, l, a / 2, 13 + i * q.size * 1.1, q.size, f.font, INK, 'center', 600)); P.text(x, 'Player’s manual', a / 2, 106, 6, P.F.type, FADED, 'center') }, { t: 3 }), -58, -14, 6, 0.03)
    put(g, sheet(74, 104, (x, a, b) => { P.paper(x, a, b, '#cdb684', 9); for (let i = 0; i < 5; i++) { x.strokeStyle = 'rgba(70,45,20,.55)'; x.lineWidth = 0.5; x.beginPath(); for (let t = 0; t < 40; t++) x.lineTo(a / 2 + Math.cos(t / 6.2) * (10 + i * 5 + hash(t % 39, i, 2) * 6), b * 0.5 + Math.sin(t / 6.2) * (14 + i * 7 + hash(t % 39, i, 3) * 6)); x.closePath(); x.stroke() } x.fillStyle = 'rgba(60,35,10,.18)'; x.fillRect(a / 2, 0, 0.6, b); x.fillRect(0, b / 2, a, 0.6); P.text(x, 'Map of Ferrow', a / 2, 9, 6, P.F.old, INK, 'center') }, { t: 1.2 }), 38, 0, 4, -0.03)
    const disk = new Group(); disk.add(solid(80, 80, 2, matter({ color: '#2b2a2c', surface: 'paper', rough: 0.7, ...near }), 1)); const hub = new CylinderGeometry(9, 9, 0.6, 48); hub.rotateX(Math.PI / 2); disk.add(mesh(measured(hub), matter({ color: '#cbb58a', rough: 0.9, ...near }), [40, 38, 0.3])); const slot = solid(8, 24, 0.4, matter({ color: '#0f0d0c', rough: 0.3, ...near }), 0); slot.position.set(36, 4, 0.4); disk.add(slot); const lb = sheet(66, 20, (x, a, b) => { P.paper(x, a, b, '#f0e4c8', 5); P.rect(x, 0, 0, a, 4, '#c8553d'); P.text(x, `${f.title}  1/2`, 4, 12, 7, P.F.hand, PEN, 'left', 600) }, { t: 0.3 }); lb.position.set(7, 56, 0.4); disk.add(lb); put(g, disk, -48, -112, 5, 0.02)
    put(g, ribbon(9, h, 'read', 62), 100, -118, 3)
    put(g, sheet(130, 200, saveCard(f), { k: 8 }), 128, -100, 2, -0.012)
  },
  gameCase(g) {
    const f = { ...game(4), by: 'North Quay', meta: '1998 · circle family', meta2: 'North Quay' }; put(g, poster(f, 135, 171), -222, -86, 0, 0.012); openCase(g, -68, -86, f, saveCard(f, true), { h: 171 })
  },
  cartridge(g) {
    const f = game(1); const c = cartridge(1, { shelf: false, own: true, label: true }); const holder = new Group(); c.rotation.x = Math.PI / 2; c.scale.setScalar(1.7); holder.add(c); put(g, holder, -188, -62, 0)
    const b = new SolidBuilder(); b.block({ x: -200, y: -104, z: -26, width: 200, height: 66, depth: 84, bevel: 8, grain: 'x', seed: 8 }); b.block({ x: -192, y: -39, z: 0, width: 184, height: 2.4, depth: 46, bevel: 1, grain: 'x', seed: 9, tint: 0.2 }); g.add(mesh(b.build(), M.styles.games.wood))
    const br = new SolidBuilder(); br.plate({ x: -132, y: -90, z: 58, width: 52, height: 20, depth: 1.6, bevel: 0.6, round: 3 }); g.add(mesh(br.build(), M.materials.brass)); void Matrix4
    put(g, sheet(150, 196, saveCard(f), { k: 9 }), 40, -98, 1, -0.012)
  },
}
/** The card of a game: a line for each time that somebody played it, with the hours and how far they came. */
export const saveCard = (f, small) => (x, w, h) => {
  P.logCard(x, w, h, { by: f.by, title: f.title, left: 'Played', right: 'Hours', lines: small ? [{ hint: 'Write a line' }, { date: 'Jan – Mar 2026', right: '41' }, { stamp: 'Story finished' }, { date: ' ', rating: 9 }, { note: 'Slept badly, happily.' }] : [{ hint: 'Write a line' }, { date: 'Jan – Mar 2026', right: '41' }, { stamp: 'Story finished' }, { date: ' ', rating: 9 }, { note: 'The bell puzzle took a week.' }, { date: 'Dec 2011', right: '6' }, { stamp: 'Left at the bridge' }, { date: ' ', rating: 5.5 }] })
  P.stamp(x, 'Everything found', w * 0.52, small ? 41.5 : 41.4, 3.2, 0.02)
}
export { archiveBox, boxSet, filmCan, filmTape }
