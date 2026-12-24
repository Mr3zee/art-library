/* global document */
// Sketch code, not product code. The pictures of round two.
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import * as P from './paint.js'
import { CAN, can, fibreCase, flatBox, lying, show, strapped } from './cans.js'
import { gameCase2 } from './cases.js'
import { NEAR, openStage } from './open.js'
import { opened2 } from './open2.js'
import { M, ROOMS, boardY, buildScene, floorOf, label, veil } from './rooms.js'
import { LEFT, PASS, RIGHT, VIEW, passage, room2, shelfName } from './rooms2.js'
import { S, book, boxSet, mesh, row } from './things.js'

const range = (n, from, make) => Array.from({ length: n }, (_, i) => make(from + i))
const bare = (make) => { S.bare = true; const r = make(); S.bare = false; return r }
const FILMS = ['Rainy Sundays', 'Old and loud', 'Watched with Mira', 'Night shift']
const GAMES = ['Long winters', 'Couch, two players', 'Finished', 'Some day']
/** Cans stand on the cradle, so they don't lean. A stop of brass holds the last one. */
function fill(g, kind, make, names = kind === 'films' ? FILMS : GAMES) {
  const { bays } = ROOMS[kind]; const stops = new SolidBuilder()
  for (let r = 0; r < 2; r++) for (const [b, bay] of bays.entries()) {
    const n = r * 2 + b; const y = boardY(kind, r); const got = make(n, bay, y, g); const films = kind === 'films'
    if (got) { const x = row(g, got, bay.left + 1, bay.right - 1, y + (films ? 2 : 0), { gap: films ? 0.8 : 0.6, lean: !films, back: films ? 6 : 10 }); if (films && bay.right - x > 14) { stops.plate({ x, y, z: -30, width: 3, height: 120, depth: 22, bevel: 0.8, round: 1.4 }) } }
    g.add(shelfName((bay.left + bay.right) / 2 - 52, y - 17, names[n], kind))
  }
  if (kind === 'films') g.add(mesh(stops.build(), M.materials.brass)); return g
}
const shelves = {
  films: (n) => (n === 2 ? [...range(4, 60, can), fibreCase(0), ...range(5, 66, can), fibreCase(1), ...range(4, 73, can)] : n === 1 ? [...range(8, 20, can), fibreCase(3), ...range(12, 30, can)] : range(n === 3 ? 13 : 20, n * 20, can)),
  caseA: (n) => (n === 0 ? [fibreCase(0), ...range(3, 1, can), fibreCase(1), ...range(3, 8, can), fibreCase(4), ...range(3, 14, can)] : n === 1 ? [...range(2, 22, can), fibreCase(2), ...range(3, 26, can), fibreCase(6), fibreCase(3)] : n === 2 ? [fibreCase(7), ...range(4, 40, can), fibreCase(4), fibreCase(3), ...range(4, 50, can)] : [fibreCase(5), ...range(7, 57, can)]),
  strapB: (n) => (n === 0 ? [strapped(0), ...range(3, 1, can), strapped(1), ...range(3, 8, can), strapped(4), ...range(4, 14, can)] : n === 1 ? [...range(2, 22, can), strapped(2), ...range(3, 26, can), strapped(6), strapped(3)] : n === 2 ? [strapped(7), ...range(4, 40, can), strapped(4), strapped(3), ...range(4, 50, can)] : [strapped(5), ...range(7, 57, can)]),
  discsC: (n) => (n === 0 ? [boxSet(0), ...range(3, 1, can), boxSet(1), ...range(3, 8, can), boxSet(4), ...range(3, 14, can)] : n === 1 ? [...range(2, 22, can), boxSet(2), ...range(3, 26, can), boxSet(6)] : n === 2 ? [boxSet(7), ...range(4, 40, can), boxSet(4), ...range(4, 50, can)] : [boxSet(5), ...range(9, 57, can)]),
  games: (n) => sorted(range(n === 3 ? 13 : 24, n * 23, (i) => gameCase2(i)), n),
}
/** Collectors put one platform beside the other, so two shelves are sorted by size. */
const sorted = (list, n) => (n % 3 === 0 ? list.sort((a, b) => b.userData.h - a.userData.h || a.play.platform.localeCompare(b.play.platform)) : list)
const wishes = { films: () => bare(() => [range(4, 90, (i) => can(i)), range(4, 97, (i) => can(i))]), games: () => bare(() => [range(5, 41, (i) => gameCase2(i)), range(6, 49, (i) => gameCase2(i))]), books: () => bare(() => [range(4, 30, book), range(3, 36, book)]) }
const make = (kind, what, all, o = {}) => { const g = room2(kind, { motor: all.motor, night: all.night, items: wishes[kind](), ...o }); if (kind === 'books') { const { bays } = ROOMS.books; for (let r = 0; r < 2; r++) for (const [b, bay] of bays.entries()) row(g, range(16, (r * 2 + b) * 14, book), bay.left + 0.5, bay.right - 0.5, boardY('books', r)) } else fill(g, kind, shelves[what]); all.scene.add(g); return g }
const ground = (all) => all.scene.add(floorOf(0, 6000))
const shelf = (kind, what, view) => ({ r2: true, view: { x: 505, y: { films: 452, games: 446 }[kind], height: 500, ...view }, build: (all) => { make(kind, what, all, { sides: false }) } })
const open = (kind, what, name, h, y = 0) => ({ r2: true, view: { x: 560, y: 420 + y, z: NEAR, height: h }, k: 4, build: (all) => { make(kind, what, all, { sides: false }); all.scene.add(veil(0.78)); opened2[name](openStage(all.scene, 560, 420, h)) } })
const room = (kind, what, night) => ({ r2: true, night, view: VIEW, build: (all) => { make(kind, what, { ...all, night }); ground(all) } })
const between = (a, b, night) => ({ r2: true, night: Boolean(night), view: { x: 0, y: VIEW.y, height: VIEW.height }, build: (all) => { all.scene.add(passage(a, b, { night, light: night ? 2 : 4.2 })); ground(all); void a } })
const tag = (g, x, y, t, w = 90) => g.add(label(x - w / 2, y, 6, w, 13, t, { font: 'Futura', size: 7.2 }))
/** Five moments of the way from one room to the next one. Only one room and the passage are drawn. */
const strip = (a, b) => ({
  r2: true, k: 5,
  frames: (all) => {
    const start = VIEW.x; const mid = RIGHT + PASS / 2; const end = RIGHT + PASS - LEFT + VIEW.x; const pass = passage(a, b, { x: mid, light: 2.4 }); all.scene.add(pass); ground(all)
    const first = make(a, a, all, { extra: true }); const second = make(b, b, all, { x: RIGHT + PASS - LEFT }); const xs = [start, start + (mid - start) * 0.52, mid, mid + (end - mid) * 0.48, end]
    return { xs, show: (i) => { first.visible = i < 2; second.visible = i > 2; pass.visible = i > 0 && i < 4 } }
  },
  words: { a, b },
})

export const scenes2 = {
  'film-shelf': shelf('films', 'films'),
  'film-close': { r2: true, view: { x: 166, y: 0, height: 230 }, build: (all) => { all.camera.position.y = boardY('films', 0) + 92; const g = room2('films', { motor: all.motor, sides: false }); const { bays: [bay] } = ROOMS.films; row(g, [['crop', 0], ['crop', 2], ['drawn', 4], ['crop', 5], ['crop', 8], ['drawn', 6], ['crop', 10], ['crop', 12], ['drawn', 13], ['crop', 15], ['crop', 16], ['drawn', 20], ['crop', 21], ['crop', 22], ['crop', 24], ['drawn', 27], ['crop', 28]].map(([state, i]) => can(i, { state })), bay.left + 1, bay.right, boardY('films', 0) + 2, { gap: 0.8, lean: false, back: 6 }); all.scene.add(g) } },
  'film-variants': { r2: true, view: { x: 260, y: 575, height: 262 }, build: (all) => { const g = room2('films', { motor: all.motor, sides: false, extra: false }); const { bays: [p, q] } = ROOMS.films; const y = boardY('films', 0); const b = new SolidBuilder()
    row(g, range(5, 0, (i) => can(i, { state: i % 4 === 3 ? 'drawn' : 'crop' })), p.left + 2, p.left + 122, y + 2, { gap: 0.8, lean: false, back: 6 }); for (let i = 0; i < 8; i++) { const l = lying(i + 9); l.position.set(p.left + 126, y + 14 + i * 21, -8); g.add(l); for (const a of [p.left + 140, p.left + 292]) b.block({ x: a, y: y + 12 + i * 21, z: -8, width: 12, height: 1.6, depth: 3, bevel: 0.5, grain: 'x', seed: 4 }) } for (const a of [p.left + 150, p.left + 292]) b.block({ x: a, y, z: -8, width: 3, height: 190, depth: 3, bevel: 1, grain: 'y', seed: 3 }); void q; row(g, range(5, 20, flatBox), p.left + 316, p.left + 440, y, { gap: 0.6, lean: false, back: 4 }); g.add(mesh(b.build(), M.materials.brass)); tag(g, p.left + 58, y - 17, 'A  On the rim'); tag(g, p.left + 218, y - 17, 'B  In a stack'); tag(g, p.left + 378, y - 17, 'C  Square box'); all.scene.add(g) } },
  'film-open': open('films', 'films', 'film', 306, -4),
  'series-a-shelf': shelf('films', 'caseA'), 'series-a-open': open('films', 'caseA', 'seriesCase', 278, -4), 'series-a-long': open('films', 'caseA', 'seriesLong', 278, -4), 'series-a-short': open('films', 'caseA', 'seriesShort', 278, -4),
  'series-b-shelf': shelf('films', 'strapB'), 'series-b-open': open('films', 'strapB', 'seriesStrap', 262),
  'series-c-shelf': shelf('films', 'discsC'), 'series-c-open': open('films', 'discsC', 'seriesDiscs', 262),
  'game-shelf': shelf('games', 'games'),
  ...Object.fromEntries([['tall', ['ps2', 'xbox', 'cube', 'wii', 'pc']], ['slim', ['ps4', 'switch', 'xone', 'ps5', 'ds', 'ps1']], ['cardboard', ['cart', 'pcbox', 'pocket']]].map(([n, ps]) => [`game-close-${n}`, { r2: true, view: { x: n === 'cardboard' ? 190 : 160, y: boardY('games', 0) + (n === 'cardboard' ? 112 : 88), height: n === 'cardboard' ? 270 : 218 }, build: (all) => { const g = room2('games', { motor: all.motor, sides: false }); const { bays: [bay] } = ROOMS.games; row(g, range(n === 'cardboard' ? 14 : 26, 3, (i) => gameCase2(i, { platform: ps[Math.floor((i - 3) / (n === 'cardboard' ? 4 : 5)) % ps.length] })), bay.left + 1, bay.right, boardY('games', 0), { back: 10 }); all.scene.add(g) } }])),
  'game-open': open('games', 'games', 'gameDisc', 256), 'game-open-cartridge': open('games', 'games', 'gameCart', 256, -6), 'game-digital': open('games', 'games', 'gameDigital', 222),
  ...Object.fromEntries(['films', 'games'].map((kind) => [`spines-states-${kind}`, { r2: true, view: { x: 254, y: boardY(kind, 0) + (kind === 'films' ? 86 : 90), height: 256 }, build: (all) => { const g = room2(kind, { motor: all.motor, sides: false, extra: false }); const { bays: [p] } = ROOMS[kind]; const y = boardY(kind, 0)
    for (const [i, state] of ['scan', 'crop', 'drawn'].entries()) { const x = p.left + 4 + i * 146; if (kind === 'films') row(g, [2, 9, 12, 15, 20].map((n) => can(n + i, { state, t: 25 })), x, x + 142, y + 2, { gap: 0.8, lean: false, back: 6 }); else row(g, ['ps2', 'xbox', 'ps4', 'switch', 'cart', 'ds', 'pc'].map((n, j) => gameCase2(j * 5 + 1 + i, { platform: n, state })), x + 6, x + 146, y, { lean: false, back: 6 }); tag(g, x + 68, y - 17, ['Real spine', 'Part of the cover', 'No picture'][i], 104) } all.scene.add(g) } }])),
  'spines-letter-marks': { r2: true, view: { x: 206, y: boardY('games', 0) + 108, height: 286 }, build: (all) => { const g = room2('games', { motor: all.motor, sides: false, extra: false }); const { bays: [p] } = ROOMS.games; const y = boardY('games', 0); for (const [i, state] of ['crop', 'scan'].entries()) { row(g, ['ps2', 'xbox', 'switch', 'ds', 'cart', 'pcbox'].map((n, j) => gameCase2([3, 9, 13, 21, 27, 33][j], { platform: n, state, letters: i === 0 })), p.left + 14 + i * 168, p.left + 160 + i * 168, y, { lean: false, back: 6 }); tag(g, p.left + 80 + i * 168, y - 17, ['Letter mark', 'Real spine'][i], 104) } all.scene.add(g) } },
  'room-films': room('films', 'films'), 'room-games': room('games', 'games'), 'room-films-night': room('films', 'films', true), 'room-games-night': room('games', 'games', true),
  'passage-between-books-films': between('books', 'films'), 'passage-between-films-games': between('films', 'games'), 'passage-between-night': between('films', 'games', true),
  'passage-strip': strip('films', 'games'),
  'scale': { r2: true, view: { x: 200, y: 0, height: 268 }, build: (all) => { const g = buildScene('books', { motor: all.motor, keep: [], withCart: false }); const bay = ROOMS.books.bays[0]; const y = boardY('books', 0); all.camera.position.y = y + 108; row(g, [book(3), book(5), can(0, { state: 'crop' }), can(8, { state: 'crop' }), can(6, { state: 'drawn' }), fibreCase(1), gameCase2(3, { platform: 'pcbox', state: 'crop' }), gameCase2(6, { platform: 'cart', state: 'crop' }), gameCase2(0, { platform: 'ps2', state: 'crop' }), gameCase2(5, { platform: 'ps4', state: 'crop' }), gameCase2(8, { platform: 'switch', state: 'crop' }), gameCase2(4, { platform: 'ds', state: 'crop' }), gameCase2(9, { platform: 'ps1', state: 'crop' })], bay.left + 6, bay.right, y, { lean: false }); all.scene.add(g) } },
}
/** Puts the frames of a strip on one sheet of paper, with a plan. */
export function sheetOf(pics, xs, { a, b }) {
  const c = document.createElement('canvas'); c.width = 3200; c.height = 1500; c.style.width = '1600px'; const x = c.getContext('2d'); x.scale(2, 2); P.paper(x, 1600, 750, '#efe3c6', 7); const w = 504; const h = 283.5; const N = { books: 'Books', films: 'Films', games: 'Games' }
  pics.forEach((p, i) => { const X = 24 + (i % 3) * 524; const Y = 44 + Math.floor(i / 3) * 350; x.drawImage(p, X, Y, w, h); P.text(x, `${i + 1}  ${[`At rest: only the room "${N[a]}"`, 'The room and the passage', 'Only the passage', 'The passage and the next room', `At rest: only the room "${N[b]}"`][i]}`, X, Y + h + 17, 17, P.F.old, P.INKS.INK) })
  const X = 1072; const Y = 394; const span = xs[4] - xs[0] + 1500; const k = w / span; const px = (v) => X + (v - xs[0] + 750) * k; const top = Y + 60; P.text(x, 'The plan from above', X, Y + 16, 20, P.F.old, P.INKS.INK, 'left', 600)
  P.rect(x, px(LEFT), top, (RIGHT - LEFT) * k, 70, '#b5703a66'); P.rect(x, px(RIGHT), top, PASS * k, 70, '#8a6a3a33'); P.rect(x, px(RIGHT + PASS), top, (RIGHT - LEFT) * k, 70, '#8fa3a499'); P.rect(x, px(LEFT), top - 5, (2 * (RIGHT - LEFT) + PASS) * k, 5, P.INKS.INK); for (const v of [RIGHT, RIGHT + PASS]) P.rect(x, px(v) - 9, top - 5, 18, 30, '#7a4a26')
  P.text(x, N[a], px((LEFT + RIGHT) / 2), top + 36, 17, P.F.old, P.INKS.INK, 'center'); P.text(x, 'Passage', px(RIGHT + PASS / 2), top + 36, 17, P.F.old, P.INKS.INK, 'center'); P.text(x, N[b], px(RIGHT + PASS + (RIGHT - LEFT) / 2), top + 36, 17, P.F.old, P.INKS.INK, 'center')
  xs.forEach((v, i) => { const y = top + 104 + i * 23; P.rect(x, px(v - 745), y, 1490 * k, 6, '#982a2366'); P.disc(x, px(v), y + 3, 9, P.INKS.RED); P.text(x, String(i + 1), px(v), y + 3.8, 12, P.F.type, '#fff', 'center') }); P.text(x, 'Red: what the window shows in each frame.', X, Y + h + 17, 15, P.F.old, P.INKS.INK); return c
}
export { CAN, show }
