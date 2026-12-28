/* global document */
// Sketch code, not product code. The pictures of the final round: /sketches/index.html?scene=3/film-room
import { can3, fin, rack, roll3, stack3, windowOf } from './cans3.js'
import { show } from './cans.js'
import { travelCase } from './series3.js'
import { GROOVE } from './groove3.js'
import { chair3 } from './chair3.js'
import { make3b, setScreen } from './scenes3b.js'
import { make6 } from './desk6.js'
import { screen3 } from './panel3.js'
import { boardY, floorOf, veil } from './rooms.js'
import { F, name3 } from './objects3.js'
import { lightTable, tableAtRest } from './lightTable3.js'
import { BAYS, CELL, CHOSEN, COL, EXT, IN, PAPERS, PITCH3, ROOM_W, VIEW3, boardAt, column3, projector3, room3, seat3, tele3, wash } from './rooms3.js'
import { Box3, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, PointLight, Vector3 } from 'three'
import * as P from './paint.js'
import { Group, brassy, card, gloss, put, range, slab, soft, tube } from './kit3.js'
import { NEAR, openStage } from './open.js'
import { opened3 } from './open3.js'
import { case3, face3, lie, pile, play3, spine3 } from './games3.js'
import { FOCUS, cover, cropWindow } from './photo.js'
import { M, ROOMS } from './rooms.js'
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import { plastic } from './cases.js'
import { S, book, matter, mesh, ratingOf, ribbon, row, solid, statusOf, texture } from './things.js'

export const bare = (make) => { S.bare = true; const r = make(); S.bare = false; return r }
const NAMES = ['Rainy Sundays', 'Old and loud', 'Watched with Mira', 'Night shift']
/** Fills one bay from a plan: a number is so many standing cans between two separators, `{ lie }` is a stack, `{ show }` is a series. */
let next = 0
function bay(g, b, y, plan) {
  let x = b.left + 1
  for (const p of plan) {
    if (p === '|') { put(g, fin(), x, y, -8); x += 3.4; continue }
    if (p.lie) { const s = stack3(range(p.lie, next, (i) => i)); next += p.lie; put(g, s, x + 1, y, -6); x += s.userData.w + 1; continue }
    if (p.show !== undefined) { const c = travelCase(show(p.show)); put(g, c, x, y, 4); x += c.userData.w + 1; continue }
    const cans = range(p.n, next, (i) => can3(i)); next += p.n; const w = cans.reduce((a, c) => a + c.userData.w + 0.6, 0); const to = Math.min(b.right - 1, x + w + (p.free ?? 6)); rack(g, cans, x, to, y - GROOVE.deep); x = to
  }
}
const FILM_PLAN = [
  [{ n: 6 }, '|', { n: 6 }, '|', { n: 6 }],
  [{ n: 5 }, '|', { lie: 8 }, '|', { n: 5 }],
  [{ show: 0 }, '|', { n: 5 }, '|', { show: 1 }, '|', { n: 5, free: 3 }],
  [{ n: 6 }, '|', { show: 4 }, '|', { n: 5, free: 9 }, '|'],
]
export const fillFilms = (plan = FILM_PLAN) => (g) => { next = 0; plan.forEach((p, i) => { const b = BAYS[i % 2]; const y = boardAt(Math.floor(i / 2)); bay(g, b, y, p); g.add(name3('films', (b.left + b.right) / 2 - 56, y - 17.4, NAMES[i])) }) }
export const filmRoom = (all, o = {}) => { const g = room3('films', { motor: all.motor, night: all.night, wishes: bare(() => [range(4, 90, (i) => can3(i)), range(5, 97, (i) => can3(i))]), gone: range(3, 204, (i) => can3(i)), fill: fillFilms(o.plan), signs: ['Books', 'Games'], ...o }); all.scene.add(g); return g }
const GAME_NAMES = ['Long winters', 'Couch, two players', 'Finished', 'Some day']
/** Games stand from the left and lean on the last one. `{ lie }` is a stack. */
const gameBay = (g, b, y, cells, from) => { let i = from; cells.forEach((plan, side) => { const right = side ? b.right : b.left + CELL; let x = (side ? b.left + CELL + 12 : b.left) + 1; for (const [k, p] of plan.entries()) { if (p.lie) { const s = pile(range(p.lie, i, (q) => lie(case3(q, { flat: true })))); put(g, s, x + 2, y, -8); x += s.userData.w + 4 } else x = row(g, range(p.n, i, (q) => case3(q)), x, right - 1, y, { lean: k === plan.length - 1, gap: 0.6 }); i += p.lie ?? p.n } }); return i }
const GAME_PLAN = [[[{ n: 15 }], [{ n: 14 }]], [[{ n: 13 }], [{ lie: 9 }]], [[{ n: 14 }], [{ lie: 6 }]], [[{ n: 15 }], [{ n: 8 }]]]
export const fillGames = (plan = GAME_PLAN) => (g) => { let i = 0; plan.forEach((p, n) => { const b = BAYS[n % 2]; const y = boardAt(Math.floor(n / 2)); i = gameBay(g, b, y, p, i); g.add(name3('games', (b.left + b.right) / 2 - 56, y - 17.4, GAME_NAMES[n])) }) }
export const gameRoom = (all, o = {}) => { const g = room3('games', { motor: all.motor, night: all.night, wishes: bare(() => [range(9, 90, (i) => case3(i)), range(8, 101, (i) => case3(i))]), gone: range(5, 204, (i) => case3(i)), fill: fillGames(o.plan), signs: ['Films', null], ...o }); all.scene.add(g); return g }
const ground = (all) => all.scene.add(floorOf(0, 9000))
const roomPicture = (night) => ({ r2: true, night, view: VIEW3, k: 5, build: (all) => { filmRoom({ ...all, night }); ground(all) } })


/** A sheet of paper with pictures in columns. Each one has a name and a line about it. */
export function sheet3({ cols, w, h, gap = 22, head, foot = [], lines = 1 }) {
  return (pics, words) => {
    const rows = Math.ceil(pics.length / cols); const cap = 26 + lines * 19; const top = head ? 62 : gap; const W = cols * w + (cols + 1) * gap; const H = top + rows * (h + cap + 10) + foot.length * 22 + 8
    const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2; c.style.width = `${W}px`; const x = c.getContext('2d'); x.scale(2, 2); P.paper(x, W, H, '#f1e7cf', 7); if (head) P.text(x, head, gap, 34, 25, P.F.old, P.INKS.INK, 'left', 600)
    pics.forEach((p, i) => { const X = gap + (i % cols) * (w + gap); const Y = top + Math.floor(i / cols) * (h + cap + 10); x.drawImage(p, X, Y, w, h); const [name, ...more] = [words[i]].flat(); P.text(x, name, X, Y + h + 17, 18, P.F.old, P.INKS.INK, 'left', 600); more.forEach((t, j) => P.text(x, t, X, Y + h + 37 + j * 19, 14.5, P.F.old, '#5a4630')) })
    foot.forEach((t, i) => P.text(x, t, gap, H - foot.length * 22 + i * 22 + 4, 15.5, P.F.old, P.INKS.INK)); return c
  }
}
const sheetOf3 = (o, words) => (pics) => sheet3(o)(pics, words)
const near = (x, y, height, o = {}) => ({ x, y, height, size: [500, 330], ...o })
/** Where an object is in the picture, in parts of the picture. */
function frameOf(obj, camera) { const b = new Box3().setFromObject(obj); const v = new Vector3(); let r = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < 8; i++) { v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(camera); const [a, q] = [(v.x + 1) / 2, (1 - v.y) / 2]; r = [Math.min(r[0], a), Math.min(r[1], q), Math.max(r[2], a), Math.max(r[3], q)] } return r }
/** The room is a little dark, and each thing that a user can press is bright and has a line around it. */
function interactive(c, room, camera, extra, names) {
  const W = 1600; const H = 900; const o = document.createElement('canvas'); o.width = W * 2; o.height = (H + 108) * 2; o.style.width = `${W}px`; const x = o.getContext('2d'); x.scale(2, 2); P.paper(x, W, H + 108, '#f1e7cf', 7); x.drawImage(c, 0, 0, W, H); x.fillStyle = 'rgba(12,6,3,.62)'; x.fillRect(0, 0, W, H)
  const boxes = names.map(([key, name]) => { const f = extra[key] ?? frameOf(room.userData.press[key], camera); const m = 5; return { name, r: [Math.max(3, f[0] * W - m), Math.max(3, f[1] * H - m), Math.min(W - 3, f[2] * W + m), Math.min(H - 3, f[3] * H + m)] } })
  for (const { r } of boxes) { x.save(); x.beginPath(); x.roundRect(r[0], r[1], r[2] - r[0], r[3] - r[1], 9); x.clip(); x.drawImage(c, 0, 0, W, H); x.restore(); x.strokeStyle = '#fff3cf'; x.lineWidth = 2.6; x.beginPath(); x.roundRect(r[0], r[1], r[2] - r[0], r[3] - r[1], 9); x.stroke() }
  boxes.forEach(({ name, r }, i) => { const a = Math.min(W - 16, Math.max(16, r[0] + 4)); const b = Math.max(16, r[1] + 2); P.disc(x, a, b, 13, '#fff3cf'); P.text(x, String(i + 1), a, b + 1, 15, 'Avenir Next', '#241a12', 'center', 700); const col = i % 5; const row = Math.floor(i / 5); P.text(x, `${i + 1}  ${name}`, 26 + col * 312, H + 26 + row * 28, 17, P.F.old, P.INKS.INK, 'left', 600) }); return o
}
const one = (night, plan, view = VIEW3, o = {}) => ({ r2: true, night, view, k: 6, build: (all) => { filmRoom({ ...all, night }, { plan, ...o }); ground(all) } })
const FULL = [[{ n: 6 }, '|', { n: 6 }, '|', { n: 6 }], [{ n: 6 }, '|', { n: 6 }, '|', { n: 6 }], [{ n: 6 }, '|', { n: 6 }, '|', { n: 6 }], [{ n: 6 }, '|', { n: 6 }, '|', { n: 6 }]]

const BOOK_ROWS = [[{ n: 16 }], [{ n: 16 }], [{ n: 16 }], [{ n: 11 }]]
/** A lying book: the same spine, but the rating is upright. */
function bookFlat(i) { const o = bare(() => book(i, { status: undefined })); const seed = 700 + i; const status = statusOf(seed); const { w, h } = o.userData; if (status) o.add(ribbon(w, h, status, 18)); const rating = ratingOf(seed); if (rating) { const s = solid(13, 13, 0.3, matter({ map: texture(P.canvas(13, 13, 10, (x) => P.sticker(x, 6.5, 13, 13.8, rating, seed))), rough: 0.9 }), 0); s.rotation.z = -Math.PI / 2; s.position.set(w / 2 - 6.5, 18, 0.4); o.add(s) } return lie(o) }
const fillBooks = (plan = BOOK_ROWS) => (g) => { let i = 0; const { bays } = ROOMS.books; plan.forEach((p, n) => { const b = bays[n % 2]; const y = boardY('books', Math.floor(n / 2)); let x = b.left + 0.5; p.forEach((q, k) => { if (q.lie) { const s = pile(range(q.lie, i, bookFlat)); put(g, s, x + 3, y, -9); x += s.userData.w + 8 } else x = row(g, range(q.n, i, book), x, b.right - 0.5, y, { lean: k === p.length - 1 }); i += q.lie ?? q.n }) }) }
export const bookRoom3 = (all, o = {}) => { const g = room3('books', { motor: all.motor, night: all.night, wishes: bare(() => [range(4, 130, book), range(3, 136, book)]), fill: fillBooks(o.plan), signs: [null, 'Films'], ...o }); all.scene.add(g); return g }
/** Two rooms, their extensions, and the column between them. The first room starts at 0. */
function way(all, a, b, night) {
  const q = { ...all, night }; const make = { books: bookRoom3, films: filmRoom, games: gameRoom }; const names = { books: 'Books', films: 'Films', games: 'Games' }
  const A = make[a](q, { ext: [false, true], lampOn: true }); const B = make[b](q, { ext: [true, false], x: PITCH3 }); const extra = new Group(); all.scene.add(extra); extra.add(column3(ROOM_W + EXT + COL / 2, names[a], names[b])); const right = ROOM_W + EXT / 2; const left = PITCH3 - EXT / 2
  A.add(a === 'books' ? chair3(right) : seat3(right)); B.add(b === 'films' ? projector3(-EXT / 2, night) : tele3(-EXT / 2, night)); extra.add(wash(right, { night }), wash(left, { night })); ground(all); return [A, B]
}
const MID = ROOM_W + EXT + COL / 2
const between = (a, b, night) => ({ r2: true, night: Boolean(night), k: 5, view: { ...VIEW3, x: MID }, build: (all) => { way(all, a, b, night) } })
/** Draws a plan from above: what the camera sees in each of the five moments. */
function plan3(x, X, Y, W, xs) {
  const s = W / (ROOM_W + PITCH3 + 60); const p = (v) => X + (v + 30) * s; const dark = '#6b4a2c'; const t = (a, b, c, o = {}) => P.text(x, a, b, c, o.size ?? 15, P.F.old, o.ink ?? P.INKS.INK, 'center', o.w ?? 500)
  for (const [i, n] of [[0, 'Book room'], [1, 'Film room']]) { const o = i * PITCH3; P.rect(x, p(o), Y, ROOM_W * s, 7, dark); P.rect(x, p(o + 18), Y + 7, 959 * s, 200 * s * 1.1, i ? '#7a3f1e' : '#8a5a2c'); t(`${n}: cabinet`, p(o + 492), Y + 7 + 100 * s, { ink: '#fff3dc', size: 16, w: 600 }); P.rect(x, p(o + 1113), Y + 7, 212 * s, 200 * s, '#b98d5a'); t(i ? 'trolley' : 'cart', p(o + 1219), Y + 7 + 100 * s, { size: 14 }) }
  P.rect(x, p(ROOM_W), Y, EXT * s, 7, '#a8763f'); P.rect(x, p(PITCH3 - EXT), Y, EXT * s, 7, '#a8763f'); P.rect(x, p(ROOM_W + EXT), Y, COL * s, 190 * s, dark); P.rect(x, p(ROOM_W + 100), Y + 12, 256 * s, 160 * s, '#c9ad7c'); t('chair', p(ROOM_W + EXT / 2), Y + 12 + 80 * s, { size: 14 }); P.rect(x, p(PITCH3 - 393), Y + 12, 330 * s, 160 * s, '#c9ad7c'); t('projector', p(PITCH3 - EXT / 2), Y + 12 + 80 * s, { size: 14 })
  for (const [a, b, n] of [[0, ROOM_W, 'room 1,369'], [ROOM_W, ROOM_W + EXT, 'extension 456'], [PITCH3 - EXT, PITCH3, 'extension 456'], [PITCH3, PITCH3 + ROOM_W, 'room 1,369']]) { P.rect(x, p(a) + 2, Y - 10, (b - a) * s - 4, 1, P.INKS.INK); t(n, p((a + b) / 2), Y - 21, { size: 14 }) } t('118', p(MID), Y - 21, { size: 14 })
  xs.forEach((v, i) => { const y = Y + 200 * s + 34 + i * 25; const a = Math.max(-30, v - 705.5); const b = Math.min(ROOM_W + PITCH3 + 30, v + 705.5); x.fillStyle = i === 2 ? '#1f4a3b' : '#5d7f72'; x.fillRect(p(a), y, (b - a) * s, 18); t(`view ${i + 1}: ${['the book cabinet', 'the end of the book cabinet', 'no complete cabinet, the column in the middle', 'the film cabinet', 'the film cabinet'][i]}`, p((a + b) / 2), y + 10, { size: 14, ink: '#fff3dc' }) })
  const [l, r] = [977, PITCH3 + 6]; const y = Y + 200 * s + 34 + 5 * 25 + 8; P.rect(x, p(l), y + 9, (r - l) * s, 1.4, '#a02a1e'); for (const q of [l, r]) P.rect(x, p(q) - 0.7, y, 1.4, 18, '#a02a1e'); t('from cabinet to cabinet: 1,434 mm. The view is 1,411 mm wide, so it never shows two cabinets.', p((l + r) / 2), y + 28, { ink: '#a02a1e', size: 17, w: 600 })
}
/** Takes one picture of the scene now. A postcard uses it. */
function snap(all, v, w, h) { const cam = new PerspectiveCamera(all.camera.fov, w / h, 20, 20000); cam.position.set(v.x, v.y, v.height / 2 / Math.tan((cam.fov * Math.PI) / 360)); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); const r = all.renderer; r.setPixelRatio(1); r.setSize(w, h); all.scene.traverse((o) => { if (o.isLight && o.shadow) o.shadow.needsUpdate = true }); r.shadowMap.needsUpdate = true; r.render(all.scene, cam); r.render(all.scene, cam); const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(r.domElement, 0, 0); return c }
const single = (pics) => { const c = pics[0]; c.style.width = '1600px'; return c }
const paperWall = (g, w, h, color = '#e9dcc0') => { const m = mesh(new PlaneGeometry(w, h), matter({ color, own: true, shelf: false, surface: 'paper', rough: 1 })); m.receiveShadow = true; put(g, m, 0, 0, -16) }
/** The real sizes: fronts and spines at one scale. The lines and the numbers are drawn on the picture. */
const FAMILIES = [['ps2', 'DVD-type case', 3], ['xbox', 'Green DVD-type case', 11], ['ps4', 'Blu-ray-type case', 6], ['switch', 'Card case', 9], ['psp', 'Small-disc case', 4], ['ds', 'Handheld case', 8], ['ps1', 'CD jewel case', 15], ['other', '"Other": plain disc case', 21]]
const sizes = { r2: true, night: false, k: 8, shots: (all) => {
  filmRoom(all); all.scene.add(veil(0.8)); const g = openStage(all.scene, 560, 420, 470); paperWall(g, 1400, 900); const spots = []
  FAMILIES.forEach(([on, name, i], n) => { const f = play3(i, on); const { w, h, d, r } = f.shape; const X = -400 + (n % 4) * 205; const Y = n < 4 ? 24 : -202; const m = plastic(f.on.case, { own: true, shelf: false }); put(g, slab(d, h, w, m, [r[0], r[1], r[1], r[0]], { bevel: 1.4 }), X, Y, 0); put(g, solid(d - 8, h - 8, 0.4, matter({ map: texture(P.canvas(d - 8, h - 8, 8, (x, a, b) => face3(f)(x, a, b))), own: true, shelf: false, rough: 0.6, coat: 0.6 }), 0), X + 3, Y + 4, 0.4); put(g, slab(w, h, 12, m, 1.6, { bevel: 1.2 }), X + d + 14, Y, 0); put(g, solid(w - 2.4, h - 8, 0.4, matter({ map: texture(P.canvas(w - 2.4, h - 8, 9, (x) => spine3(f, false, w - 2.4, h - 8)(x))), own: true, shelf: false, rough: 0.6, coat: 0.6 }), 0), X + d + 15.2, Y + 4, 0.4); spots.push({ X, Y, w, h, d, name, on }) })
  const H = 474; return { list: [{ x: 560, y: 420, z: NEAR, height: H, size: [1600, 900] }], sheet: ([c]) => { const x = c.getContext('2d'); const s = c.height / H; const t = (v, a, b, size, o = 'center', w = 600) => P.text(x, v, c.width / 2 + a * s, c.height / 2 - b * s, size * s, P.F.old, '#2a1c12', o, w); const bar = (a, b, w, h) => { x.fillStyle = '#8f3324'; x.fillRect(c.width / 2 + a * s, c.height / 2 - b * s, w * s, h * s) }
    for (const q of spots) { bar(q.X, q.Y - 5, q.d, 0.5); t(String(q.d), q.X + q.d / 2, q.Y - 10, 7.4); bar(q.X + q.d + 14, q.Y - 5, q.w, 0.5); t(String(q.w), q.X + q.d + 14 + q.w / 2, q.Y - 10, 7.4); bar(q.X + q.d + 6.6, q.Y + q.h, 0.5, q.h); x.save(); x.translate(c.width / 2 + (q.X + q.d + 4) * s, c.height / 2 - (q.Y + q.h / 2) * s); x.rotate(-Math.PI / 2); P.text(x, String(q.h), 0, 0, 7.4 * s, P.F.old, '#2a1c12', 'center', 600); x.restore(); t(q.name, q.X, q.Y - 19.4, 7.6, 'left') }
    t('Real sizes in millimeters. All cases have the same scale.', -400, 227, 9, 'left'); c.style.width = '1600px'; return c } }
} }
/** The light table in use. Beside it, the item shows the result at once. */
const cropAt = (kind, flat) => ({ r2: true, k: 12, shots: (all) => {
  (kind === 'films' ? filmRoom : gameRoom)(all, { wide: 900 }); all.scene.add(veil(0.82)); const g = openStage(all.scene, 560, 420, 300); const n = { own: true, shelf: false }; const wood = matter({ color: '#6a3a1e', surface: 'leather', rough: 0.4, relief: 0.4, coat: 0.5, ...n })
  if (kind === 'films') {
    const f = { ...roll3(2), scene: 'noir', status: undefined, rating: 8.5 }; const c = can3(2, { f, drawn: false, flat, ...n, tinOf: 6 }); const t = c.userData.w; const bw = t - 3.2; const at = flat ? windowOf(f, 56, bw) : windowOf(f, bw, 50); put(g, lightTable('films', { image: cover(f, 2 / 3, true), at, word: flat ? 'Lying' : 'Standing' }), -92, 0, 0); c.scale.z = 0.35
    if (flat) { const h = new Group(); c.rotation.z = Math.PI / 2; c.position.set(184, 0, 0); h.add(c); put(g, h, 34, -14, 10); put(g, solid(150, 10, 40, wood, 3), 51, -24.4, 4) } else { put(g, c, 90, -88, 10); put(g, solid(t + 30, 12, 50, wood, 3), 75, -96, 14) }
  } else { const f = { ...play3(14, 'switch'), scene: 'sky', seed: 305, rating: 8.75, status: undefined }; const { w, h, d, r } = f.shape; const H = 180; const W = (H * d) / h; const img = cover(f, d / h, true); const L = h - 2 * r[0] - 2; const at = cropWindow(img, w - 2.4, Math.min(L * 0.27, 48), FOCUS[f.scene], f); put(g, lightTable('games', { W, H, image: img, at }), -70, 0, 0); const k = case3(14, { f, ...n }); k.scale.z = 0.3; put(g, k, 110, -84, 10); put(g, solid(w + 30, 12, 50, gloss('#c9ced1', n), 3), 95, -96, 14) }
  return { list: [{ x: kind === 'films' ? (flat ? 566 : 540) : 540, y: 418, z: NEAR, height: 300, size: [1600, 900] }], sheet: single }
} })
const cropRest = { r2: true, k: 8, view: { x: 700, y: 205, height: 300 }, build: (all) => { filmRoom(all, { door: 0.26 }); ground(all); put(all.scene, tableAtRest('films'), 794, F + 54 + 16 + 27, -58) } }
export const oakTop = (w, d, y) => { const b = new SolidBuilder(); b.block({ x: -w / 2, y: y - 22, z: -d + 150, width: w, height: 22, depth: d, bevel: 6, grain: 'x', seed: 5 }); b.block({ x: -w / 2, y: y - 400, z: -d + 130, width: w, height: 380, depth: d - 30, bevel: 3, grain: 'x', seed: 8, tint: 0.8 }); return mesh(b.build(), M.materials.wood) }
const NAMES3 = ['Books', 'Films', 'Games']
const roomsOf = (all) => [bookRoom3(all, { signs: [null, null] }), filmRoom(all, { signs: [null, null] }), gameRoom(all, { signs: [null, null] })]
/** The first sign-in: a board with three keys at the front desk. */
const firstRoom = { r2: true, night: false, k: 6, shots: (all) => {
  const rooms = roomsOf(all); ground(all); const cards = rooms.map((r) => { rooms.forEach((q) => { q.visible = q === r }); return snap(all, VIEW3, 1280, 720) }); rooms.forEach((q) => { q.visible = q === rooms[0] }); all.scene.add(veil(0.86)); const g = openStage(all.scene, 560, 420, 300); const b = new SolidBuilder()
  b.block({ x: -300, y: -142, z: -26, width: 600, height: 296, depth: 16, bevel: 4, grain: 'x', seed: 4 }); for (const [x, y, w, h] of [[-312, 146, 624, 20], [-312, -154, 624, 20], [-312, -154, 20, 320], [292, -154, 20, 320]]) b.block({ x, y, z: -18, width: w, height: h, depth: 26, bevel: 5, grain: w > h ? 'x' : 'y', seed: x + y + 700, tint: 1.08 }); g.add(mesh(b.build(), M.materials.wood)); const n = { own: true, shelf: false }; const brass = brassy({ own: true })
  put(g, card(300, 26, (x, w, h) => { P.paper(x, w, h, '#f4ecd8', 3); P.text(x, 'Which room do you want to open first?', w / 2, h / 2 + 0.6, 13, P.F.old, P.INKS.INK, 'center', 600) }, { ...n, k: 12 }), -150, 112, -8)
  NAMES3.forEach((name, i) => {
    const X = -190 + i * 190; put(g, tube([[X - 22, -44, 10], [X - 12, -56, 12], [X, -62, 11], [X + 4, -54, 10.6]], 0.8, soft({ color: '#8f3324', own: true })), 0, 0, 0); const lift = i === 1; const z = lift ? 6 : -8; put(g, card(176, 107, (x, w, h) => { P.paper(x, w, h, '#fbf6e6', 5 + i); x.drawImage(cards[i], 5, 5, w - 10, 93.4); void h }, { ...n, k: 10, rough: 0.6 }), X - 88, -6, z, [-0.02, 0.012, 0.018][i])
    put(g, solid(4.4, 4.4, 24, brass, 2), X - 28.2, -32, 14); const key = new Group(); const steelK = brassy({ own: true, color: lift ? '#e8c060' : '#b98f48' }); put(key, slab(30, 30, 4, steelK, 14.9, { bevel: 1.2, holes: [[15, 15, 8.6]] }), -15, -30, 0); put(key, slab(7, 54, 4, steelK, 2, { bevel: 1.2 }), -3.5, -80, 0); for (const [y, w] of [[-78, 15], [-68, 11]]) put(key, slab(w, 6, 3.4, steelK, 1), 2, y, -0.2); put(g, key, X - 26, -20, 8, lift ? 0.12 : 0.03)
    put(g, slab(62, 32, 2.4, gloss(['#1f4a3b', '#e2591b', '#138a98'][i], { own: true }), 6), X - 4, -78, 8, 0.02); put(g, card(52, 22, (x, w, h) => { P.paper(x, w, h, '#f7efda', 9); P.text(x, name, w / 2, h / 2 + 0.6, 13, P.F.old, P.INKS.INK, 'center', 600) }, { ...n, k: 12 }), X + 1, -73, 9.4, 0.02) })
  put(g, card(300, 18, (x, w, h) => { P.paper(x, w, h, '#f4ecd8', 3); P.text(x, 'You can open the other rooms later at the front desk.', w / 2, h / 2 + 0.5, 9.6, P.F.old, P.INKS.INK, 'center', 500) }, { ...n, k: 12 }), -150, -128, -8)
  return { list: [{ x: 560, y: 426, z: NEAR, height: 372, size: [1600, 900] }], sheet: single }
} }
/** Cuts the walls of a room at `top`, so they end below the cover of the model. */
function trim(r, top) { r.traverse((o) => { if (!o.isMesh || o.isInstancedMesh) return; o.geometry.computeBoundingBox(); const { min, max } = o.geometry.boundingBox; if (o.geometry.type === 'TubeGeometry') return; if (max.y - min.y < 1000) { if (o.position.y + max.y < top + 40) return } const g = o.geometry.clone(); const p = g.attributes.position; const lim = top - o.position.y; const low = Array.from({ length: p.count }, (_, i) => i).find((i) => p.getY(i) < min.y + 1); for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y <= lim) continue; const f = (lim - min.y) / (y - min.y); p.setY(i, lim); for (const n of ['uv', 'mm']) { const a = g.attributes[n]; if (a) { const v = a.getY(low); a.setY(i, v + (a.getY(i) - v) * f) } } } o.geometry = g; o.castShadow = false }) }
/** The rooms in a row as models on the front desk. The user takes one and puts it at another place. */
const miniature = { r2: true, night: false, k: 5, shots: (all) => {
  const g = openStage(all.scene, 560, 420, 330); const far = mesh(new PlaneGeometry(2400, 1400), matter({ color: '#22382f', own: true, shelf: false, surface: 'paint', rough: 0.9 })); put(g, far, 0, 200, -330); g.add(oakTop(1500, 420, -120)); const s = 0.118; const rail = brassy({ own: true })
  put(g, slab(640, 12, 60, gloss('#23160f', { own: true }), 3), -320, -119, 34); for (const z of [22, -14]) put(g, solid(620, 3, 3, rail, 1), -310, -107, z)
  const order = [['books', bookRoom3, 0], ['games', gameRoom, 2], ['films', filmRoom, 1]]; const n = { own: true, shelf: false }
  order.forEach(([, make, name], i) => { const lift = i === 1; const box = new Group(); const X = -290 + i * 200 + (lift ? 26 : 0); const r = make({ ...all, scene: box }, { signs: [null, null], lampOn: false, wide: -140 }); r.scale.setScalar(s); r.position.set(0, 0, 0); const w = ROOM_W * s; const b = new SolidBuilder(); b.block({ x: -5, y: -8, z: -36, width: w + 10, height: 11.6, depth: 62, bevel: 2, grain: 'x', seed: i + 2 }); for (const x of [-5, w]) b.block({ x, y: 0, z: -36, width: 5, height: 100, depth: 48, bevel: 1.4, grain: 'y', seed: 9 + i + x }); b.block({ x: -5, y: 99, z: -36, width: w + 10, height: 5, depth: 48, bevel: 1.4, grain: 'x', seed: 7 + i }); box.add(mesh(b.build(), M.materials.wood)); put(box, card(58, 9.4, (x, a, c) => { P.rect(x, 0, 0, a, c, '#1f4a3b'); P.text(x, NAMES3[name], a / 2, c / 2 + 0.3, 7, P.F.old, '#f3e9cd', 'center', 600) }, { ...n, r: 1.4, k: 16 }), w / 2 - 29, -7, 27)
    put(g, box, X, lift ? -50 : -95, lift ? 34 : 0, lift ? -0.05 : 0); trim(r, 100 / s); const l = new PointLight('#ffd9a8', 16000, 400, 2); l.position.set(w * 0.62, 78, 46); box.add(l) })
  // The free place shows where the model will stand.
  for (const [x, w] of [[-92, 172]]) for (const [a, b, ww, dd] of [[x, 26, w, 2], [x, -34, w, 2]]) put(g, solid(ww, 1, dd, new MeshBasicMaterial({ color: '#e8b04a' }), 0), a, -103, b)
  return { list: [{ x: 560, y: 408, z: NEAR, height: 372, rise: 150, size: [1600, 900] }], sheet: single }
} }
const oneGame = (plan, view, o = {}) => ({ r2: true, view, k: 8, build: (all) => { gameRoom(all, { plan, ...o }); ground(all) } })
const openAt = (kind, name, h, y = 0) => ({ r2: true, view: { x: 560, y: 420 + y, z: NEAR, height: h }, k: 4, build: (all) => { kind === 'films' ? filmRoom(all, { wide: 900 }) : gameRoom(all, { wide: 900 }); all.scene.add(veil(0.8)); opened3[name](openStage(all.scene, 560, 420, Math.min(h, 300))) } })
export const scenes3 = {
  'game-room': { r2: true, view: VIEW3, k: 6, build: (all) => { gameRoom(all); ground(all) } }, 'game-room-night': { r2: true, night: true, view: VIEW3, k: 6, build: (all) => { gameRoom({ ...all, night: true }); ground(all) } },
  'game-cabinet-options': { r2: true, k: 5, shots: (all) => { const rooms = [1, 0].map((door) => gameRoom(all, { door, plan: door ? undefined : [[[{ n: 15 }], []], [[{ n: 14 }], []], [[{ n: 13 }], []], [[{ lie: 9 }], []]] })); ground(all); return { list: rooms.map((_, i) => ({ ...VIEW3, size: [768, 432], show: () => rooms.forEach((r, j) => { r.visible = i === j }) })), sheet: (pics) => sheet3({ cols: 2, w: 768, h: 432, gap: 20, lines: 2 })(pics, [['A  Bays without doors (chosen)', 'All games are in the view. The four doors with locks stay closed.', 'About 56 games stand on one row.'], ['B  Each bay has a door', 'An open door lies flat on the bay beside it, so half of the games are hidden.', 'It is nearer to a real locker, but it needs one more press for each bay.']]) } } },
  'game-shelf-close': oneGame(undefined, { x: 232, y: 560, height: 236 }), 'lever-games-close': oneGame(undefined, { x: 1010, y: 560, height: 262, z: -10 }),
  'shelf-standing-and-lying-games': oneGame([[[{ n: 15 }], [{ lie: 12 }]], [[{ lie: 11 }], [{ n: 13 }]], [[{ n: 14 }], [{ lie: 8 }]], [[{ lie: 6 }], [{ n: 10 }]]], { x: 492, y: 452, height: 500 }),
  'shelf-standing-and-lying-books': { r2: true, k: 7, view: { x: 492, y: 380, height: 590 }, build: (all) => { bookRoom3(all, { plan: [[{ n: 5 }, { lie: 6 }], [{ lie: 5 }, { n: 5 }], [{ n: 13 }], [{ n: 3 }, { lie: 5 }]] }); ground(all) } },
  'way-books-films': between('books', 'films'), 'way-books-films-night': between('books', 'films', true), 'way-films-games': between('films', 'games'),
  'projector-close': { r2: true, k: 9, view: { x: PITCH3 - EXT / 2 - 8, y: 430, height: 470, z: -60 }, build: (all) => { way(all, 'books', 'films') } },
  'way-books-films-strip': { r2: true, k: 4, shots: (all) => { way(all, 'books', 'films'); const xs = [0, 0.25, 0.5, 0.75, 1].map((t) => 684.5 + PITCH3 * t); return { list: xs.map((x) => ({ ...VIEW3, x, size: [800, 450] })), sheet: (pics) => { const c = document.createElement('canvas'); c.width = 3200; c.height = 2160; c.style.width = '1600px'; const x = c.getContext('2d'); x.scale(2, 2); P.paper(x, 1600, 1080, '#f1e7cf', 7); const words = ['1  At rest in the book room', '2  A quarter of the way', '3  The middle', '4  Three quarters', '5  At rest in the film room']; pics.forEach((p, i) => { const X = 20 + (i % 3) * 527 + (i > 2 ? 263 : 0); const Y = 18 + Math.floor(i / 3) * 330; x.drawImage(p, X, Y, 506, 285); P.text(x, words[i], X, Y + 303, 18, P.F.old, P.INKS.INK, 'left', 600) }); plan3(x, 20, 724, 1560, xs); return c } } } },
  'game-sizes': sizes, 'crop-tool': cropAt('films', false), 'crop-tool-lying': cropAt('films', true), 'crop-tool-game': cropAt('games', false), 'crop-tool-rest': cropRest, 'first-room-choice': firstRoom, 'rooms-miniature': miniature,
  'game-room-objects': { r2: true, k: 9, shots: (all) => { gameRoom(all, { wide: 900 }); ground(all); return { list: [near(1012, 560, 280), near(1335, 350, 190), near(1066, 600, 230), near(1066, 362, 190), near(1219, 740, 260), near(1050, 252, 120, { z: -200 }), near(558, 738, 150), near(1042, 130, 230), near(1180, 350, 700), near(850, 140, 180), near(0, 740, 90, { z: -240 }), near(261, 430, 100)], sheet: sheetOf3({ cols: 4, w: 372, h: 246, lines: 2, head: 'The objects of the games room' }, [['1  Lever of the shelves', 'A clear blue wheel in silver steel with vents,', 'on a red plate. The bead shows the place.'], ['2  Lever of the trolley', 'The same lever at half the size.', ''], ['3  Duster', 'Lime microfiber on a steel handle.', ''], ['4  Door station', 'One press on the bell calls the front desk.', ''], ['5  Lamp', 'Red steel with vents and a silver rim. A clear', 'blue bead is at the end of the cord.'], ['6  Spare shelf label', 'A printed strip in a silver frame, on red steel.', ''], ['7  Friends', 'A notebook in a clear stand.', ''], ['8  "Give away" crate', 'Red steel with vents. The clear blue ring', 'opens the trapdoor below it.'], ['9  Wishlist trolley', 'Steel tube, red steel boards, small wheels.', ''], ['10  Lockers with locks', 'The catalog, a new game, and the light table.', 'A press turns the lock and opens the door.'], ['11  Sign to the next room', 'The same green sign as in all rooms.', ''], ['12  Shelf label', 'A printed strip in a silver frame.', '']]) } } },
  'film-open': openAt('films', 'film', 336, -6), 'series-open': openAt('films', 'seriesOpen', 336), 'series-long': openAt('films', 'seriesLong', 440), 'series-short': openAt('films', 'seriesShort', 310),
  'game-open-disc': openAt('games', 'disc', 262), 'game-open-handheld': openAt('games', 'hand', 232), 'game-open-cartridge': openAt('games', 'cart', 278, -6), 'game-digital': openAt('games', 'digital', 222),
  'film-room': roomPicture(), 'film-room-night': roomPicture(true),
  'wallpaper-options': { r2: true, k: 3, shots: (all) => {
    const ids = Object.keys(PAPERS); const rooms = ids.map((paper) => filmRoom(all, { paper, wide: 500 })); ground(all); const show = (i) => () => rooms.forEach((r, j) => { r.visible = i === j })
    const words = { arches: ['Pale wall, dark cabinet: the largest difference in value.', 'The repeat is 360 mm, and its tones are at most 10% apart.'], ogee: ['Good difference in color, but dark on dark in the corners.', 'It is also near the green of the book room.'], discs: ['Warm and typical, but close to the color of walnut.', 'The cabinet and the brass lose their edges.'] }
    const pics = ids.map((_, i) => ({ ...VIEW3, size: [720, 405], show: show(i) })); const wall = ids.map((_, i) => ({ x: 240, y: 760, height: 330, size: [720, 180], show: show(i) }))
    return { list: [...pics, ...wall], sheet: (all6) => { const c = document.createElement('canvas'); c.width = 3200; c.height = 1130; c.style.width = '1600px'; const x = c.getContext('2d'); x.scale(2, 2); P.paper(x, 1600, 565, '#f1e7cf', 7); ids.forEach((id, i) => { const X = 20 + i * 527; if (id === CHOSEN) P.rect(x, X - 8, 12, 522, 540, '#1f4a3b'); const ink = id === CHOSEN ? '#fbf3dc' : P.INKS.INK; x.drawImage(all6[i], X, 20, 506, 285); x.drawImage(all6[i + 3], X, 313, 506, 126); P.text(x, PAPERS[id].name + (id === CHOSEN ? '   (chosen)' : ''), X, 464, 22, P.F.old, ink, 'left', 600); words[id].forEach((t, j) => P.text(x, t, X, 494 + j * 22, 16.5, P.F.old, ink)) }); return c } }
  } },
  'film-cabinet': one(false, FULL, { x: 492, y: 425, height: 556 }),
  'film-cans-close': one(false, [[{ n: 6 }, '|', { n: 6 }, '|', { n: 6 }], ...FULL.slice(1)], { x: 196, y: 540, height: 214 }, {}),
  'shelf-standing-and-lying-films': one(false, [[{ n: 6 }, '|', { lie: 8 }, '|', { n: 3, free: 18 }], [{ lie: 8 }, '|', { n: 5, free: 12 }, '|', { n: 4 }], [{ n: 6 }, '|', { show: 1 }, '|', { lie: 7 }], [{ n: 8 }, '|', { lie: 5 }]], { x: 492, y: 452, height: 500 }),
  'lever-films-close': one(false, undefined, { x: 1010, y: 560, height: 262, z: -10 }),
  'film-room-objects': { r2: true, k: 9, shots: (all) => { filmRoom(all, { wide: 900 }); ground(all); return { list: [near(1010, 560, 270), near(1335, 350, 190), near(1062, 620, 200), near(1068, 360, 190), near(1219, 722, 150), near(1042, 252, 120, { z: -200 }), near(570, 742, 110), near(1042, 130, 230), near(1180, 350, 700), near(370, 150, 150), near(1396, 740, 90, { z: -240 }), near(261, 430, 100)], sheet: sheetOf3({ cols: 4, w: 372, h: 246, lines: 2, head: 'The objects of the film room' }, [
    ['1  Lever of the shelves', 'A loop of film on a petrol plate. The orange', 'crank moves the shelves up and down.'], ['2  Lever of the trolley', 'The same lever at half the size.', ''], ['3  Duster', 'An orange handle, dark feathers, a pale wall.', ''], ['4  Phone to the front desk', 'It replaces the bell of the book room.', ''], ['5  Lamp', 'Orange enamel. An orange drop at the end', 'of the cord shows where to pull.'], ['6  Spare shelf label', 'Orange embossed tape on an ivory plate.', ''], ['7  Friends', 'A list finder of the 1960s. Move the', 'slider to a letter, and press the lid.'], ['8  "Give away" crate', 'Ivory paint. The brass ring opens the', 'trapdoor below it.'], ['9  Wishlist trolley', 'Walnut and brass, with an orange grip.', ''], ['10  Card catalog', 'Pale drawers. The orange one adds a film.', ''], ['11  Sign to the next room', 'In the corner of the wall, inside the view.', ''], ['12  Shelf label', 'Embossed tape in a holder of chrome.', '']]) } } },
  'film-room-interactive': { r2: true, k: 5, shots: (all) => { const g = filmRoom(all); ground(all); const cam = all.camera; return { list: [{ ...VIEW3, size: [1600, 900] }], sheet: ([c]) => { cam.updateMatrixWorld(); g.updateMatrixWorld(true); const px = (x0, y0, x1, y1) => [(x0 - 684.5 + 705.5) / 1411, (794 - y1) / 794, (x1 + 21) / 1411, (794 - y0) / 794]; return interactive(c, g, cam, { drawers: px(40, 105, 490, 192), names: px(202, 436, 324, 458), trolley: px(1172, 640, 1266, 702), crate: px(972, 26, 1128, 228), duster: px(1030, 525, 1098, 708), phone: px(1000, 292, 1112, 430), lever: px(980, 430, 1062, 684), cartLever: px(1324, 254, 1370, 450), spare: px(975, 246, 1072, 274), cord: px(1228, 684, 1258, 712) }, [['lever', 'Lever of the shelves'], ['cartLever', 'Lever of the trolley'], ['duster', 'Duster'], ['phone', 'Phone to the front desk'], ['cord', 'Cord of the lamp'], ['spare', 'Spare shelf label'], ['friends', 'Friends'], ['crate', '"Give away" crate and its ring'], ['trolley', 'Wishlist trolley'], ['drawers', 'Card catalog, "+ New film"'], ['signLeft', 'Sign to the books'], ['signRight', 'Sign to the games'], ['names', 'Shelf labels']]) } } } },
}
void IN
export { CHOSEN, PAPERS }
setScreen(screen3)
export const scenes6 = make6({ books: (all) => bookRoom3(all, { signs: [null, null] }), dark: (all) => { bookRoom3(all, { signs: [null, null] }); all.scene.add(veil(0.86)) }, ground })
Object.assign(scenes3, make3b({ filmRoom, gameRoom, bookRoom3, way, ground, single, oakTop, sheet3 }))
