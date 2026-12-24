// Sketch code, not product code. The friends of the games room: a console for two players. Each friend is a memory card with a written name.
import { MeshBasicMaterial } from 'three'
import * as P from './paint.js'
import { Group, ball, card, clear, cyl, gloss, lathe, put, range, ring, slab, steel, tube } from './kit3.js'
import { HAND } from './objects3.js'
import { sheet4, silver } from './steel4.js'
import { solid } from './things.js'

export const NAMES = ['Ana', 'Bo and Lin', 'Chidi', 'Freya', 'Goran', 'Ines', 'Jun', 'Mira', 'Nadia', 'Otto', 'Sam', 'Teo']
const SHELLS = ['#3f7fbf', '#d9dcd6', '#5a5f66', '#c98a1e', '#5a9a4a', '#7a5aa8', '#d9dcd6', '#c2452e', '#3f7fbf', '#5a5f66', '#d9dcd6', '#c98a1e']
const near = { shelf: false, own: true }
/** One memory card, 62 × 44: a colored shell with a grip, and a paper label with the name. No name means a blank card. */
export function memory(name, i = 0, o = {}) {
  const g = new Group(); const blank = name === undefined; const m = gloss(blank ? '#eceae2' : SHELLS[i % SHELLS.length], { rough: 0.4, ...o }); put(g, slab(62, 44, 6, m, [3, 3, 6, 3], { bevel: 1 }), 0, 0, 0); for (let q = 0; q < 6; q++) put(g, solid(1.4, 5, 0.7, m, 0.3), 25 + q * 2.2, 37.6, 0.6)
  put(g, card(56, 32, (x, w, h) => { P.rect(x, 0, 0, w, h, '#f8f5ea'); P.rect(x, 0, 0, w, 3, blank ? '#17a9b8' : '#a3091c'); for (const y of [14, 24]) P.rect(x, 4, y + 3, w - 8, 0.3, 'rgba(40,60,90,.35)'); if (blank) P.text(x, '+ friend', w / 2, 17, 11, 'Caveat Variable', '#8a94a0', 'center', 600); else P.text(x, name, w / 2, 16.4, name.length > 7 ? 13.6 : 17, 'Caveat Variable', '#1f3560', 'center', 700) }, { r: 1.4, t: 0.4, k: 14, relief: 0.4, ...o }), 3, 4, 0.4); return g
}
/** A controller that lies flat. It has a form of our own: a flat bar with two round ends. `no` is the number of the player. */
export function pad4(no, o = {}) {
  const g = new Group(); const m = gloss(no === 1 ? '#d5d9da' : '#b9c0c3', { rough: 0.38, ...o }); const d = gloss('#24282b', o); const flat = (q) => { q.rotation.x = -Math.PI / 2; return q }
  put(g, flat(slab(74, 34, 11, m, 16.9, { bevel: 4, seg: 6 })), 0, 11, 0); for (const [x, r] of [[17, 6], [56, 6]]) { put(g, cyl(r + 1.6, 1.4, d), x, 11.4, -17); if (x < 30) put(g, ball(r * 0.8, d), x, 14, -17) } for (const [i, c] of [HAND.games, '#e8762a', '#c6de3a', '#f0f0f0'].entries()) { const a = (i * Math.PI) / 2; put(g, cyl(2, 3, clear(c, { opacity: 0.95, ...o })), 56 + Math.cos(a) * 4.2, 12, -17 + Math.sin(a) * 4.2) }
  const n = card(12, 9, (x, w, h) => { P.rect(x, 0, 0, w, h, '#24282b'); P.text(x, `P${no}`, w / 2, h / 2 + 0.3, 7, 'Avenir Next', '#fff', 'center', 700) }, { r: 1, t: 0.3, k: 14, ...o }); put(g, flat(n), 31, 11.6, -12); return g
}
const cable = (pts, o) => tube(pts, 1.5, gloss('#24282b', o), 14)
/** The console: a flat silver box with a red lid, two ports, two slots, and a lamp for each player. `flap` opens the door over the four switches. Its origin is the lower left front corner. */
export function console4({ card: inSlot, flap = false, o = {} } = {}) {
  const g = new Group(); const [w, h, d] = [150, 30, 84]; const st = Object.assign(silver(), {}); const dark = gloss('#1d2124', { rough: 0.36, ...o }); const body = gloss('#c6cbcd', { rough: 0.4, coat: 0.4, metal: 0.4, ...o })
  put(g, sheet4(w, h - 6, d, body, 0.6), 0, 3, 0); for (const x of [8, w - 20]) for (const z of [-6, -d + 18]) put(g, solid(12, 3.4, 12, dark, 0.5), x, 0, z); put(g, sheet4(w + 1, 4, d + 1, gloss('#a3091c', { rough: 0.3, metal: 0.4, coat: 1, ...o }), 0.4), -0.5, h - 3, 0.5); put(g, solid(w, 1, 0.6, dark, 0), 0, h - 4, 0.2)
  // The disc lid is round, with a ring for the finger.
  put(g, cyl(33, 1.4, body), 56, h + 1.4, -42); const r = ring(30, 0.6, steel(), 'y'); put(g, r, 56, h + 2.2, -42); put(g, cyl(6, 1.6, dark), 56, h + 2, -42)
  // Two ports with two slots above them: player one at the left, player two at the right.
  for (const [i, x] of [16, 84].entries()) { put(g, solid(50, 5, 0.8, dark, 0.3), x, 17, 0.4); put(g, slab(24, 8.4, 1, dark, 2.4), x + 1, 5.4, 0.5); put(g, cyl(1.5, 0.8, new MeshBasicMaterial({ color: i && inSlot === undefined ? '#3a4a40' : '#7dffa0' }), 'z', 1.5, 20), x + 31, 9.6, 0.5); put(g, card(14, 8, (c, a, b) => { P.rect(c, 0, 0, a, b, '#c6cbcd'); P.text(c, `P${i + 1}`, a / 2, b / 2 + 0.3, 7, 'Avenir Next', '#1d2124', 'center', 700) }, { t: 0.2, k: 14, ...o }), x + 35, 5.6, 0.4) }
  if (inSlot !== undefined) { const c = memory(NAMES[inSlot], inSlot, o); const q = new Group(); c.rotation.x = -Math.PI / 2; q.add(c); q.scale.set(0.74, 0.74, 0.74); put(g, q, 86, 21, 20) }
  if (flap) { put(g, solid(66, 0.8, 22, body, 0), 82, h + 1.2, -4) } void st; g.userData = { w, h, d }; return g
}
/** The clear case for the cards. In the room it is low and closed, and its front has the word "Friends". */
export function caseAtRest(o = {}) {
  const g = new Group(); const glass = clear('#cfe9ec', { opacity: 0.34, ...o }); const w = 92; put(g, solid(w, 3, 56, gloss('#24282b', o), 0.6), 0, 0, 0); for (let i = 0; i < 12; i++) put(g, solid(5.4, 22, 38, gloss(SHELLS[i], { rough: 0.4, ...o }), 0.8), 7 + i * 6.6, 3, -8)
  for (const [a, b, ww, hh, zz, dd] of [[0, 3, w, 27, 0, 1.6], [0, 3, 1.6, 27, 0, 56], [w - 1.6, 3, 1.6, 27, 0, 56], [0, 29, w, 1.6, 0, 56]]) put(g, solid(ww, hh, dd, glass, 0.3), a, b, zz).castShadow = false
  put(g, card(66, 17, (x, a, b) => { P.rect(x, 0, 0, a, b, '#f8f5ea'); P.rect(x, 0, 0, a, 1.6, '#a3091c'); P.text(x, 'Friends', a / 2, b / 2 + 1, 14.4, 'Avenir Next', '#16262a', 'center', 700) }, { r: 1, t: 0.4, k: 12 }), 13, 6, 0.8); return g
}
/** On the red cabinet: the console, the card case, and the two controllers in front. `y` is the top of the cabinet. */
export function friends4(x, y, z) {
  const g = new Group(); g.position.set(x, y, z); put(g, console4({}), 0, 0, 0); put(g, caseAtRest(), 160, 0, -4)
  const a = pad4(1); const b = pad4(2); a.scale.setScalar(0.82); b.scale.setScalar(0.82); put(g, a, -84, 0, 14); put(g, b, 268, 0, 14); a.rotation.y = 0.12; b.rotation.y = -0.1
  g.add(cable([[24, 10, 1], [16, 6, 12], [2, 2, 16], [-14, 2, 10], [-24, 6, 2]])); g.add(cable([[96, 10, 1], [104, 5, 12], [130, 2, 18], [200, 2, 18], [250, 2, 14], [272, 6, 4]])); return g
}
export { near, range, lathe }
