/* global document, Path2D */
// Sketch code, not product code. Painters for posters, spines, and papers. One unit is one millimeter.
import { tokens } from '../src/design/design.ts'
import { hash } from '../src/design/noise.ts'

export const F = { cond: 'Oswald Variable', geo: 'Josefin Sans Variable', old: 'EB Garamond Variable', modern: 'Playfair Display Variable', type: 'Special Elite', hand: 'Caveat Variable' }
export const PALETTES = [
  ['#1d2b3a', '#e8dcc0', '#c8553d', '#e0a458'], ['#2f3e2e', '#efe6cf', '#d98e32', '#7c9a6b'], ['#401f24', '#f0dfc4', '#c9483b', '#e7b36a'],
  ['#12343b', '#f2ead3', '#e1b382', '#c46b3e'], ['#e6dabd', '#22262e', '#b23a2e', '#5c7f8a'], ['#d2be94', '#2b2a33', '#7a2e3a', '#3f6f73'],
  ['#2a2540', '#e9d8b9', '#b06a8c', '#e0a458'], ['#b9652a', '#20160f', '#f3e3bf', '#7b2d26'], ['#4f7371', '#f4ecd8', '#1f2c3a', '#d95d39'],
  ['#12191b', '#d8cfb4', '#8fb39a', '#c44536'], ['#8c2f28', '#f3e6c8', '#1e1a1c', '#dfa03f'], ['#c7b48c', '#33404a', '#a5452f', '#e9dfc4'],
  ['#38506b', '#efe5cb', '#e2a13a', '#c24d3a'], ['#59683c', '#f3ead0', '#2b2a1f', '#d7b04c'],
]
const R = (seed, n) => hash(seed, n, 401)
export const pick = (list, seed, n = 1) => list[Math.floor(R(seed, n) * list.length) % list.length]

export function canvas(w, h, k, draw) {
  const c = document.createElement('canvas')
  c.width = Math.max(2, Math.round(w * k)); c.height = Math.max(2, Math.round(h * k))
  const x = c.getContext('2d')
  x.scale(c.width / w, c.height / h)
  draw(x, w, h)
  return c
}
const poly = (x, points, fill) => { x.fillStyle = fill; x.beginPath(); points.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.fill() }
const disc = (x, a, b, r, fill) => { x.fillStyle = fill; x.beginPath(); x.arc(a, b, r, 0, 7); x.fill() }
const box = (x, a, b, w, h, fill) => { x.fillStyle = fill; x.fillRect(a, b, w, h) }

/** The picture of a poster without its words. */
export function art(x, w, h, seed, p, kind) {
  const [bg, light, a, b] = p
  box(x, 0, 0, w, h, bg)
  const m = kind ?? Math.floor(R(seed, 3) * 14)
  const cx = w * (0.35 + 0.3 * R(seed, 4))
  const ridge = (y, amp, fill, n) => poly(x, [[0, h], ...Array.from({ length: 13 }, (_, i) => [(i / 12) * w, y + (hash(seed + i, n, 9) - 0.5) * amp]), [w, h]], fill)
  if (m === 0) { disc(x, cx, h * 0.36, w * 0.27, a); ridge(h * 0.52, h * 0.2, b, 1); ridge(h * 0.66, h * 0.13, light, 2); ridge(h * 0.76, h * 0.1, p[4] ?? bg, 3) }
  if (m === 1) for (let i = 9; i > 0; i--) disc(x, w / 2, h * 0.62, i * w * 0.085, i % 2 ? (i % 3 ? a : b) : light)
  if (m === 2) { disc(x, w * 0.72, h * 0.2, w * 0.12, light); for (let i = 0; i < 9; i++) { const t = h * (0.3 + 0.4 * hash(seed, i, 6)); const bw = w / 8; box(x, i * bw - 2, t, bw + 0.4, h, i % 2 ? a : b); for (let r = 0; r < 14; r++) for (let c = 0; c < 2; c++) if (hash(i * 9 + c, r, seed) > 0.62) box(x, i * bw - 2 + bw * (0.18 + c * 0.42), t + 4 + r * 7, bw * 0.2, 3.4, light) } }
  if (m === 3) { box(x, 0, h * 0.6, w, h, a); poly(x, [[cx - 2, h * 0.62], [cx + 2, h * 0.62], [cx + w * 0.42, h], [cx + w * 0.2, h]], bg); disc(x, cx, h * 0.42, 5, light); poly(x, [[cx - 5, h * 0.62], [cx - 6, h * 0.48], [cx, h * 0.445], [cx + 6, h * 0.48], [cx + 5, h * 0.62]], light) }
  if (m === 4) { poly(x, [[w * 0.3, h * 0.3], [w * 1.1, h * 0.05], [w * 1.1, h * 0.42]], b); poly(x, [[w * 0.3, h * 0.3], [-w * 0.1, h * 0.22], [-w * 0.1, h * 0.38]], b); poly(x, [[w * 0.24, h * 0.82], [w * 0.265, h * 0.34], [w * 0.335, h * 0.34], [w * 0.36, h * 0.82]], light); for (const y of [0.42, 0.56, 0.7]) box(x, w * 0.245, h * y, w * 0.11, h * 0.06, a); box(x, w * 0.255, h * 0.27, w * 0.09, h * 0.07, a); ridge(h * 0.83, h * 0.05, a, 2) }
  if (m === 5) { disc(x, cx, h * 0.34, w * 0.18, light); for (let r = 0; r < 9; r++) for (let i = -1; i < 7; i++) { const X = (i + (r % 2) / 2) * (w / 5); const Y = h * 0.52 + r * h * 0.055; for (let q = 3; q > 0; q--) disc(x, X, Y + w * 0.1, q * w * 0.036, q % 2 ? (r % 2 ? a : b) : bg) } }
  if (m === 6) { disc(x, w * 0.5, h * 0.42, w * 0.38, a); for (let i = 0; i < 5; i++) { box(x, w * (0.06 + i * 0.19), h * 0.5, w * 0.17, h * 0.1, light); for (let k = 0; k < 3; k++) box(x, w * (0.075 + i * 0.19 + k * 0.05), h * 0.52, w * 0.036, h * 0.034, bg) } box(x, 0, h * 0.615, w, 1.6, light); for (let i = 0; i < 6; i++) poly(x, [[w * i / 5 - 1, h * 0.62], [w * i / 5 + 1, h * 0.62], [w * i / 5 + 3, h], [w * i / 5 - 3, h]], b) }
  if (m === 7) for (let i = -8; i < 14; i++) poly(x, [[i * w * 0.12, 0], [(i + 0.55) * w * 0.12, 0], [(i + 4.55) * w * 0.12, h], [(i + 4) * w * 0.12, h]], i % 3 ? a : b)
  if (m === 8) { x.fillStyle = light; x.beginPath(); x.ellipse(w / 2, h * 0.4, w * 0.42, w * 0.22, 0, 0, 7); x.fill(); disc(x, w / 2, h * 0.4, w * 0.19, a); disc(x, w / 2, h * 0.4, w * 0.09, bg); disc(x, w * 0.55, h * 0.38, w * 0.03, light); for (let i = 0; i < 9; i++) { x.strokeStyle = b; x.lineWidth = 1.4; x.beginPath(); x.moveTo(w * (0.1 + i * 0.1), h * 0.62); x.lineTo(w * (0.02 + i * 0.12), h * 0.8); x.stroke() } }
  if (m === 9) { disc(x, w * 0.6, h * 0.3, w * 0.16, b); for (let i = 0; i < 12; i++) { const X = hash(seed, i, 3) * w; const t = 2 + hash(seed, i, 4) * 7; box(x, X, 0, t, h * (0.78 + 0.1 * hash(seed, i, 8)), i % 3 ? p[2] : light) } ridge(h * 0.8, h * 0.05, b, 4) }
  if (m === 10) { ridge(h * 0.62, h * 0.1, a, 5); box(x, w * 0.36, h * 0.42, w * 0.28, h * 0.22, light); poly(x, [[w * 0.31, h * 0.43], [w * 0.5, h * 0.29], [w * 0.69, h * 0.43]], b); box(x, w * 0.46, h * 0.5, w * 0.08, h * 0.07, a); for (let i = 0; i < 26; i++) disc(x, hash(i, seed, 1) * w, hash(i, seed, 2) * h * 0.3, 0.5, light) }
  if (m === 11) for (let i = 0; i < 26; i++) { const t = i * 0.42; const r = w * (0.44 - i * 0.015); x.strokeStyle = i % 2 ? a : light; x.lineWidth = w * 0.05; x.beginPath(); x.arc(w / 2, h * 0.42, r, t, t + 0.36); x.stroke() }
  // Pictures that belong to games.
  if (m === 12) { disc(x, w * 0.7, h * 0.24, w * 0.15, light); ridge(h * 0.6, h * 0.12, b, 6); for (const [c, t, s] of [[0.3, 0.34, 0.1], [0.45, 0.24, 0.12], [0.6, 0.4, 0.09]]) { box(x, w * c, h * t, w * s, h * 0.4, a); poly(x, [[w * (c - 0.02), h * t], [w * (c + s / 2), h * (t - 0.12)], [w * (c + s + 0.02), h * t]], bg === light ? b : light); box(x, w * (c + s * 0.35), h * (t + 0.06), w * s * 0.3, h * 0.04, bg) } box(x, w * 0.24, h * 0.5, w * 0.52, h * 0.16, a); ridge(h * 0.68, h * 0.06, bg, 7) }
  if (m === 13) { for (let i = 0; i < 60; i++) disc(x, hash(i, seed, 5) * w, hash(i, seed, 6) * h, 0.3 + hash(i, seed, 7) * 0.6, light); disc(x, w * 0.24, h * 0.72, w * 0.36, a); x.strokeStyle = b; x.lineWidth = 3; x.beginPath(); x.ellipse(w * 0.24, h * 0.72, w * 0.52, w * 0.1, -0.3, 0, 7); x.stroke(); poly(x, [[w * 0.86, h * 0.2], [w * 0.52, h * 0.34], [w * 0.62, h * 0.37], [w * 0.58, h * 0.46], [w * 0.7, h * 0.39]], light) }
  if (m === 14) { box(x, 0, h * 0.66, w, h, b); const u = w / 16; for (let i = 0; i < 16; i++) for (let j = 0; j < 2 + Math.floor(hash(i, seed, 12) * 5); j++) box(x, i * u, h * 0.66 - (j + 1) * u, u - 0.5, u - 0.5, j % 2 ? a : light); box(x, w * 0.44, h * 0.24, u * 2, u * 2, light); box(x, w * 0.44 + u * 0.4, h * 0.24 + u * 0.5, u * 0.4, u * 0.5, bg); box(x, w * 0.44 + u * 1.2, h * 0.24 + u * 0.5, u * 0.4, u * 0.5, bg) }
  if (m === 15) { poly(x, [[w * 0.42, h * 0.42], [w * 0.58, h * 0.42], [w * 1.25, h], [-w * 0.25, h]], a); for (let i = 0; i < 7; i++) { const t = h * 0.44 + ((i * i) / 49) * h * 0.56; box(x, w / 2 - 0.4 - i * 0.5, t, 0.8 + i, 2 + i * 2.4, light) } disc(x, w / 2, h * 0.34, w * 0.2, b); box(x, 0, h * 0.42, w, 1.2, light) }
  // The grain of the print.
  for (let i = 0; i < 700; i++) { x.fillStyle = i % 2 ? 'rgba(255,245,220,.09)' : 'rgba(20,10,0,.09)'; x.fillRect(hash(i, seed, 21) * w, hash(i, seed, 22) * h, 0.15 + hash(i, seed, 23) * 0.5, 0.15 + hash(i, seed, 24) * 0.4) }
}

export function words(x, text, width, size, font, { weight = 600, upper = true, max = 3, spacing = 0.02 } = {}) {
  const t = upper ? text.toUpperCase() : text
  for (let s = size; ; s *= 0.94) {
    x.font = `${weight} ${s}px "${font}"`
    x.letterSpacing = `${s * spacing}px`
    const lines = []
    for (const word of t.split(' ')) { const next = lines.length ? `${lines.at(-1)} ${word}` : word; if (lines.length && x.measureText(next).width <= width) lines[lines.length - 1] = next; else lines.push(word) }
    if ((lines.length <= max && lines.every((l) => x.measureText(l).width <= width)) || s < 1.4) return { lines, size: s }
  }
}
export function poster(x, w, h, it) {
  const p = PALETTES[it.pal]
  art(x, w, h, it.seed, p, it.art)
  const dark = lum(p[0]) < 0.45
  x.textAlign = 'center'; x.textBaseline = 'middle'
  const top = R(it.seed, 8) > 0.55 && !it.game
  const { lines, size } = words(x, it.title, w * 0.84, w * (it.game ? 0.17 : 0.135), it.font, { max: 3 })
  const y0 = top ? h * 0.07 : h * 0.965 - lines.length * size * 1.08
  if (!top) { const g = x.createLinearGradient(0, h * 0.62, 0, h); g.addColorStop(0, `${p[0]}00`); g.addColorStop(0.55, `${p[0]}ee`); x.fillStyle = g; x.fillRect(0, h * 0.62, w, h) }
  x.fillStyle = dark ? p[1] : p[1]
  lines.forEach((l, i) => x.fillText(l, w / 2, y0 + (i + 0.5) * size * 1.08))
  x.font = `500 ${w * 0.042}px "${F.geo}"`; x.letterSpacing = '0.4px'
  if (it.by) x.fillText(it.by.toUpperCase(), w / 2, top ? h * 0.965 : h * 0.045)
}
export const lum = (c) => { const n = parseInt(c.slice(1), 16); return (0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255 }

/** The rating sticker of the books, as `paintSpine.ts` draws it. */
export function sticker(x, cx, bottom, spine, rating, seed) {
  if (!rating) return
  const w = Math.min(13, spine - 0.9); const h = Math.min(13, w * 1.3)
  const whole = Math.floor(rating); const q = Math.round((rating % 1) * 4)
  const fill = Math.max(1, w * 0.12); const r = w / 2 - Math.max(0.2, w * 0.05) - fill / 2
  x.save(); x.translate(cx, bottom - h / 2); x.rotate(((R(seed, 5) - 0.5) * 2.4 * Math.PI) / 180)
  box(x, -w / 2, -h / 2, w, h, tokens['color.paper.light'])
  x.strokeStyle = tokens['color.ink.stamp']; x.lineWidth = Math.max(0.22, w * 0.025); x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke()
  if (q) { x.lineWidth = fill; x.beginPath(); x.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + (q * Math.PI) / 2); x.stroke() }
  const s = Math.min(7.8, whole > 9 ? 2 * r * 0.72 : (2 * r - fill) * 1.12)
  x.fillStyle = tokens['color.ink.print']; x.font = `600 ${s}px "${F.type}"`; x.letterSpacing = '0px'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(whole), 0, s * 0.08); x.restore()
}
export function wear(x, w, h, seed, amount = 1, color = '236,222,190') {
  for (let i = 0; i < 34 * amount; i++) {
    const side = i % 4; const t = hash(i, seed, 31); const l = 0.3 + hash(i, seed, 32) ** 3 * 6; const d = 0.1 + hash(i, seed, 33) ** 2 * 0.6
    x.fillStyle = `rgba(${color},${0.25 + hash(i, seed, 34) * 0.5})`
    if (side < 2) x.fillRect(side ? w - d : 0, t * h, d, l); else x.fillRect(t * w, side === 2 ? 0 : h - d, l * 0.5, d)
  }
  for (const [a, b] of [[0, 0], [w, 0], [0, h], [w, h]]) disc(x, a, b, 0.5 + hash(seed, a + b, 3) * 0.7 * amount, `rgba(${color},.75)`)
}
/** A vertical title that reads from the top to the bottom. */
export function down(x, w, from, to, text, size, font, color, o = {}) {
  const { lines, size: s } = words(x, text, to - from, size, font, { max: o.max ?? (w > 20 ? 2 : 1), upper: o.upper ?? true, weight: o.weight ?? 600 })
  x.save(); x.translate(w / 2 + (o.shift ?? 0), o.align === 'end' ? to : o.align === 'center' ? (from + to) / 2 : from); x.rotate(Math.PI / 2)
  x.fillStyle = color; x.textAlign = o.align === 'end' ? 'right' : o.align === 'center' ? 'center' : 'left'; x.textBaseline = 'middle'
  lines.forEach((l, i) => x.fillText(l, 0, (i - (lines.length - 1) / 2) * s * 1.1 + s * 0.05))
  x.restore()
  return s
}
export function text(x, t, a, b, size, font, color, align = 'left', weight = 500, spacing = 0) {
  x.font = `${weight} ${size}px "${font}"`; x.fillStyle = color; x.textAlign = align; x.textBaseline = 'middle'; x.letterSpacing = `${spacing}px`; x.fillText(t, a, b)
}

export function paper(x, w, h, color = tokens['color.paper.card'], seed = 1) {
  box(x, 0, 0, w, h, color)
  for (let i = 0; i < 500; i++) { x.fillStyle = i % 2 ? 'rgba(120,90,40,.1)' : 'rgba(255,255,255,.14)'; x.fillRect(hash(i, seed, 41) * w, hash(i, seed, 42) * h, 0.2 + hash(i, seed, 43) * 1.6, 0.12) }
}
const PEN = '#24376b'; const RED = '#982a23'; const INK = '#33271b'; const RULE = '#a9bccb'; const FADED = '#665538'
export const INKS = { PEN, RED, INK, RULE, FADED }

export function scaleOfTen(x, left, right, y, rating) {
  const whole = Math.floor(rating); const q = Math.round((rating % 1) * 4)
  for (let i = 1; i <= 10; i++) {
    const a = left + ((i - 1) / 9) * (right - left)
    text(x, String(i), a, y, 3.4, F.type, i === whole ? INK : FADED, 'center')
    if (i === whole) { x.strokeStyle = RED; x.lineWidth = 0.3; x.beginPath(); x.arc(a, y - 0.2, 2.7, 0, 7); x.stroke(); if (q) { x.lineWidth = 0.95; x.beginPath(); x.arc(a, y - 0.2, 2.7, -Math.PI / 2, -Math.PI / 2 + (q * Math.PI) / 2); x.stroke() } }
  }
}
/** The library card with other words: a line for each time, with a date and a rating, and a review below it. */
export function logCard(x, w, h, { by, title, left, right = 'Rating', lines }) {
  paper(x, w, h)
  text(x, by, w / 2, 7, 4, F.type, INK, 'center'); text(x, title, w / 2, 13, Math.min(5, (w * 1.55) / title.length), F.type, INK, 'center')
  text(x, left, 5, 20.5, 3.2, F.type, FADED); text(x, right, w - 5, 20.5, 3.2, F.type, FADED, 'right')
  x.fillStyle = '#cf7a6c'; x.fillRect(5, 23.4, w - 10, 0.35)
  for (let y = 31.5, i = 0; y < h - 2; y += 8, i++) {
    x.fillStyle = RULE; x.fillRect(5, y, w - 10, 0.3)
    const l = lines[i]; if (!l) continue
    if (l.hint) text(x, l.hint, 5, y - 3, 5.2, F.hand, '#6b604f')
    if (l.date) text(x, l.date, 5, y - 3, 5.8, F.hand, PEN, 'left', 600)
    if (l.rating) scaleOfTen(x, w * 0.4, w - 7, y - 3.1, l.rating)
    if (l.note) text(x, l.note, 5, y - 3, 6, F.hand, PEN, 'left', 600)
    if (l.stamp) stamp(x, l.stamp, 5, y - 6.4)
    if (l.right) text(x, l.right, w - 6, y - 3, 5.6, F.hand, PEN, 'right', 600)
  }
}
export function stamp(x, t, a, b, size = 3.6, angle = -0.015) {
  x.save(); x.translate(a, b); x.rotate(angle); x.font = `500 ${size}px "${F.type}"`; x.letterSpacing = '0px'
  const w = x.measureText(t).width + size * 0.9; x.strokeStyle = RED; x.lineWidth = 0.4; x.strokeRect(0, 0, w, size * 1.45); x.fillStyle = RED; x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillText(t, size * 0.45, size * 0.8); x.restore(); return w
}
/** The card of a series: one row for each season, and one hole of the ticket punch for each watched episode. */
export function punchCard(x, w, h, { title, sub, seasons, first = 1 }) {
  paper(x, w, h)
  text(x, sub, w / 2, 7, 3.8, F.type, INK, 'center'); text(x, title, w / 2, 13, 5, F.type, INK, 'center')
  text(x, 'Season', 5, 20.5, 3.1, F.type, FADED); text(x, 'Episodes', 22, 20.5, 3.1, F.type, FADED); text(x, 'Rating', w - 5, 20.5, 3.1, F.type, FADED, 'right')
  x.fillStyle = '#cf7a6c'; x.fillRect(5, 23.4, w - 10, 0.35)
  let y = 30
  for (const [i, s] of seasons.entries()) {
    text(x, String(i + first), 9, y + 0.4, 6, F.type, INK, 'center')
    const step = Math.min(6.4, (w - 40) / 10)
    for (let e = 0; e < s.count; e++) {
      const a = 22 + (e % 10) * step + step / 2 - 1; const b = y + Math.floor(e / 10) * 6.6
      if (e < s.seen) { disc(x, a, b, 2.25, '#8b6f42'); disc(x, a + 0.25, b + 0.3, 2.05, '#4c3820'); x.strokeStyle = 'rgba(255,250,230,.85)'; x.lineWidth = 0.25; x.beginPath(); x.arc(a, b, 2.35, 0.4, 2.4); x.stroke() }
      else { x.strokeStyle = FADED; x.lineWidth = 0.2; x.strokeRect(a - 2.4, b - 2.6, 4.8, 5.2); text(x, String(e + 1), a, b + 0.2, 2.6, F.type, FADED, 'center') }
    }
    if (s.rating) { x.save(); x.translate(w - 9, y + 0.2); x.strokeStyle = RED; x.lineWidth = 0.3; x.beginPath(); x.arc(0, 0, 3.3, 0, 7); x.stroke(); const q = Math.round((s.rating % 1) * 4); if (q) { x.lineWidth = 1.1; x.beginPath(); x.arc(0, 0, 3.3, -Math.PI / 2, -Math.PI / 2 + (q * Math.PI) / 2); x.stroke() } text(x, String(Math.floor(s.rating)), 0, 0.3, 4.2, F.type, INK, 'center'); x.restore() }
    const bottom = y + 5 + Math.floor((s.count - 1) / 10) * 6.6
    text(x, s.date ?? '', 22, bottom + 2.4, 5, F.hand, PEN, 'left', 600); text(x, s.note ?? '', 48, bottom + 2.4, 5, F.hand, PEN, 'left', 600)
    x.fillStyle = RULE; x.fillRect(5, bottom + 6, w - 10, 0.3)
    y = bottom + 12
  }
}
export { box as rect, disc, poly }
export const path = (d) => new Path2D(d)
