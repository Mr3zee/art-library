// Sketch code, not product code. The final round: the boxes of games with their real sizes and forms.
import { CylinderGeometry, Group } from 'three'
import { hash } from '../src/design/noise.ts'
import * as P from './paint.js'
import { PLATFORMS, SHAPES, gameCase2, plastic, play, sign } from './cases.js'
import { FOCUS, cover, crop, look } from './photo.js'
import { put, slab } from './kit3.js'
import { CODE_OF, inline, plateLength, stacked } from './marks3.js'
import { S, matter, measured, mesh, solid, statusColor, texture } from './things.js'

/** Millimeters: `w` is the spine, `h` the height, `d` the width of the front. */
const SIZE = {
  keep: { w: 14, h: 190, d: 135, r: [2.5, 6] }, xbox: { w: 13, h: 189, d: 129, r: [2.5, 6] }, short: { w: 13, h: 171.5, d: 135, r: [5, 8] }, slim: { w: 10, h: 170, d: 104, r: [3, 5] }, hand: { w: 15, h: 135, d: 122, r: [3, 6] }, jewel: { w: 10, h: 125, d: 142, r: [0.6, 0.6] }, umd: { w: 14, h: 177, d: 104, r: [3, 6] }, other: { w: 14, h: 190, d: 135, r: [2.5, 6] },
}
/** All cases have the same round corners: the radius is 3% of the width of the front. */
for (const q of Object.values(SIZE)) q.r = [q.d * 0.03, q.d * 0.03]
Object.assign(SHAPES.keep, SIZE.keep); Object.assign(SHAPES.short, SIZE.short); Object.assign(SHAPES.slim, SIZE.slim); Object.assign(SHAPES.hand, SIZE.hand); Object.assign(SHAPES.jewel, SIZE.jewel); Object.assign(SHAPES.cartbox, { w: 32, h: 178, d: 127 }); Object.assign(SHAPES.smallbox, { w: 22, h: 125, d: 125 })
SHAPES.xbox = { ...SIZE.xbox, plastic: true, name: 'Tall case, green' }; SHAPES.umd = { ...SIZE.umd, plastic: true, name: 'Small tall case' }; SHAPES.other = { ...SIZE.other, plastic: true, name: 'Other' }; SHAPES.p3 = { w: 14, h: 167, d: 133, r: [4, 4], plastic: true, name: 'PlayStation 3 case' }; SHAPES.x3 = { w: 13, h: 187, d: 133, r: [4, 4], plastic: true, name: 'Xbox 360 case' }
Object.assign(PLATFORMS.xbox, { shape: 'xbox' }); PLATFORMS.psp = { shape: 'umd', case: '#2a2c30', c: '#24262c', ink: '#d8dade', sign: 'psp', letter: 'P' }; PLATFORMS.other = { shape: 'other', case: '#5c6066', c: '#5c6066', ink: '#ffffff', sign: 'other', letter: 'O' }
PLATFORMS.ps3 = { shape: 'p3', case: '#2b2c30', c: '#1a1c20', ink: '#ffffff', sign: 'ps3' }; PLATFORMS.x360 = { shape: 'x3', case: '#4f9a2c', c: '#1c7a22', ink: '#ffffff', sign: 'x360' }; PLATFORMS.switch2 = { shape: 'slim', case: '#d0322c', c: '#c4141f', ink: '#ffffff', sign: 'switch2' }; PLATFORMS.steam = { shape: 'keep', case: '#4a4c52', c: '#33363c', ink: '#e8c050', sign: 'steam' }; PLATFORMS.wiiu = { shape: 'keep', case: '#3a9ac0', c: '#c4141f', ink: '#ffffff', sign: 'wiiu' }
const MIX = ['ps2', 'xbox', 'ps4', 'switch', 'wii', 'x360', 'ps3', 'xone', 'pc', 'ps5', 'cube', 'switch2', 'other', 'steam', 'psp', 'ps1']
/** The band of the platform: at the top of a standing case, and at the left of a lying one. */
export function spine3(f, flat, t = f.shape.w, L = f.shape.h) {
  const { base, ink } = look(f); const [code, group] = CODE_OF[f.platform]; const up = plateLength(code) + 1.6; const drawn = f.seed % 5 === 3; const p = P.PALETTES[f.pal]; const back = drawn ? p[0] : base; const color = drawn ? (P.lum(p[0]) < 0.5 ? p[1] : '#241a12') : ink; const ph = flat ? Math.min(L * 0.24, 44) : Math.min(L * 0.21, 36)
  const art = (x, w, h) => { if (drawn) { x.save(); x.beginPath(); x.rect(0, 0, w, h); x.clip(); const s = Math.max(w / 0.8, h); x.translate((w - s * 0.8) / 2, (h - s) / 2); P.art(x, s * 0.8, s, f.seed, p, f.art); x.restore() } else crop(x, cover(f, f.shape.d / f.shape.h, false), 0, 0, w, h, w > h ? { ...FOCUS[f.scene], share: 0.2, v: FOCUS[f.scene].v + 0.1 } : FOCUS[f.scene], f) }
  return (x) => {
    if (!flat) {
      P.rect(x, 0, 0, t, L, back); x.save(); x.translate(0, 0.8); stacked(x, code, group, t); x.restore(); x.save(); x.translate(0, up); art(x, t, ph); const g = x.createLinearGradient(0, ph * 0.72, 0, ph); g.addColorStop(0, `${back}00`); g.addColorStop(1, back); x.fillStyle = g; x.fillRect(0, ph * 0.72, t, ph * 0.29); x.restore()
      const low = S.bare || !f.rating ? L - 6 : L - 24; P.down(x, t, up + ph + 3, low - 5, f.title, Math.min(12, t * 0.66), drawn ? f.font : 'Avenir Next', color, { max: 1, weight: 700 }); P.text(x, String(f.year), t / 2, low, Math.min(4.8, t * 0.36), 'Avenir Next', color, 'center', 700); P.sticker(x, t / 2, L - 3.6, t, S.bare ? 0 : f.rating, f.seed); return
    }
    // The canvas turns, so the letter, the year, and the rating are upright on a lying case.
    x.save(); x.translate(t, 0); x.rotate(Math.PI / 2); P.rect(x, 0, 0, L, t, back); const b = inline(x, code, group, 0.8, 0.3, t - 0.6) + 2; x.save(); x.translate(b, 0); art(x, ph, t); const g = x.createLinearGradient(ph * 0.72, 0, ph, 0); g.addColorStop(0, `${back}00`); g.addColorStop(1, back); x.fillStyle = g; x.fillRect(ph * 0.72, 0, ph * 0.29, t); x.restore()
    const end = L - (S.bare || !f.rating ? 5 : 17); const q = P.words(x, f.title, end - b - ph - 20, Math.min(12, t * 0.66), drawn ? f.font : 'Avenir Next', { max: 1, weight: 700 }); P.text(x, q.lines[0], b + ph + 3, t / 2 + 0.4, q.size, drawn ? f.font : 'Avenir Next', color, 'left', 700); P.text(x, String(f.year), end, t / 2 + 0.3, 4.6, 'Avenir Next', color, 'right', 700); if (!S.bare && f.rating) { x.save(); x.translate(L - 9, t / 2); x.scale(0.94, 0.94); P.sticker(x, 0, 6.5, t, f.rating, f.seed); x.restore() } x.restore()
  }
}
export const play3 = (i, platform) => play(i, platform ?? MIX[i % MIX.length])
/** One case. It stands, or it lies with its front up. */
export function case3(i, { platform, flat = false, shelf = true, own = false, k = S.k, front = false, f = play3(i, platform) } = {}) {
  if (!f.shape.plastic) { const c = gameCase2(i, { platform: f.platform, state: 'crop', shelf, own, k, front }); return c }
  const { w, h, d, r } = f.shape; const g = new Group(); const shell = plastic(f.on.case, { shelf, own }); const body = slab(d, h, w, shell, [r[0], r[1], r[1], r[0]], { bevel: Math.min(2.2, w * 0.18), seg: 4 }); body.rotation.y = Math.PI / 2; put(g, body, w, 0, 0)
  const pw = w - 2.4; const ph = h - 2 * r[0] - 2; const paper = matter({ map: texture(P.canvas(pw, ph, k, (x) => spine3(f, flat, pw, ph)(x))), rough: 0.55, relief: 0.4, coat: 1, shelf, own }); put(g, solid(pw, ph, 0.4, paper, 0), 1.2, r[0] + 1, 0.42)
  // The line where the two halves meet, and the lip for the finger.
  if (front) { const q = solid(d - 12, h - 9, 0.4, matter({ map: texture(P.canvas(d - 12, h - 9, 6, (x, a, b) => face3(f)(x, a, b))), rough: 0.55, relief: 0.4, coat: 1, shelf, own }), 0); q.rotation.y = Math.PI / 2; put(g, q, w + 0.3, 4.5, -5) }
  if (f.status && !S.bare) { const m = matter({ color: statusColor(f.status), surface: 'cloth', rough: 0.6, relief: 0.5, shelf, own }); put(g, solid(Math.min(6.5, w * 0.5), 9, 0.8, m, 0.3), w / 2 - Math.min(6.5, w * 0.5) / 2, h - 4, -5) }
  g.userData = { w, h, d }; return Object.assign(g, { play: f })
}
export const face3 = (f) => (x, a, b) => { const band = b * 0.075; x.drawImage(cover(f, a / (b - band)), 0, band, a, b - band); P.rect(x, 0, 0, a, band, f.on.c); sign(x, f.on.sign, band * 0.75, band / 2, band * 0.32, f.on.ink) }
/** Turns a standing thing, so it lies with its front up. Its origin is the lower left front corner again. */
export function lie(o) { const g = new Group(); const { w, h, d } = o.userData; o.rotation.z = Math.PI / 2; o.position.set(h, 0, 0); g.add(o); g.userData = { w: h, h: w, d }; return g }
/** A stack with the widest thing at the bottom. */
export function pile(list) { const g = new Group(); let y = 0; let w = 0; list.sort((a, b) => b.userData.w - a.userData.w).forEach((o, i) => { put(g, o, (hash(i, 8, 9) - 0.5) * 4 + 2, y, -hash(i, 9, 9) * 4); y += o.userData.h + 0.3; w = Math.max(w, o.userData.w) }); g.userData = { w: w + 4, h: y }; return g }
/** The hub of a real case: two half-moon fingers of the same plastic, which hold the edge of the hole. */
export function hub3(m) { const g = new Group(); for (const s of [0, 1]) { const c = new CylinderGeometry(5.6, 7, 3.4, 48, 1, false, s * Math.PI + 0.16, Math.PI - 0.32); c.rotateX(Math.PI / 2); g.add(mesh(measured(c), m, [0, 0, 1.7])) } return g }
export { FOCUS, PLATFORMS, SHAPES }
