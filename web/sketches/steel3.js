// Sketch code, not product code. The furniture of the games room: red lacquered sheet steel, as the lockers of about 2000.
import * as P from './paint.js'
import { Group, card, chrome, gloss, lathe, put, range, slab, soft, steel } from './kit3.js'
import { solid } from './things.js'

export const RED = '#960a1c'
let lacquer = null
export const red = () => (lacquer ??= gloss(RED, { rough: 0.3, coat: 0.9 }))
const black = () => soft({ color: '#120304', rough: 1 })
/** One group of vents: a dark slot below a small pressed hood. */
export function louvers(g, x, y, z, w, n = 5, step = 9.4, m = red()) { for (let i = 0; i < n; i++) { put(g, solid(w - 1, 3.2, 0.3, black(), 0), x + 0.5, y + i * step - 0.6, z + 0.25); const h = slab(w, 4.8, 2.6, m, 1.6, { bevel: 1 }); h.rotation.x = 0.42; put(g, h, x, y + i * step + 1.4, z + 2.5) } }
/** A cylinder lock with its slot. A quarter turn opens it. */
export function lock(g, x, y, z, r = 7, turn = 0.5) { const m = chrome({ rough: 0.28 }); put(g, lathe([[0, 4], [r * 0.62, 4], [r * 0.7, 3], [r * 0.78, 4.4], [r, 3.4], [r * 1.04, 0]], m, 'z', 56), x, y, z); const s = solid(1.3, r * 0.86, 0.5, black(), 0.3); s.geometry.translate(-0.65, -r * 0.43, 0); put(g, s, x, y, z + 4.5, turn) }
/** A printed strip in a silver frame that is folded from steel. */
export function strip3(t, w, h, size = h * 0.62, back = '#f7f9f9') { const g = new Group(); put(g, slab(w + 6, h + 5, 2, steel(), 1.4), -3, -2.5, 0); put(g, card(w, h, (k, a, b) => { P.rect(k, 0, 0, a, b, back); P.text(k, t, a / 2, b / 2 + 0.4, size, 'Avenir Next', '#16262a', 'center', 700) }, { t: 0.5, k: 12, rough: 0.5 }), 0, 0, 0.5); return g }
/** A flat door with folded edges, two groups of vents, and a lock. */
export function door3(w, h, { lockAt = 1, vents = 5, step = 9.4, text } = {}) {
  const g = new Group(); put(g, slab(w, h, 9, red(), 1.8, { bevel: 1.4 }), 0, 0, 0); const vw = w * 0.21; const y = h - 13 - (vents - 1) * step - 6; for (const c of [0.27, 0.68]) louvers(g, w * (lockAt > 0 ? c : 1 - c) - vw / 2, y, 0, vw, vents, step); lock(g, lockAt > 0 ? w - 13 : 13, h * 0.5, 0); if (text) put(g, strip3(text, 92, 13, 8.4, text[0] === '+' ? '#5fd6e0' : undefined), w / 2 - 46, 14, 1); return g
}
/**
 * The locker wall. Its outer size is the one of the film cabinet. The eight upper bays have no doors, and they are gray inside.
 * The four lower doors stay closed. `doors`: the other arrangement, where each open door covers the bay beside it.
 */
export function lockers({ left, right, top, floor, bays, boards, cell, doors = false }) {
  const g = new Group(); const D = 200; const W = right - left; const low = floor + 48; const m = red(); const st = steel(); const inside = soft({ color: '#aeb6b8', surface: 'paint', rough: 0.7, relief: 0.3 }); const plank = 21
  // The silver frame with its slim square legs.
  put(g, solid(W, 9, 9, st, 1), left, low - 9, -4); put(g, solid(W, 9, 9, st, 1), left, low - 9, -D + 12); for (const x of [left, (left + right) / 2 - 6, right - 12]) for (const z of [-4, -D + 15]) put(g, solid(12, low - 9 - floor, 12, st, 1.2), x, floor, z)
  // The body: thin sides, a post between the two modules, and a thin top that stands out a little.
  for (const x of [left, bays[0].right, bays[1].right]) put(g, slab(23, top - low, D - 6, m, 1.4, { bevel: 1 }), x, low, -3); put(g, slab(W + 12, 13, D + 8, m, 2, { bevel: 1.4 }), left - 6, top, 5); put(g, slab(W + 8, 3, D + 4, black(), 0.6, { bevel: 0.2 }), left - 4, top - 2.6, 0.6)
  put(g, solid(W - 20, top - low, 3, inside, 0), left + 10, low, -D + 6)
  bays.forEach((b, n) => {
    boards.forEach((y) => { put(g, slab(440, plank, D - 10, m, 1.2, { bevel: 0.8 }), b.left, y - plank, -2); put(g, solid(440, 0.6, D - 14, inside, 0), b.left, y, -6); put(g, slab(9, 205, D - 14, m, 1, { bevel: 0.8 }), b.left + cell + 1.5, y, -6); for (const x of [b.left, b.left + cell + 10.8, b.left + cell + 0.4, b.right - 0.8]) put(g, solid(0.8, 205, D - 14, inside, 0), x, y, -7); if (doors) { const d = door3(214, 200, { lockAt: 1 }); put(g, d, b.left + cell + 10, y + 1, 8) } })
    const h = boards[1] - plank - low - 5; const words = n ? ['+ New game', 'Light table'] : ['Catalog A – M', 'Catalog N – Z']; range(2, 0, (q) => put(g, door3(217, h, { lockAt: q ? -1 : 1, vents: 5, step: 8.6, text: words[q] }), b.left + 1.5 + q * 220, low + 3, 0))
  }); return g
}
