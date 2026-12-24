/* global document */
// Sketch code, not product code. Round 4: the shelves of the games room, its wall, its lamp, its friends, and items that are face-out: /sketches/index.html?scene=4/games-shelves-a
import { Box3, PlaneGeometry, Vector3 } from 'three'
import * as P from './paint.js'
import { Group, card, gloss, put, range, slab, soft, steel, tube } from './kit3.js'
import { M, ROOMS, boardY, floorOf, veil } from './rooms.js'
import { BAYS, VIEW3, boardAt, corner3, rug3 } from './rooms3.js'
import { bare, bookRoom3, filmRoom, oakTop, sheet3 } from './scenes3.js'
import { F, cartLever3, crate3, duster3, name3, phone3, spare3, trolley3 } from './objects3.js'
import { case3 } from './games3.js'
import { can3, fin, rack } from './cans3.js'
import { GROOVE } from './groove3.js'
import { show } from './cans.js'
import { travelCase } from './series3.js'
import { NEAR, openStage } from './open.js'
import { cabinet4 } from './steel4.js'
import { strip3 } from './steel3.js'
import { lamp4 } from './lamp4.js'
import { WALLS, wall4 } from './wall4.js'
import { NAMES, caseAtRest, console4, friends4, memory, pad4 } from './friends4.js'
import { CONCEPTS, FACED, LID, shelves4 } from './shelves4.js'
import { bookOut, canOut, seriesOut } from './face4.js'
import { S, book, matter, mesh, row, solid } from './things.js'

export const CHOSEN = 'block'
const BEST = 'a'
const INK = P.INKS.INK
const words = (x, t, a, b, size = 18, o = {}) => P.text(x, t, a, b, size, P.F.old, o.ink ?? INK, o.to ?? 'left', o.w ?? 600)
const para = (x, t, a, b, width, size = 17, max = 6, o = {}) => { const q = P.words(x, t, width, size, P.F.old, { upper: false, max, weight: 500, spacing: 0 }); q.lines.forEach((l, i) => words(x, l, a, b + i * size * 1.22, q.size, { w: 500, ink: '#5a4630', ...o })) }
const page = (h, places, draw) => (pics) => { const c = document.createElement('canvas'); c.width = 3200; c.height = h * 2; c.style.width = '1600px'; const x = c.getContext('2d'); x.scale(2, 2); P.paper(x, 1600, h, '#f1e7cf', 7); pics.forEach((p, i) => { const [a, b, w, hh] = places[i]; x.drawImage(p, a, b, w, hh) }); draw?.(x); return c }
const single = (pics) => { pics[0].style.width = '1600px'; return pics[0] }
const ground = (all) => all.scene.add(floorOf(0, 9000))
/** The two red cabinets. Their four doors keep the functions of the room. */
function cabinets(extra) { const g = new Group(); const text = [['Catalog A – M', 'Catalog N – Z'], ['+ New game', 'Light table']]; [52, 492].forEach((x, n) => put(g, cabinet4(440 / 1190, (d, i, w) => { const t = text[n][i]; put(d, strip3(t, 108, 16, 13.4, t[0] === '+' ? '#5fd6e0' : undefined), w / 2 - 54, 13, 0.6) }), x, F, 62)); void extra; return g }
/** The sign to the film room. It is on the box below the ceiling, or on the upper board of the wall unit. */
function signAt(concept) { const b = concept === 'b'; const s = corner3(0, 'Films', -1); s.position.set(b ? 22 : 16, (b ? 749 : 780) - 731, (b ? -75 : -76) + 262 - 4); return s }
/** The complete games room with one concept of the shelves. */
export function room4(all, { concept = BEST, wall = CHOSEN, night = false, plan, moments, first, wide = 0, things = true } = {}) {
  S.night = night; const g = new Group(); const press = {}; const shelf = shelves4(concept, { wall, plan, moments, first, night })
  g.add(wall4(wall, -300 - wide, 1700 + wide), cabinets(), shelf); const rug = rug3(150, 850); rug.position.z = 62; g.add(rug)
  if (things) { Object.assign(press, { cartLever: cartLever3('games', 1316), duster: duster3('games', all.motor, 1096, 700), phone: phone3('games', 1060, 272), spare: spare3('games', 1049, 232), crate: crate3('games', bare(() => range(5, 204, (i) => case3(i)))), trolley: trolley3('games', bare(() => [range(9, 90, (i) => case3(i)), range(8, 101, (i) => case3(i))])), friends: friends4(367, LID, 16), sign: signAt(concept) }); g.add(...Object.values(press)) }
  const l = lamp4(all.motor, night); g.add(l.group); g.userData = { press, lamp: l, shelf }; all.scene.add(g); return g
}
const roomOf = (o, k = 6) => ({ r2: true, night: Boolean(o.night), k, view: VIEW3, build: (all) => { room4(all, o); ground(all) } })
/** Shows one of many groups at a time. */
const only = (list, i) => () => list.forEach((q, j) => { q.visible = i === j })

/** The view from the side: what is hidden, and where the rows go. */
function section(x, X, Y, w, h, key) {
  const c = CONCEPTS[key]; const s = h / 1010; const q = (z) => X + (z + 300) * s; const v = (y) => Y + h - (y + 20) * s; const r = (z0, z1, y0, y1, color) => { x.fillStyle = color; x.fillRect(q(z0), v(y1), (z1 - z0) * s, (y1 - y0) * s) }
  x.save(); x.beginPath(); x.rect(X, Y, w, h); x.clip(); P.rect(x, X, Y, w, h, '#e6dabd'); r(-300, 200, -20, F, '#8a6a48'); r(-300, -262, F, 990, '#2d6166')
  const rows = (b, z0, z1, color) => { for (let i = -3; i < 6; i++) { const y = c.base + i * c.pitch + 70; const seen = y > 280 && y < 760; x.globalAlpha = seen ? 1 : 0.38; r(z0, z1, y - 14, y, color); r(z0 + 12, z1 - 4, y, y + 170, '#a9713a'); if (key === 'a') r(z0, z1, y + 199, y + 208, color) } x.globalAlpha = 1 }
  if (key === 'b') { rows(0, -250, -90, '#1e1b1a'); r(-86, -76, F, 304, '#000'); r(-86, -76, 747, 990, '#000'); r(-86, -64, 776, 788, '#000') } else { rows(0, -232, -80, key === 'a' ? '#1e1b1a' : key === 'c' ? '#fffdf4' : '#a3091c'); if (key === 'a') r(-258, -250, 40, 990, '#555'); if (key === 'c') r(-252, -238, 40, 990, '#d0a566'); if (key === 'd') { r(-240, -234, 40, 990, '#9aa2a6'); r(-90, -84, 40, 990, '#9aa2a6') } r(-84, -74, F, LID, '#2d6166'); r(-84, -74, 776, 990, '#2d6166') }
  r(-68, 62, F + 72, LID, '#a3091c'); r(54, 62, F, F + 72, '#aeb5b8'); r(-68, -60, F, F + 72, '#aeb5b8')
  x.strokeStyle = '#8f3324'; x.fillStyle = '#8f3324'; x.lineWidth = 2; for (const [a, b] of [[470, 560], [640, 730]]) { x.beginPath(); x.moveTo(q(-20) + 14, v(a)); x.lineTo(q(-20) + 14, v(b)); x.stroke(); P.poly(x, [[q(-20) + 9, v(b)], [q(-20) + 14, v(b) - 9], [q(-20) + 19, v(b)]], '#8f3324') } x.restore()
  x.strokeStyle = INK; x.lineWidth = 0.8; x.strokeRect(X, Y, w, h)
}
const MOMENTS = [0, 0.3, 0.68, 1]
const SCROLL = {
  a: ['The boxes hang on two chains. They come up from behind the red cabinets and go into the box below the ceiling.', 'Six boxes in the view: four at rest, two that come in.'],
  b: ['The boards hang on belts at the sides. The frame hides the row that comes and the row that goes.', 'Only the two windows change. The frame stays still.'],
  c: ['The slats are one endless belt. It turns over a roller behind the cabinets and one below the ceiling. The shelves are hooked into it.', 'The complete wall between the silver guides changes.'],
  d: ['Ladders and trays are one rigid rack. It slides through a slot in the floor and one in the ceiling.', 'One body moves. The wall is seen through it.'],
}
const scrollOf = (key) => ({ r2: true, night: false, k: 5, shots: (all) => { const r = room4(all, { concept: key, moments: MOMENTS }); ground(all); const { set } = r.userData.shelf.userData; const w = 330; const h = 486; return { list: MOMENTS.map((_, i) => ({ x: 790, y: 397, height: 794, size: [w, h], ratio: 3, show: () => set(i) })), sheet: page(622, MOMENTS.map((_, i) => [14 + i * 342, 52, w, h]), (x) => {
  words(x, `${CONCEPTS[key].name}: one row up`, 14, 28, 24); section(x, 1386, 52, 200, h, key); MOMENTS.forEach((t, i) => words(x, ['1  At rest: 4 / 53', '2  The key is down: the rows go up', '3  The next row comes, as a whole', '4  At rest: 5 / 53'][i], 14 + i * 342, 558, 18)); words(x, 'From the side: pale = hidden', 1386, 558, 16); para(x, SCROLL[key].join(' '), 14, 588, 1560, 18, 2) }) } } })
/** The object in front of a dark room, on an oak table. */
const table = (all, height, w = 1500) => { all.scene.add(veil(0.86)); const g = openStage(all.scene, 560, 420, height); put(g, mesh(new PlaneGeometry(2600, 1600), matter({ color: '#2d6166', own: true, shelf: false, surface: 'paint', rough: 0.9 })), 0, 200, -330); if (w) g.add(oakTop(w, 420, -120)); return g }
const near = { shelf: false, own: true }
/** The drawer of cards in front of the reader: twelve names, a blank card, and tabs with letters. */
function cardCase(g, x, y, z, { gone = -1, count = 12 } = {}) {
  const dark = gloss('#24282b', near); const w = 292; put(g, slab(w, 214, 14, dark, 3, { bevel: 1 }), x, y, z); put(g, solid(w - 10, 18, 0.6, gloss('#a3091c', { metal: 0.4, coat: 1, ...near }), 0), x + 5, y + 191, z + 0.5); put(g, card(120, 15, (c, a, b) => P.text(c, 'Friends', 3, b / 2 + 0.6, 13, 'Avenir Next', '#fff', 'left', 700), { t: 0.1, k: 12, ...near }), x + 12, y + 192.4, z + 0.8); g.children.at(-1).material.transparent = true
  for (let i = 0; i < 12; i++) { const [c, r] = [i % 4, Math.floor(i / 4)]; const [a, b] = [x + 12 + c * 68, y + 138 - r * 50]; put(g, solid(64, 46, 0.4, soft({ color: '#0f1214', rough: 1, own: true }), 0), a - 1, b - 1, z + 0.6); if (i !== gone && i < count) put(g, memory(NAMES[i], i, near), a, b, z + 6.4) }
  const bl = put(g, memory(undefined, 0, near), x + w - 8, y + 84, z - 5, 0.03); void bl; ['A – F', 'G – M', 'N – S', 'T – Z'].forEach((t, i) => put(g, card(60, 20, (c, a, b) => { P.rect(c, 0, 0, a, b, i ? '#d9d3c2' : '#17a9b8'); P.text(c, t, a / 2, 8.4, 11.5, 'Avenir Next', i ? '#16262a' : '#ffffff', 'center', 700) }, { r: 3, t: 1.6, k: 12, ...near }), x + 14 + i * 68, y + 208, z - 6))
}
const switches = (g, x, y, z) => { const m = gloss('#c6cbcd', near); put(g, slab(150, 92, 4, m, 3, { bevel: 0.8 }), x, y, z); put(g, card(142, 15, (c, a, b) => { P.rect(c, 0, 0, a, b, '#c6cbcd'); P.text(c, 'What friends see', 2, b / 2 + 0.4, 11.5, 'Avenir Next', '#1d2124', 'left', 700) }, { t: 0.2, k: 12, ...near }), x + 5, y + 74, z + 0.3); ['Ratings', 'Dates', 'Reviews', 'Wishlist'].forEach((t, i) => { const b = y + 58 - i * 17; const on = i !== 2; put(g, slab(24, 10, 1, gloss('#24282b', near), 4.9), x + 8, b, z + 0.8); put(g, slab(10, 8, 5, gloss(on ? '#17a9b8' : '#8b9296', near), 3.9, { bevel: 1 }), x + (on ? 21 : 9), b + 1, z + 5); put(g, card(96, 12, (c, a, h) => { P.rect(c, 0, 0, a, h, '#c6cbcd'); P.text(c, t, 2, h / 2 + 0.4, 10.5, 'Avenir Next', '#1d2124', 'left', 600) }, { t: 0.2, k: 12, ...near }), x + 40, b - 1, z + 0.3) }) }
const bigConsole = (g, x, y, z, s, o = {}) => { const c = console4({ o: near, ...o }); c.scale.setScalar(s); put(g, c, x, y, z); return c }
const caseCard = (all) => { const g = table(all, 330); cardCase(g, -330, -119, -40, { gone: 7 }); bigConsole(g, 16, -119, -20, 1.75); for (const [i, x] of [[1, 30], [2, 176]]) { const p = pad4(i, near); p.scale.setScalar(1.45); put(g, p, x, -119, 104) }
  for (const [a, b] of [[64, 56], [184, 214]]) g.add(tube([[a - 8, -101, -18], [a - 14, -110, 10], [b + 20, -116, 26], [b + 4, -112, 46], [b, -108, 56]], 2, gloss('#24282b', near), 14))
  put(g, memory('Mira', 7, near), 168, 62, 60, -0.06).scale.setScalar(1.35); const f = new Group(); put(g, f, 116, -52, -140); f.rotation.x = -0.08; put(f, slab(158, 122, 3, gloss('#a3091c', { metal: 0.4, coat: 1, ...near }), 1, { bevel: 0.6 }), -4, -26, -4); switches(f, 0, 0, 0); return g }
const album = (all, g) => { const dark = gloss('#24282b', near); put(g, slab(196, 210, 10, dark, 8, { bevel: 2 }), -330, -112, -40); put(g, slab(196, 210, 10, dark, 8, { bevel: 2 }), -130, -112, -40); for (const p of [0, 1]) for (let i = 0; i < 6; i++) { const [a, b] = [-320 + p * 200 + (i % 2) * 90, 36 - Math.floor(i / 2) * 66]; put(g, slab(80, 58, 1, soft({ color: '#3a4146', surface: 'cloth', rough: 1, own: true }), 3), a, b - 4, -39); const q = put(g, memory(NAMES[p * 6 + i], p * 6 + i, near), a + 7, b + 4, -32); q.scale.setScalar(1.06) } bigConsole(g, 96, -119, -20, 1.5); void all }
const VB = { x: 560, y: 420, z: NEAR }

/** Faces and spines on the shelves of the other two rooms. */
const FILM_FACED = (g) => {
  let next = 0; const put1 = (b, y, list) => { let x = b.left + 1; for (const p of list) { if (p === '|') { put(g, fin(), x, y, -8); x += 3.4 } else if (p.out !== undefined) { const c = canOut(p.out); put(g, c, x + 3, y, -46); x += c.userData.w + 5 } else if (p.show !== undefined) { const c = p.face ? seriesOut(show(p.show)) : travelCase(show(p.show)); put(g, c, x, y, 2); x += c.userData.w + 3 } else { const cans = range(p.n, next, (i) => can3(i)); next += p.n; const w = cans.reduce((a, c) => a + c.userData.w + 0.6, 0); const to = Math.min(b.right - 1, x + w + 4); rack(g, cans, x, to, y - GROOVE.deep); x = to } } }
  const [a, b] = BAYS; const Y = boardAt(0); put1(a, Y, [{ n: 4 }, '|', { out: 6 }, '|', { n: 5 }]); put1(b, Y, [{ show: 1, face: true }, { show: 4 }, '|', { n: 5 }]); put1(a, boardAt(1), [{ n: 6 }, '|', { n: 6 }]); put1(b, boardAt(1), [{ n: 6 }, '|', { n: 6 }]); [['Rainy Sundays', a, Y], ['Watched with Mira', b, Y]].forEach(([t, q, y]) => g.add(name3('films', (q.left + q.right) / 2 - 56, y - 17.4, t)))
}
const BOOK_FACED = (g) => { const { bays } = ROOMS.books; const Y = boardY('books', 0); const [a, b] = bays; const line = (bay, y, list, from) => { let i = from; let x = bay.left + 1; for (const [k, p] of list.entries()) { if (p.out) { const o = bookOut(...p.out); put(g, o, x + 2, y, -8); x += o.userData.w + 6 } else { x = row(g, range(p.n, i, book), x, bay.right - 1, y, { lean: k === list.length - 1 }); i += p.n } } }
  line(a, Y, [{ n: 4 }, { out: [1, 'Rivers of Slate', 'A. Demir'] }, { n: 4 }], 0); line(b, Y, [{ out: [3, 'The Ferryman’s Atlas', 'I. Sorel'] }, { out: [5, 'House of Salt', 'Maren Holt', '#6b2f45'] }, { n: 4 }], 9); line(a, boardY('books', 1), [{ n: 13 }], 20); line(b, boardY('books', 1), [{ n: 12 }], 34) }

export const scenes4 = {
  ...Object.fromEntries(Object.keys(CONCEPTS).flatMap((k) => [[`games-shelves-${k}`, roomOf({ concept: k })], [`games-shelves-${k}-scroll`, scrollOf(k)]])),
  'games-shelves-night': roomOf({ concept: BEST, night: true }),
  'games-shelves-concepts': { r2: true, night: false, k: 5, shots: (all) => { const keys = Object.keys(CONCEPTS); const rooms = keys.map((k) => room4(all, { concept: k })); ground(all); const places = keys.map((_, i) => [14 + (i % 2) * 793, 58 + Math.floor(i / 2) * 516, 779, 438]); return { list: keys.map((_, i) => ({ ...VIEW3, size: [779, 438], show: only(rooms, i) })), sheet: page(1100, places, (x) => { words(x, 'Games shelves: four concepts at one scale', 14, 30, 26); keys.forEach((k, i) => { const [a, b] = places[i]; words(x, CONCEPTS[k].name + (k === BEST ? '  (recommended)' : ''), a, b + 460, 21); para(x, CONCEPTS[k].line, a, b + 483, 779, 17, 1) }) }) } } },
  'games-cabinet-exact': { r2: true, night: false, k: 10, shots: (all) => { const [day, dark] = [false, true].map((n) => { S.night = n; const g = new Group(); g.add(wall4(CHOSEN, -900, 2300)); put(g, cabinet4(0.6), 330, F, 0); const l = lamp4(all.motor, n); l.group.position.x -= 320; g.add(l.group); all.scene.add(g); return g }); S.night = false; ground(all); const v = { x: 687, y: 228, height: 470, rise: 330, size: [1572, 780], night: false }; return { list: [{ ...v, show: only([day, dark], 0) }, { ...v, size: [778, 386], show: only([day, dark], 1), night: true }, { x: 612, y: 330, height: 150, rise: 60, side: -30, size: [778, 386], night: false, show: only([day, dark], 0) }], sheet: page(1290, [[14, 14, 1572, 780], [14, 846, 778, 386], [808, 846, 778, 386]], (x) => { words(x, 'The red cabinet, lamp on. Real size 1190 × 630 × 360 mm. All parts are measured from the photo.', 14, 820, 20); words(x, 'Night', 14, 1258, 20); words(x, 'Folds, vents, and locks, close', 808, 1258, 20) }) } } },
  // The view of the photo, for a comparison with it.
  'cabinet-photo': { r2: true, night: false, k: 10, width: 1600, height: 951, view: { x: 595, y: 300, height: 705 }, build: (all) => { S.night = false; const g = new Group(); g.add(wall4('stripe', -900, 2600)); put(g, cabinet4(1), 0, F, 0); const l = lamp4(all.motor, false); g.add(l.group); all.scene.add(g); all.camera.position.set(595, 900, 4600); all.camera.fov = 9.6; all.camera.updateProjectionMatrix(); all.camera.lookAt(595, 330, 0); ground(all) } },
  'games-wall-options': { r2: true, night: false, k: 4, shots: (all) => { const keys = Object.keys(WALLS); const sets = [false, true].flatMap((n) => keys.map((k) => room4(all, { wall: k, night: n }))); S.night = false; const others = [bookRoom3(all), filmRoom(all)]; ground(all); const every = [...sets, ...others]; const [w, h] = [515, 290]; const [a, b] = [306, 172]
    const places = every.map((_, i) => (i < 3 ? [14 + i * 529, 54, w, h] : i < 5 ? [14 + (i - 3) * 529, 412, w, h] : i < 10 ? [14 + (i - 5) * 316, 800, a, b] : [1072 + (i - 10) * 261, 412, 253, 142])); return { list: every.map((_, i) => ({ ...VIEW3, size: places[i].slice(2), ratio: 3, night: i > 4 && i < 10, show: only(every, i) })), sheet: page(1010, places, (x) => { words(x, 'The painted wall: five ideas with the same shelves', 14, 30, 25); keys.forEach((k, i) => { const [p, q] = places[i]; words(x, WALLS[k].name + (k === CHOSEN ? '  (recommended)' : ''), p, q + h + 18, 20); para(x, WALLS[k].line, p, q + h + 40, w, 16, 1); words(x, `${'ABCDE'[i]}, lamp off`, places[i + 5][0], 990, 17) }); words(x, 'The neighbors: book room and film room', 1072, 572, 18); para(x, 'The user moves from the film room to the games room. The wall must differ from the green paper and from the sand arches.', 1072, 598, 510, 16, 3); words(x, 'At night, the lamp off', 14, 786, 20) }) } } },
  'games-lamp-close': { r2: true, k: 9, shots: (all) => { const rooms = [false, true].map((n) => room4(all, { night: n })); S.night = false; ground(all); const v = { x: 1226, y: 722, height: 250, rise: -36, side: -70, size: [781, 600] }; return { list: [{ ...v, night: false, show: only(rooms, 0) }, { ...v, night: true, show: only(rooms, 1) }], sheet: page(690, [[14, 14, 781, 600], [805, 14, 781, 600]], (x) => { words(x, 'On', 14, 640, 21); words(x, 'Off', 805, 640, 21); para(x, 'Red sheet steel with the vents of the cabinet. Light falls through them. A silver arm holds the lamp at the wall. The ring of the round lock is the end of the cord.', 14, 667, 1560, 17, 1) }) } } },
  'games-friends-console': { r2: true, k: 9, shots: (all) => { bookRoom3(all, { signs: [null, null] }); ground(all); caseCard(all); return { list: [{ ...VB, y: 424, height: 366, rise: 90, size: [1600, 900] }], sheet: single } } },
  'games-friends-options': { r2: true, k: 9, shots: (all) => { bookRoom3(all, { signs: [null, null] }); ground(all); const one = caseCard(all); const two = new Group(); one.parent.add(two); two.position.copy(one.position); two.add(oakTop(1500, 420, -120)); put(two, mesh(new PlaneGeometry(2600, 1600), matter({ color: '#2d6166', own: true, shelf: false, surface: 'paint', rough: 0.9 })), 0, 200, -330); album(all, two); const v = { ...VB, y: 424, height: 366, rise: 90, size: [781, 440] }; return { list: [{ ...v, show: only([one, two], 0) }, { ...v, show: only([one, two], 1) }], sheet: page(560, [[14, 14, 781, 440], [805, 14, 781, 440]], (x) => { words(x, '1  Memory cards in a card case (recommended)', 14, 480, 21); para(x, 'Each friend is a card. Put it into slot two, and the visit starts. The case shows 12 cards at a time.', 14, 506, 770, 17, 2); words(x, '2  A card wallet with pockets', 805, 480, 21); para(x, 'The same cards in a wallet with pages of 12 pockets. You turn pages, as in the address book.', 805, 506, 770, 17, 2) }) } } },
  'face-out-games': { r2: true, night: false, k: 9, view: { x: 700, y: 428, z: -88, height: 300 }, build: (all) => { room4(all, { plan: FACED.map((q, i) => (i === 2 ? [['PlayStation 2', [{ n: 28, on: 'ps2' }]], ['Long winters', [{ n: 6 }, { out: [[4, 'ps2'], [2, 'ps4']] }, { n: 7 }]]] : q)), first: 1 }); ground(all) } },
  'face-out-books': { r2: true, night: false, k: 8, view: { x: 492, y: 560, height: 420 }, build: (all) => { bookRoom3(all, { fill: BOOK_FACED }); ground(all) } },
  'face-out-films': { r2: true, night: false, k: 9, view: { x: 492, y: 556, height: 420 }, build: (all) => { filmRoom(all, { fill: FILM_FACED }); ground(all) } },
  'face-out-room': roomOf({ concept: BEST, plan: FACED }),
}
void [M, sheet3, steel, caseAtRest]
/** Looks for solid things that touch: the parts that move, at five moments, against the parts that stand still. */
const boxes = (o, skip = () => false) => { const list = []; o.updateMatrixWorld(true); o.traverseVisible((q) => { if (q.isMesh && !skip(q)) list.push(new Box3().setFromObject(q)) }); return list }
for (const k of Object.keys(CONCEPTS)) scenes4[`check-${k}`] = { r2: true, k: 3, view: VIEW3, build: (all) => { all.room = room4(all, { concept: k, moments: [0, 0.25, 0.5, 0.75, 1] }); scenes4[`check-${k}`].room = all.room }, check: () => {
  const { shelf, press } = scenes4[`check-${k}`].room.userData; const { set, rows, belt } = shelf.userData; const hits = []; const still = [['house', boxes(shelf.children[0])], ['cabinets', boxes(scenes4[`check-${k}`].room.children[1])], ...Object.entries(press).map(([n, o]) => [n, boxes(o)])]; const size = new Vector3()
  const test = (name, a, b, t) => { let worst = 0; for (const p of a) for (const q of b) { const i = p.clone().intersect(q); if (i.isEmpty()) continue; i.getSize(size); worst = Math.max(worst, Math.min(size.x, size.y, size.z)) } if (worst > 0.3) hits.push([t, name, Number(worst.toFixed(1))]) }
  for (let i = 0; i < 5; i++) { set(i); const moving = [...boxes(rows), ...boxes(belt)]; for (const [n, b] of still) test(n, moving, b, i / 4); test('terminal', moving, boxes(shelf.children.at(-5 + i)), i / 4) }
  const all = still.slice(1); const post = boxes(shelf.children.at(-1)); for (const [n, b] of still) test(`terminal and ${n}`, post, b, 'rest'); for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) test(`${all[i][0]} and ${all[j][0]}`, all[i][1], all[j][1], 'rest'); for (const [n, b] of all) test(`house and ${n}`, still[0][1], b, 'rest'); return hits } }
