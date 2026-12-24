// Sketch code, not product code. The light table on which a user chooses the part of a cover for the band or the spine.
import { Group, MeshBasicMaterial, MeshStandardMaterial, PointLight } from 'three'
import * as P from './paint.js'
import { card, chrome, cyl, brassy, gloss, lathe, put, ring, slab, soft, tape, tube } from './kit3.js'
import { HAND } from './objects3.js'
import { solid, texture } from './things.js'

const EDGE = 6
export const TABLE = { rim: 34, t: 27 }
/**
 * The cover lies on lit glass. Two bars go up and down, and a gate goes left and right between them.
 * Blinds of smoked film connect the bars and the gate with rollers at the edges. So everything outside the gate is dark, but visible.
 * `at` is the window in parts of the cover: left, top, width, height. The origin is the middle of the cover.
 */
export function lightTable(kind, { W = 120, H = 180, image, at = [0.3, 0.2, 0.3, 0.4], on = true, word = 'Standing' } = {}) {
  const own = { own: true }; const g = new Group(); const film = kind === 'films'; const m = film ? brassy(own) : chrome(own); const grip = gloss(HAND[kind], { ...own, rough: 0.25 }); const dark = gloss('#17110d', { ...own, rough: 0.4 }); const { rim, t } = TABLE; const w = W + 2 * EDGE; const h = H + 2 * EDGE
  put(g, slab(w + 2 * rim, h + 2 * rim, t, gloss(film ? '#efe2c2' : '#c9ced1', { ...own, rough: 0.42 }), film ? 12 : 22, { bevel: 3, holes: [[rim, rim, w, h]] }), -w / 2 - rim, -h / 2 - rim, 0); put(g, slab(w + 2 * rim + 5, h + 2 * rim + 5, 8, dark, film ? 14 : 24, { bevel: 2 }), -w / 2 - rim - 2.5, -h / 2 - rim - 2.5, -t + 5)
  const glass = on ? new MeshBasicMaterial({ color: '#fff1d2' }) : new MeshStandardMaterial({ color: '#b9b39f', roughness: 0.4 }); put(g, solid(w, h, 1, glass, 0), -w / 2, -h / 2, -7).castShadow = false
  if (image) { const map = texture(image); const c = put(g, solid(W, H, 0.4, new MeshBasicMaterial({ map }), 0), -W / 2, -H / 2, -6.2); c.castShadow = false }
  // The place of the gate.
  const [u, v, uu, vv] = at; const x0 = -W / 2 + u * W; const x1 = x0 + uu * W; const y1 = H / 2 - v * H; const y0 = y1 - vv * H; const smoke = new MeshBasicMaterial({ color: '#0d0805', transparent: true, opacity: on ? 0.7 : 0.9 }); const blind = (a, b, ww, hh) => { if (ww > 0.3 && hh > 0.3) { const q = put(g, solid(ww, hh, 0.3, smoke, 0), a, b, -3.6); q.castShadow = q.receiveShadow = false } }
  blind(-w / 2, y1, w, h / 2 - y1); blind(-w / 2, -h / 2, w, y0 + h / 2); blind(-w / 2, y0, x0 + w / 2, y1 - y0); blind(x1, y0, w / 2 - x1, y1 - y0)
  // The rollers, the rails, the two bars, and the gate.
  for (const s of [-1, 1]) { put(g, cyl(4.6, w + 6, dark, 'x'), 0, s * (h / 2 + 5), 1); for (const e of [-1, 1]) put(g, cyl(5.8, 5, m, 'x'), e * (w / 2 + 5), s * (h / 2 + 5), 1); put(g, cyl(2.2, h + 14, m), s * (w / 2 + 15), 0, 4); for (const e of [-1, 1]) put(g, lathe([[0, 5], [4, 4.6], [5, 0]], m, 'z', 36), s * (w / 2 + 15), e * (h / 2 + 8), 1); put(g, cyl(3.6, y1 - y0 + 6, dark), s * (w / 2 + 6), (y0 + y1) / 2, 3) }
  for (const y of [y0 - 4.4, y1]) { put(g, solid(w + 42, 4.4, 4.6, m, 1.4), -w / 2 - 21, y, 4.4); for (const s of [-1, 1]) put(g, solid(10, 11, 7, m, 2), s * (w / 2 + 15) - 5, y - 3.3, 7.6) }
  for (const x of [x0 - 3.4, x1]) put(g, solid(3.4, y1 - y0, 4, m, 1), x, y0, 3.8); for (const x of [x0 - 3.4, x1 - 1.6]) for (const y of [y0 - 4.4, y1]) put(g, solid(5, 4.6, 5.6, m, 1.2), x, y, 5.4)
  // One grip moves both. A press on it and a pull in any direction moves the gate.
  const kx = (x0 + x1) / 2; const ky = y0 - 15; put(g, solid(5, 14, 3, m, 1), kx - 2.5, y0 - 17, 7); put(g, cyl(3, 8, m, 'z'), kx, ky, 6); put(g, lathe([[0, 15], [5, 14.4], [8.6, 11.6], [9.6, 7.6], [8, 3.4], [4.4, 1], [4, 0]], grip, 'z'), kx, ky, 7)
  // The switch turns the gate for a standing or a lying item. The lamp has its own switch.
  put(g, film ? tape(word, { w: 62, h: 12 }) : card(62, 13, (c, a, b) => { P.rect(c, 0, 0, a, b, '#f7f9f9'); P.text(c, word, a / 2, b / 2 + 0.4, 8.4, 'Avenir Next', '#16262a', 'center', 700) }, { r: 2, t: 0.6, k: 12, own: true, rough: 0.4 }), -44, -h / 2 - rim + 8, 0.9)
  put(g, slab(26, 13, 2, dark, 6.4), 26, -h / 2 - rim + 7.6, 1.4); put(g, lathe([[0, 7], [3.6, 6.6], [5, 4.6], [5, 0]], grip, 'z', 40), word === 'Standing' ? 33 : 45, -h / 2 - rim + 14, 1.4); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(g, lathe([[0, 1.8], [2, 1.2], [2.6, 0]], m, 'z', 24), a * (w / 2 + rim - 7), b * (h / 2 + rim - 7), 0)
  // The handle at the left side. In the cabinet, this side looks to the reader.
  g.add(tube([[-w / 2 - rim, 34, -13], [-w / 2 - rim - 13, 30, -13], [-w / 2 - rim - 14, 0, -13], [-w / 2 - rim - 13, -30, -13], [-w / 2 - rim, -34, -13]], 4, grip, 16)); put(g, ring(5, 1, m, 'x'), -w / 2 - rim, 34, -13); put(g, ring(5, 1, m, 'x'), -w / 2 - rim, -34, -13)
  if (on) { const l = new PointLight('#fff0d0', 9000, 260, 2); l.position.set(0, 0, 60); g.add(l) } g.userData = { W: w + 2 * rim, H: h + 2 * rim }; return g
}
/** The table in the cabinet: it lies flat, its lamp is off, and its handle looks to the reader. */
export function tableAtRest(kind) { const a = lightTable(kind, { on: false }); const b = new Group(); a.rotation.z = Math.PI / 2; b.add(a); const c = new Group(); b.rotation.x = -Math.PI / 2; c.add(b); return c }
/** A small block that holds the item beside the table. */
export const block = (w, wood) => { const g = new Group(); put(g, solid(w, 12, 26, wood, 3), 0, 0, 12); return g }
void soft
