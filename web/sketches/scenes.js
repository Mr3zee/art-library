/* global document */
// Sketch code, not product code. The list of the pictures.
import { Mesh, MeshBasicMaterial, PlaneGeometry, AdditiveBlending } from 'three'
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import * as P from './paint.js'
import { NEAR, openStage, opened } from './open.js'
import { M, PITCH, ROOMS, boardY, buildScene, curtain, floorOf, pilaster, projector, shelfLabel, television, veil } from './rooms.js'
import { S, archiveBox, book, boxSet, cartridge, filmCan, filmCase, filmTape, game, gameBox, gameCase, mesh, row, seasonRun, texture } from './things.js'

const range = (n, from, make) => Array.from({ length: n }, (_, i) => make(from + i))
/** Fills the boards of a cabinet. `make` gets the number of the board from the upper left one. */
function fill(g, kind, make, names = []) {
  const { bays } = ROOMS[kind]
  for (let r = 0; r < 2; r++) for (const [b, bay] of bays.entries()) {
    const n = r * 2 + b; const y = boardY(kind, r); const got = make(n, bay, y, g)
    if (Array.isArray(got)) row(g, got, bay.left + 0.5, bay.right - 0.5, y)
    if (names[n]) g.add(shelfLabel((bay.left + bay.right) / 2 - 52, y - 18, names[n]))
  }
  return g
}
const FILM_NAMES = ['Rainy Sundays', 'Old and loud', 'Watched with Mira', 'Night shift']
const GAME_NAMES = ['Long winters', 'Couch, two players', 'Finished', 'Some day']
const BOOK_NAMES = ['By the window', 'Novels', 'The long shelf', 'Mixed']
const fillers = {
  filmA: (n) => (n === 2 ? [...range(7, 60, filmCase), boxSet(0), ...range(5, 70, filmCase), boxSet(1), ...range(9, 76, filmCase)] : range(29 - (n === 3 ? 9 : 0), n * 31, filmCase)),
  filmB: (n) => range(n === 3 ? 13 : 17, n * 17, filmTape),
  filmC: (n, bay, y, g) => cans(n, bay, y, g),
  seriesA: (n) => range(8, n * 5, boxSet),
  seriesB: (n) => [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => seasonRun(i + n * 3)),
  seriesC: (n) => range(8, n * 3, archiveBox),
  gameA: (n) => range(n === 3 ? 12 : 18, n * 13, gameBox),
  gameB: (n) => range(30, n * 30, gameCase),
  gameC: (n, bay, y, g) => pigeon(n, bay, y, g),
  books: (n) => range(n === 1 ? 11 : 16, n * 14, book),
}
/** Each can lies in its own slot of a rack of brass wire. */
function cans(n, bay, y, g, count = 9) {
  const b = new SolidBuilder(); const step = 21.4
  for (let c = 0; c < 2; c++) {
    const left = bay.left + 14 + c * 214
    for (const x of [left + 6, left + 172]) b.block({ x, y, z: -8, width: 3, height: 201, depth: 3, bevel: 1, grain: 'y', seed: 3 })
    for (let i = 0; i < count; i++) { for (const x of [left + 6, left + 172]) b.block({ x: x - (x > left + 50 ? 9 : 0), y: y + 2 + i * step, z: -8, width: 12, height: 1.6, depth: 3, bevel: 0.6, grain: 'x', seed: 4 }); if (n === 3 && c === 1 && i > 4) continue; const can = filmCan(n * 18 + c * 9 + i); can.position.set(left + 1.5, y + 3.7 + i * step, -10); g.add(can) }
  }
  g.add(mesh(b.build(), M.materials.brass))
}
/** The pigeonholes of the cartridges. */
function pigeon(n, bay, y, g) {
  const w = new SolidBuilder(); const cols = 4; const pw = 440 / cols; const rows = 11; const step = 22.3
  for (let c = 0; c <= cols; c++) w.block({ x: bay.left + c * (pw - 1.1), y, z: -12, width: 4, height: 249, depth: 3, bevel: 1, grain: 'y', seed: c })
  for (let c = 0; c <= cols; c++) w.block({ x: bay.left + c * (pw - 1.1), y, z: -120, width: 4, height: 249, depth: 108, bevel: 0.5, grain: 'z', seed: c, tint: 0.8 })
  for (let r = 1; r <= rows; r++) w.block({ x: bay.left, y: y + r * step - 1.8, z: -120, width: 440, height: 1.6, depth: 111, bevel: 0.5, grain: 'x', seed: r + 9 })
  g.add(mesh(w.build(), M.styles.games.wood))
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) { const i = n * 44 + c * rows + r; if (i % 17 === 9) continue; const it = cartridge(i); it.position.set(bay.left + 5 + c * (pw - 1.1), y + r * step + 0.3, -13 + (i % 5)); g.add(it) }
}
const shelf = (kind, filler, names) => ({ view: { x: 505, y: { films: 478, games: 470 }[kind], height: 372 }, build: ({ scene, motor }) => { const g = buildScene(kind, { motor }); fill(g, kind, fillers[filler], names); scene.add(g, floorOf(0, 4000)) } })
const close = (kind, filler, x, h = 226, y) => ({ view: { x, y: y ?? boardY(kind, 0) + (h * 0.5 - 26), height: h }, build: ({ scene, motor }) => { const g = buildScene(kind, { motor }); fill(g, kind, fillers[filler], kind === 'films' ? FILM_NAMES : GAME_NAMES); scene.add(g) } })
const open = (kind, filler, what, h = 262) => ({ view: { x: 560, y: 420, z: NEAR, height: h }, k: 4, build: ({ scene, motor }) => { const g = buildScene(kind, { motor }); fill(g, kind, fillers[filler]); scene.add(g, veil()); opened[what](openStage(scene, 560, 420, h)) } })

const bare = (make) => () => { S.bare = true; const items = make(); S.bare = false; return items }
export const cartFilms = bare(() => [[...range(5, 90, filmCase), boxSet(5)], range(10, 100, filmCase)])
const cartGames = bare(() => [range(4, 41, gameBox), range(4, 47, gameBox)])
const cartBooks = bare(() => [range(4, 30, book), range(3, 36, book)])
/** Each room has the wishes of its own kind. */
const cartOf = (kind) => ({ books: cartBooks, films: cartFilms, games: cartGames })[kind]()
const cartMixed = bare(() => [[book(30), filmCase(91), filmCase(92), gameBox(41), book(33)], [filmCase(95), gameBox(43), book(34), filmCase(97), boxSet(4)]])
const whole = (kind, filler, names, night) => ({ night, build: ({ scene, motor }) => { const g = buildScene(kind, { motor, night, sign: true, cartItems: cartOf(kind) }); fill(g, kind, fillers[filler], names); scene.add(g, floorOf(0, 4000)) } })

/** Three rooms beside each other. */
function house({ scene, motor }, night, rooms = ['books', 'films', 'games']) {
  rooms.forEach((kind, i) => {
    const x = i * PITCH; const from = i ? -350 : -2600; const to = i < rooms.length - 1 ? PITCH - 350 : 4600
    const g = buildScene(kind, { motor, x, night, from, to, sign: true, cartItems: cartOf(kind), keep: ['duster', 'lever', 'crate', 'cartLever', ...(i === 0 ? ['bell'] : [])] })
    fill(g, kind, fillers[{ books: 'books', films: 'filmA', games: 'gameA' }[kind]], { books: BOOK_NAMES, films: FILM_NAMES, games: GAME_NAMES }[kind])
    if (kind === 'films') g.add(projector(-128), curtain(1372, 118))
    if (kind === 'games') g.add(television(-136, night, (x2, w, h) => { const f = game(12); P.art(x2, w, h, f.seed, P.PALETTES[9], 14) }))
    scene.add(g)
  })
  const at = (i) => i * PITCH - 350
  if (rooms.length > 1) scene.add(pilaster(at(1), [['Films', 1], ['Books', -1]]))
  if (rooms.length > 2) scene.add(pilaster(at(2), [['Games', 1], ['Films', -1]]))
  scene.add(floorOf(-2600, PITCH * 3 + 2600))
}
const PLAN = 470
/** A plan on paper below the picture. */
const plan = (title, draw) => (body) => {
  const c = document.createElement('canvas'); c.width = 3200; c.height = PLAN * 2; c.style.width = '1600px'; const x = c.getContext('2d'); x.scale(2, 2)
  P.paper(x, 1600, PLAN, '#efe3c6', 7); P.text(x, title, 40, 40, 27, P.F.old, P.INKS.INK, 'left', 600); draw(x); body.append(c)
}
const COLORS = { books: '#5b6a58', films: '#6b3230', games: '#a08045' }
function planRoom(x, a, b, w, h, kind, name) { x.fillStyle = `${COLORS[kind]}38`; x.fillRect(a, b, w, h); x.strokeStyle = P.INKS.INK; x.lineWidth = 5; x.beginPath(); x.moveTo(a, b); x.lineTo(a + w, b); x.stroke(); thing(x, a + w * 0.08, b + 5, w * 0.5, 34, name, '#c79d6b') }
function thing(x, a, b, w, h, t, color = '#dcc59a', size = 15) { x.fillStyle = color; x.fillRect(a, b, w, h); x.strokeStyle = P.INKS.INK; x.lineWidth = 1.4; x.strokeRect(a, b, w, h); P.text(x, t, a + w / 2, b + h / 2 + 1, size, P.F.type, P.INKS.INK, 'center') }
const say = (x, t, a, b, size = 18, align = 'left') => P.text(x, t, a, b, size, P.F.old, P.INKS.INK, align)
function arrow(x, a, b, c, d) { x.strokeStyle = P.INKS.RED; x.fillStyle = P.INKS.RED; x.lineWidth = 3; x.setLineDash([9, 6]); x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke(); x.setLineDash([]); const t = Math.atan2(d - b, c - a); P.poly(x, [[c + Math.cos(t) * 13, d + Math.sin(t) * 13], [c + Math.cos(t + 2) * 9, d + Math.sin(t + 2) * 9], [c + Math.cos(t - 2) * 9, d + Math.sin(t - 2) * 9]], P.INKS.RED) }
const eyeAt = (x, a, b) => { P.poly(x, [[a, b], [a - 70, b - 62], [a + 70, b - 62]], 'rgba(152,42,35,.14)'); P.disc(x, a, b, 7, P.INKS.RED); say(x, 'you', a, b + 18, 15, 'center') }
const TOP = 900 - PLAN
const wide = (extra) => ({ height: TOP, ...extra })

export const scenes = {
  'film-a-shelf': shelf('films', 'filmA', FILM_NAMES), 'film-a-close': close('films', 'filmA', 164), 'film-a-open': open('films', 'filmA', 'filmCase'),
  'film-b-shelf': shelf('films', 'filmB', FILM_NAMES), 'film-b-close': close('films', 'filmB', 200), 'film-b-open': open('films', 'filmB', 'filmTape'),
  'film-c-shelf': shelf('films', 'filmC', FILM_NAMES), 'film-c-close': close('films', 'filmC', 262), 'film-c-open': open('films', 'filmC', 'filmCan', 240),
  'series-a-shelf': shelf('films', 'seriesA', FILM_NAMES), 'series-a-close': close('films', 'seriesA', 218), 'series-a-open': open('films', 'seriesA', 'boxSet', 250),
  'series-b-shelf': shelf('films', 'seriesB', FILM_NAMES), 'series-b-close': close('films', 'seriesB', 180), 'series-b-open': open('films', 'seriesB', 'seasonRun'),
  'series-c-shelf': shelf('films', 'seriesC', FILM_NAMES), 'series-c-close': close('films', 'seriesC', 210), 'series-c-open': open('films', 'seriesC', 'archiveBox', 256),
  'game-a-shelf': shelf('games', 'gameA', GAME_NAMES), 'game-a-close': close('games', 'gameA', 190, 268), 'game-a-open': open('games', 'gameA', 'gameBox', 306),
  'game-b-shelf': shelf('games', 'gameB', GAME_NAMES), 'game-b-close': close('games', 'gameB', 160), 'game-b-open': open('games', 'gameB', 'gameCase'),
  'game-c-shelf': shelf('games', 'gameC', GAME_NAMES), 'game-c-close': close('games', 'gameC', 220, 190), 'game-c-open': open('games', 'gameC', 'cartridge', 250),

  'room-films': whole('films', 'filmA', FILM_NAMES, false), 'room-games': whole('games', 'gameA', GAME_NAMES, false), 'room-films-night': whole('films', 'filmA', FILM_NAMES, true), 'room-games-night': whole('games', 'gameA', GAME_NAMES, true),

  'together-a-long-room': wide({ view: { x: 1690, y: 500, height: 930 }, build: ({ scene, motor }) => {
    ['books', 'films', 'games'].forEach((kind, i) => { const W = 1010; const g = buildScene(kind, { motor, x: i ? 1369 + (i - 1) * W : 0, from: i ? 2000 : -2600, to: i ? 2001 : 5000, withCart: i === 0, cartItems: cartMixed(), withLamp: true, keep: i ? [] : ['duster', 'crate', 'lever', 'cartLever', 'bell'] }); fill(g, kind, fillers[{ books: 'books', films: 'filmA', games: 'gameA' }[kind]]); scene.add(g) }); scene.add(floorOf(0, 6000)) },
  after: plan('Concept A: one long room', (x) => { x.strokeStyle = P.INKS.INK; x.fillStyle = `${COLORS.books}38`; x.fillRect(60, 110, 1480, 200); P.rect(x, 60, 106, 1480, 5, P.INKS.INK); thing(x, 90, 112, 380, 40, 'Books', '#c79d6b'); thing(x, 480, 122, 60, 30, 'crate', undefined, 13); thing(x, 550, 114, 110, 38, 'wishlist'); thing(x, 690, 112, 380, 40, 'Films and series', '#a87a5c'); thing(x, 1090, 112, 380, 40, 'Games', '#e0b080'); eyeAt(x, 320, 262); arrow(x, 400, 262, 1240, 262); say(x, 'One wall, one wallpaper, one light. The camera travels to the right.', 60, 350); say(x, 'The cart and the crate stay beside the books, so a film travels a long way to its shelf.', 60, 380); say(x, 'Each new kind makes the wall longer.', 60, 410) }) }),

  'together-b-rooms': wide({ view: { x: 684, y: 397, height: 794 }, build: ({ scene, motor }) => { const g = buildScene('films', { motor, cartItems: cartFilms() }); fill(g, 'films', fillers.filmA, FILM_NAMES); g.add(curtain(-560, 500), curtain(1400, 360)); scene.add(g, floorOf(0, 4000)) },
  after: plan('Concept B: separate rooms, and a curtain that closes between them', (x) => { planRoom(x, 60, 110, 420, 200, 'books', 'Books'); planRoom(x, 590, 110, 420, 200, 'films', 'Films and series'); planRoom(x, 1120, 110, 420, 200, 'games', 'Games'); for (const a of [60, 590, 1120]) { thing(x, a + 290, 118, 90, 30, 'cart', undefined, 14); x.strokeStyle = '#5e1a20'; x.lineWidth = 5; x.beginPath(); for (let i = 0; i <= 42; i++) x.lineTo(a + i * 10, 318 + Math.sin(i * 1.3) * 6); x.stroke() } eyeAt(x, 270, 285); arrow(x, 490, 210, 572, 210); arrow(x, 1020, 210, 1102, 210); say(x, 'A curtain closes in front of one room and opens in front of the next one.', 60, 360); say(x, 'Each room has its own cart and its own crate. You see only one room, and you don’t see where the other ones are.', 60, 390); say(x, 'The curtain is near to the sliding door of a friend: two things that cover the room.', 60, 420) }) }),

  'together-c-mixed': wide({ view: { x: 684, y: 397, height: 794 }, build: ({ scene, motor }) => { const g = buildScene('books', { motor, cartItems: cartMixed() }); fill(g, 'books', (n) => [[book(0), book(1), book(2), filmCase(3), filmCase(4), filmCase(5), gameBox(0), gameBox(4), book(5), filmCase(6), filmCase(8), book(7), book(8), gameBox(6), filmCase(9)], [boxSet(0), book(10), book(11), gameBox(9), gameBox(3), filmCase(12), filmCase(13), filmCase(14), book(12), book(13), gameBox(10), filmCase(20)], [gameBox(8), filmCase(21), filmCase(22), book(14), book(15), book(16), boxSet(3), filmCase(23), gameBox(12), book(17), gameBox(1)], [book(20), book(21), filmCase(30), filmCase(31), filmCase(32), filmCase(33), book(22), gameBox(5), gameBox(7), book(23), boxSet(1), book(24)]][n], ['Winter of 1998', 'Favorites', 'By the sea', 'Mixed']); scene.add(g, floorOf(0, 4000)) },
  after: plan('Concept C: one bookcase for all kinds', (x) => { planRoom(x, 60, 110, 900, 200, 'books', 'Books, films, games on the same shelves'); thing(x, 640, 118, 110, 32, 'wishlist'); thing(x, 560, 122, 66, 28, 'crate', undefined, 13); eyeAt(x, 330, 290); say(x, 'One room and one cabinet.', 1000, 130); say(x, 'Shelves by theme are possible:', 1000, 165); say(x, 'a novel beside its film.', 1000, 190); say(x, 'Three collections become', 1000, 230); say(x, 'one long travel of the shelves.', 1000, 255); say(x, 'A small case stands on a shelf', 1000, 295); say(x, 'that is made for tall books.', 1000, 320); say(x, 'This is also a good extra for each other concept: each shelf takes each kind, when the user wants it.', 60, 380) }) }),

  'together-d-house': wide({ view: { x: 2560, y: 560, height: 1500 }, build: (all) => { house(all, false) },
  after: plan('Concept D: rooms in a row (recommended)', (x) => { for (const [i, [k, n]] of [['books', 'Books'], ['films', 'Films and series'], ['games', 'Games']].entries()) { const a = 60 + i * 495; planRoom(x, a, 110, 490, 200, k, n); thing(x, a + 292, 122, 44, 24, 'crate', undefined, 12); thing(x, a + 342, 116, 90, 34, 'wishlist'); if (i) { P.rect(x, a - 14, 106, 24, 40, '#8a5a36'); P.rect(x, a - 14, 146, 24, 164, 'rgba(138,90,54,.22)') } } eyeAt(x, 740, 290); arrow(x, 810, 262, 1180, 262); arrow(x, 670, 262, 330, 262); say(x, 'Each room has its own wallpaper, cabinet, lamp, wishlist cart, and crate. An oak post with a beam ends each room.', 60, 350); say(x, 'You press the sign on the cabinet or on the post, or swipe to the side. The camera goes sideways, past the post, into the next room.', 60, 380); say(x, 'With one kind there is one room and no post. A new kind opens the wall at the right.', 60, 410) }) }),
  'together-d-between': { view: { x: PITCH - 330, y: 397, height: 794 }, build: (all) => { house(all, false) } },
  'together-d-between-games': { view: { x: 2 * PITCH - 330, y: 397, height: 794 }, build: (all) => { house(all, false) } },
  'together-d-between-night': { night: true, view: { x: 2 * PITCH - 330, y: 397, height: 794 }, build: (all) => { house(all, true) } },

  'together-e-rail': wide({ view: { x: 684, y: 397, height: 794 }, build: ({ scene, motor }) => {
        const left = buildScene('books', { motor, x: -560, withCart: false, keep: [], withLamp: false, from: 9000, to: 9001 }); fill(left, 'books', fillers.books, BOOK_NAMES); 
    left.position.x = -1010; const f = buildScene('films', { motor, x: -20, withCart: false, keep: [], withLamp: false, from: 9000, to: 9001 }); fill(f, 'films', fillers.filmA, FILM_NAMES); f.position.x = -8; const g = buildScene('books', { motor, withCase: false, cartItems: cartMixed() }); scene.add(g, floorOf(0, 4000)); scene.add(left, f)
    const b = new SolidBuilder(); for (const z of [-24, -176]) b.block({ x: -2600, y: 34, z, width: 3590, height: 5, depth: 7, bevel: 1, grain: 'x', seed: 2 }); scene.add(mesh(b.build(), M.materials.brass)) },
  after: plan('Concept E: one place, and the cabinets change on a rail', (x) => { x.fillStyle = `${COLORS.books}38`; x.fillRect(560, 110, 700, 200); P.rect(x, 60, 106, 1200, 5, P.INKS.INK); for (const y of [122, 146]) P.rect(x, 60, y, 860, 3, '#b98d3e'); thing(x, 80, 116, 220, 40, 'Games', '#e0b080'); thing(x, 320, 116, 220, 40, 'Books', '#c79d6b'); thing(x, 590, 116, 320, 40, 'Films and series', '#a87a5c'); thing(x, 930, 124, 60, 30, 'crate', undefined, 13); thing(x, 1010, 116, 110, 38, 'wishlist'); eyeAt(x, 850, 285); arrow(x, 440, 190, 610, 190); say(x, 'A brass wheel rolls the cabinets on two rails, as the', 1290, 130, 13); say(x, 'moving shelves of an archive.', 1290, 150, 13); say(x, 'The wall, the lamp, the cart, and the crate stay where they are. Only the cabinet changes.', 60, 350); say(x, 'It is the cheapest concept with an own cabinet for each kind. But no room has its own mood.', 60, 380); say(x, 'The cabinets that you don’t see wait outside of the picture, at the left.', 60, 410) }) }),

  'scale-recommended': { view: { x: 262, y: 500, height: 292 }, build: ({ scene, motor }) => { const g = buildScene('books', { motor, keep: [], withCart: false }); const bay = ROOMS.books.bays[0]; row(g, [book(3), book(5), filmCase(2, { kind: 'sleeve' }), filmCase(8, { kind: 'digipak' }), filmCase(16, { kind: 'steel' }), boxSet(0), gameBox(0), gameBox(4), gameBox(1), gameBox(2)], bay.left + 22, bay.right, boardY('books', 0)); scene.add(g) } },
  'scale-others': { view: { x: 724, y: 500, height: 292 }, build: ({ scene, motor }) => { const g = buildScene('books', { motor, keep: [], withCart: false }); const bay = ROOMS.books.bays[1]; const y = boardY('books', 0); const end = row(g, [book(9), book(4), filmTape(3), gameCase(4), gameCase(2), ...seasonRun(1), archiveBox(4)], bay.left + 1, bay.right, y, { lean: false }); const can = filmCan(4); can.position.set(end + 8, y, -10); const c = cartridge(1); c.position.set(end + 44, y + 19.4, -14); g.add(can, c); scene.add(g) } },
  'projector-beam': { view: { x: 560, y: 420, z: NEAR, height: 372 }, k: 4, build: ({ scene, motor }) => { const g = buildScene('films', { motor }); fill(g, 'films', fillers.filmA); scene.add(g, veil(0.82)); const pic = new Mesh(new PlaneGeometry(1400, 760), new MeshBasicMaterial({ map: texture(P.canvas(120, 63, 12, (x, w, h) => { P.art(x, w, h, 102, P.PALETTES[3], 2); const v = x.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, 68); v.addColorStop(0, 'rgba(0,0,0,.1)'); v.addColorStop(1, 'rgba(0,0,0,1)'); x.fillStyle = v; x.fillRect(0, 0, w, h) })), transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false })); pic.position.set(560, 420, 180); scene.add(pic); opened.filmCase(openStage(scene, 560, 420, 262)) } },
}
