// Sketch code, not product code. The original boxes of video games: eight shapes, with real sizes in millimeters.
import { BufferAttribute, CylinderGeometry, Group, PlaneGeometry } from 'three'
import { hash } from '../src/design/noise.ts'
import * as P from './paint.js'
import { FOCUS, GAME_SCENES, cover, crop, look, scan, title } from './photo.js'
import { S, game, item, matter, measured, mesh, solid, statusColor, texture } from './things.js'

/** `plastic`: a hard case with a printed paper under a clear sleeve. The others are printed cardboard. */
export const SHAPES = {
  jewel: { w: 10.4, h: 125, d: 142, plastic: true, name: 'Jewel case' },
  keep: { w: 14, h: 190, d: 135, plastic: true, name: 'Tall case' },
  short: { w: 13, h: 171.5, d: 135, plastic: true, name: 'Short case' },
  slim: { w: 11, h: 170, d: 105, plastic: true, name: 'Slim card case' },
  hand: { w: 18, h: 135, d: 125, plastic: true, name: 'Handheld case' },
  smallbox: { w: 22, h: 126, d: 126, name: 'Small cardboard box' },
  cartbox: { w: 30, h: 178, d: 128, name: 'Cartridge box' },
  bigbox: { w: 42, h: 240, d: 190, name: 'Big box' },
}
/** `case`: the plastic. `c` and `ink`: the band with the mark. The marks are invented signs, and the product shows the original logos. */
export const PLATFORMS = {
  ps1: { shape: 'jewel', case: '#26262a', c: '#e4e2dc', ink: '#23262c', sign: 'steps' },
  ps2: { shape: 'keep', case: '#15161c', c: '#12162a', ink: '#5a8cf0', sign: 'steps' },
  ps4: { shape: 'short', case: '#1b56b4', c: '#1650b0', ink: '#ffffff', sign: 'steps' },
  ps5: { shape: 'short', case: '#2a68c8', c: '#f0f0ee', ink: '#1a4fae', sign: 'steps' },
  xbox: { shape: 'keep', case: '#3f8a2a', c: '#1d2a18', ink: '#9ae04a', sign: 'leaf' },
  xone: { shape: 'short', case: '#2f9a34', c: '#1c7a22', ink: '#ffffff', sign: 'leaf' },
  cube: { shape: 'keep', case: '#17161e', c: '#3a2f74', ink: '#d8d0f4', sign: 'tiles' },
  wii: { shape: 'keep', case: '#e8e8e6', c: '#f2f2f0', ink: '#4aa8c8', sign: 'tiles' },
  switch: { shape: 'slim', case: '#c9ccce', c: '#d9202a', ink: '#ffffff', sign: 'tiles' },
  ds: { shape: 'hand', case: '#2a2c30', c: '#dcdcd8', ink: '#3a3d44', sign: 'tiles' },
  pocket: { shape: 'smallbox', c: '#8a8f9a', ink: '#ffffff', sign: 'tiles' },
  cart: { shape: 'cartbox', c: '#b01c28', ink: '#ffffff', sign: 'tiles' },
  pcbox: { shape: 'bigbox', c: '#2c2c30', ink: '#e8c050', sign: 'window' },
  pc: { shape: 'keep', case: '#4a4c52', c: '#33363c', ink: '#e8c050', sign: 'window' },
}
/** An invented sign for each family: three steps, a leaf, four tiles around a gap, and an open window. */
export function sign(x, kind, a, b, r, ink) {
  x.save(); x.translate(a, b); x.fillStyle = x.strokeStyle = ink; x.lineWidth = r * 0.26
  if (kind === 'steps') for (let i = 0; i < 3; i++) x.fillRect(-r + i * r * 0.7, r * 0.85 - (i + 1) * r * 0.56, r * 0.56, (i + 1) * r * 0.56)
  if (kind === 'leaf') { x.beginPath(); x.moveTo(-r * 0.9, r * 0.9); x.quadraticCurveTo(-r * 0.9, -r * 0.9, r * 0.9, -r * 0.9); x.quadraticCurveTo(r * 0.9, r * 0.9, -r * 0.9, r * 0.9); x.fill() }
  if (kind === 'tiles') for (const [i, j] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { x.save(); x.translate(i * r * 0.62, j * r * 0.62); x.rotate(Math.PI / 4); x.fillRect(-r * 0.3, -r * 0.3, r * 0.6, r * 0.6); x.restore() }
  if (kind === 'window') { x.strokeRect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6); x.beginPath(); x.moveTo(-r * 0.8, -r * 0.3); x.lineTo(r * 0.8, -r * 0.3); x.stroke() }
  x.restore()
}
/** The mark without a logo file: the first letter of the name, cut out of a round coin. One style for all platforms. */
const LETTERS = { ps1: 'P', ps2: 'P', ps4: 'P', ps5: 'P', xbox: 'X', xone: 'X', cube: 'G', wii: 'W', switch: 'S', ds: 'D', pocket: 'G', cart: 'N', pcbox: 'P', pc: 'P' }
function letterMark(x, f, a, b, r) { P.disc(x, a, b, r, f.on.ink); x.strokeStyle = f.on.c; x.lineWidth = r * 0.09; x.beginPath(); x.arc(a, b, r * 0.84, 0, 7); x.stroke(); P.text(x, LETTERS[f.platform], a, b + r * 0.1, r * 1.3, P.F.geo, f.on.c, 'center', 700) }
const MIX = ['ps2', 'xbox', 'ps4', 'switch', 'pcbox', 'ps1', 'cart', 'ps2', 'ds', 'wii', 'xone', 'pc', 'pocket', 'cube', 'ps5', 'switch', 'ps4', 'cart', 'pcbox', 'xbox']
export const play = (i, platform) => { const f = game(i); const on = platform ?? MIX[i % MIX.length]; return { ...f, scene: GAME_SCENES[Math.floor(hash(f.seed, 71, 3) * GAME_SCENES.length)], platform: on, on: PLATFORMS[on], shape: SHAPES[PLATFORMS[on].shape] } }
export const ratio = (f) => f.shape.d / f.shape.h
/** Fine scratches of a clear sleeve, and the pale ghost of a price sticker. */
function scuffs(x, w, h, seed, ghost) {
  for (let i = 0; i < w * h * 0.006 + 8; i++) { x.save(); x.translate(hash(seed, i, 61) * w, hash(seed, i, 62) * h); x.rotate((hash(seed, i, 63) - 0.5) * 0.9 + (i % 3 ? Math.PI / 2 : 0)); x.fillStyle = `rgba(255,255,255,${0.05 + 0.18 * hash(seed, i, 64)})`; x.fillRect(0, 0, 0.6 + 5 * hash(seed, i, 65) ** 3, 0.09); x.restore() }
  if (ghost) { x.save(); x.translate(w * 0.8, h * 0.13); x.rotate(0.07); x.fillStyle = 'rgba(255,250,235,.2)'; x.fillRect(-w * 0.11, -h * 0.04, w * 0.22, h * 0.08); x.strokeStyle = 'rgba(255,250,235,.45)'; x.lineWidth = 0.3; x.strokeRect(-w * 0.11, -h * 0.04, w * 0.22, h * 0.08); x.restore() }
}
export const bandOf = (f) => ({ h: Math.min(f.shape.h * 0.12, f.shape.w * 1.5), ...f.on })
/** Paints a spine: the original scan, a part of the cover with text, or the designed fallback. */
export function gameSpine(f, state, letters = false) {
  const { w, h } = f.shape; const band = bandOf(f); const { base, ink } = look(f)
  return (x) => {
    const mark = () => { P.rect(x, 0, 0, w, band.h, band.c); if (letters) letterMark(x, f, w / 2, band.h / 2, Math.min(w * 0.4, 9)); else sign(x, band.sign, w / 2, band.h / 2, Math.min(w * 0.3, 7), band.ink) }
    if (state === 'scan') { x.drawImage(scan(f, w, h, { ...band, t: ' ' }), 0, 0, w, h); mark() }
    else {
      const p = P.PALETTES[f.pal]; const back = state === 'drawn' ? p[0] : base; const color = state === 'drawn' ? P.lum(p[0]) < 0.5 ? p[1] : '#241a12' : ink; P.rect(x, 0, 0, w, h, back); mark()
      const ph = Math.min(h * 0.29, w * 3.4)
      if (state === 'drawn') { x.save(); x.beginPath(); x.rect(0, band.h, w, ph); x.clip(); x.translate((w - ph * 0.8) / 2, band.h); P.art(x, ph * 0.8, ph, f.seed, p, f.art); x.restore() }
      else { crop(x, cover(f, ratio(f), false), 0, band.h, w, ph, FOCUS[f.scene], f); const g = x.createLinearGradient(0, band.h + ph * 0.75, 0, band.h + ph); g.addColorStop(0, `${base}00`); g.addColorStop(1, base); x.fillStyle = g; x.fillRect(0, band.h + ph * 0.75, w, ph * 0.26) }
      const sticker = Math.min(13, w - 0.9) * 1.3 + 4; const yearY = h - (S.bare ? 6 : Math.min(sticker, 21)) - 3
      P.down(x, w, band.h + ph + 3, yearY - 4, f.title, Math.min(17, w * 0.62), state === 'drawn' ? f.font : 'Avenir Next', color, { max: w > 20 ? 2 : 1, weight: 700 })
      P.text(x, String(f.year), w / 2, yearY, Math.min(5, w * 0.36), 'Avenir Next', color, 'center', 700)
    }
    P.sticker(x, w / 2, h - 4.4, w, f.rating, f.seed)
    if (f.shape.plastic) scuffs(x, w, h, f.seed)
  }
}
export function gameFront(f, drawn) {
  return (x, a, b) => {
    const { on } = f; const band = f.platform === 'pcbox' || f.platform === 'pc' ? 0 : b * 0.075
    if (drawn) { x.save(); x.translate(0, band); P.poster(x, a, b - band, f); x.restore() } else x.drawImage(cover(f, ratio(f)), 0, band, a, b - band)
    if (band) { P.rect(x, 0, 0, a, band, on.c); sign(x, on.sign, band * 0.75, band / 2, band * 0.32, on.ink); P.rect(x, band * 1.4, band * 0.44, a * 0.22, band * 0.12, on.ink) }
    else sign(x, on.sign, a * 0.93, b * 0.045, a * 0.03, on.ink)
    if (f.shape.plastic) scuffs(x, a, b, f.seed, f.seed % 2)
  }
}
/** A thin sheet that is a little round, so the light makes a soft line on the sleeve. */
function sleeve(w, h, m, bend = 0.3) {
  const g = new PlaneGeometry(w, h, 12, 1); const n = g.attributes.normal; const p = g.attributes.position
  for (let i = 0; i < n.count; i++) { const u = (p.getX(i) / w) * 2; const a = u * bend * Math.abs(u); n.setXYZ(i, Math.sin(a), 0.03, Math.cos(a)) }
  g.setAttribute('mm', new BufferAttribute(Float32Array.from({ length: p.count * 2 }, (_, i) => (i % 2 ? p.getY(i >> 1) : p.getX(i >> 1))), 2))
  const s = mesh(g, m); s.castShadow = false; return s
}
export const plastic = (color, o = {}) => matter({ color, surface: 'paint', rough: 0.38, relief: 0.3, coat: 0.7, ...o })
/** The status: a cloth tab that stands out above the case, so the mark of the platform stays free. */
function tab(g, w, h, status, shelf, own) { if (status) { const t = solid(Math.min(6.5, w * 0.5), 12, 0.8, matter({ color: statusColor(status), surface: 'cloth', rough: 0.6, relief: 0.5, shelf, own }), 0.3); t.position.set(w / 2 - Math.min(6.5, w * 0.5) / 2, h - 4, -5); g.add(t) } return g }
/** A closed game. `state`: scan, crop, or drawn. */
export function gameCase2(i, { platform, state = ['crop', 'scan', 'crop', 'drawn', 'scan'][i % 5], front = false, shelf = true, own = false, k = S.k, digital = false, letters = false } = {}) {
  const f = play(i, platform); const { w, h, d } = f.shape; const status = f.status; const spine = gameSpine(f, state, letters); const face = gameFront(f, state === 'drawn')
  if (!f.shape.plastic) return tab(Object.assign(item({ w, h, d, spine, front: front ? face : undefined, back: look(f).base, top: '#cdbd97', rough: 0.72, relief: 1.2, round: 0.7, seed: f.seed, wearing: 2, shelf, own, k }), { play: f }), w, h, status, shelf, own)
  const g = new Group(); const shell = plastic(digital ? '#a8adb0' : f.on.case, { shelf, own }); g.add(solid(w, h, d, shell, Math.min(1.8, w * 0.16), 4))
  const paper = matter({ map: texture(P.canvas(w - 1, h - 5, k, (x) => { x.scale((w - 1) / w, (h - 5) / h); spine(x); if (digital) for (let q = 0; q < 9; q++) P.disc(x, (q + 0.5) * (w / 9), bandOf(f).h, 0.5, 'rgba(255,255,255,.8)') })), rough: 0.6, relief: 0.4, coat: 1, shelf, own })
  const s = sleeve(w - 1, h - 5, paper); s.position.set(w / 2, h / 2, 0.12); g.add(s)
  for (const y of [h * 0.31, h * 0.67]) { const notch = solid(1.1, 5, 0.4, plastic('#0c0c0e', { shelf, own }), 0); notch.position.set(w - 0.7, y, 0.3); g.add(notch) }
  if (front) { const m = matter({ map: texture(P.canvas(d - 7, h - 6, Math.min(k, 6), (x, a, b) => face(x, a, b))), rough: 0.6, relief: 0.4, coat: 1, shelf, own }); const q = sleeve(d - 7, h - 6, m, 0.05); q.rotation.y = Math.PI / 2; q.position.set(w + 0.12, h / 2, -d / 2); g.add(q) }
  g.userData = { w, h, d }; return tab(Object.assign(g, { play: f }), w, h, status, shelf, own)
}
const RIBS = 26
/** The hub that holds a disc: a ring of small teeth. */
export function hub(m) { const g = new Group(); const base = new CylinderGeometry(17, 18, 1.4, 64); base.rotateX(Math.PI / 2); g.add(mesh(measured(base), m, [0, 0, 0.7])); for (let i = 0; i < RIBS / 2; i++) { const t = (i / (RIBS / 2)) * Math.PI * 2; const s = solid(2.1, 4.6, 5, m, 0.6, 2); s.position.set(Math.cos(t) * 5 - Math.cos(t - 1.57) * -1, Math.sin(t) * 5 - 1, 5.6); s.rotation.z = t - Math.PI / 2; g.add(s) } return g }
export { title }
