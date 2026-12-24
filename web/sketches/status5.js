// Sketch code, not product code. How the status of a game is set: two ways to compare. A: a cloth tab pulls out a status card. B: the play card has a row of printed words.
import * as P from './paint.js'
import { Group, cyl, gloss, put, slab, tube } from './kit3.js'
import { hub3 } from './games3.js'
import { play, sign } from './cases.js'
import { caseOpen3, disc3 } from './open3.js'
import { sheet } from './open.js'
import { near, rate } from './series3.js'
import { matter, solid, statusColor } from './things.js'

const { PEN, RED, FADED, RULE } = P.INKS
const SANS = 'Avenir Next'
const BLACK = '#1d1d20'
/** The statuses of a game in the model, with the words of `docs/media-model.md`. "No end" has no color yet, so this one is a proposal. */
export const STATUSES = [['Not played', statusColor('unread')], ['Playing', statusColor('reading')], ['Completed', statusColor('read')], ['Postponed', statusColor('postponed')], ['Abandoned', statusColor('dropped')], ['No end', '#6c5a9e']]
const OWN = [['Couch co-op', '#1f8a86'], ['Backlog', '#b5562b']]
const f = { ...play(3, 'ps2'), scene: 'realm', year: 2004 }
const text = (x, t, a, b, size, o = {}) => P.text(x, t, a, b, size, o.face ?? SANS, o.ink ?? BLACK, o.to ?? 'left', o.w ?? 600)
const pen = (x, t, a, b, size = 7.6) => P.text(x, t, a, b, size, P.F.hand, PEN, 'left', 600)
/** A ring that a pencil draws around a word. */
const ringOf = (x, a, b, rx, ry, alpha = 0.95) => { x.save(); x.globalAlpha = alpha; x.strokeStyle = '#33343a'; x.lineWidth = 1.1; x.beginPath(); x.ellipse(a, b, rx, ry, -0.04, 0.3, 6.5); x.stroke(); x.beginPath(); x.ellipse(a + 0.8, b - 0.5, rx * 0.985, ry * 1.06, -0.02, 0.1, 3.4); x.stroke(); x.restore() }
const stamp = (x, t, a, b) => { x.save(); x.font = `700 6.2px "${SANS}"`; const w = x.measureText(t).width + 6; x.strokeStyle = RED; x.lineWidth = 0.7; x.strokeRect(a, b - 5, w, 10); x.restore(); text(x, t, a + 3, b + 0.4, 6.2, { ink: RED, w: 700 }); return w }
/** The play record. `marks`: the rings on the printed row, as pairs of a word and its strength. Without it, the row isn't there. */
export const record = (marks) => (x, w, h) => {
  P.paper(x, w, h, '#f4f0e6', 7); P.rect(x, 0, 0, w, 16, f.on.c); sign(x, f.on.sign, 11, 8, 4.8, f.on.ink); text(x, 'Play record', w - 7, 8.4, 6.6, { ink: f.on.ink, to: 'right', w: 700 })
  const q = P.words(x, f.title, w - 14, 10, SANS, { max: 1, upper: false, weight: 700 }); text(x, q.lines[0], 7, 26, q.size, { w: 700 }); text(x, `${f.year} · ${f.by}`, 7, 36, 6.2, { ink: '#55555c', w: 500 }); const c = stamp(x, 'PS2 disc', 7, 47); stamp(x, 'PS5 digital', 11 + c, 47); let y = 71; P.rect(x, 6, 56, w - 12, 0.6, f.on.c)
  if (marks) { const cw = (w - 12) / 3; [...STATUSES.map(([t]) => t), 'All done'].forEach((t, i) => { const [a, b] = [6 + (i % 3) * cw, 60 + Math.floor(i / 3) * 12]; x.strokeStyle = '#77777e'; x.lineWidth = 0.35; x.strokeRect(a + 0.8, b, cw - 1.6, 10.4); const m = marks.find(([k]) => k === t); text(x, t, a + cw / 2, b + 5.6, 6.2, { to: 'center', w: m?.[1] === 1 ? 700 : 500 }); if (m) ringOf(x, a + cw / 2, b + 5.2, cw * 0.54, 7, m[1]) }); P.rect(x, 6, 98, w - 12, 0.6, f.on.c); y = 110 }
  const lines = marks ? [['hint'], ['play', 'Mar 2026', null, 9.25], ['note', '41 hours, one bell puzzle.'], ['play', 'Dec 2011', null, 5.5]] : [['hint'], ['play', 'Mar 2026', 'Everything', 9.25], ['note', '41 hours. The bell puzzle'], ['note', 'took a week.'], ['play', 'Dec 2011', 'Story', 5.5], ['note', '6 hours.']]
  for (const [kind, t, s, r] of lines) { P.rect(x, 6, y, w - 12, 0.3, RULE); if (kind === 'hint') P.text(x, 'Write a line', 7, y - 4, 6.8, P.F.hand, '#6b604f'); else pen(x, t, 7, y - 4); if (s) stamp(x, s, 46, y - 5); if (r) { x.save(); x.translate(marks ? 52 : w - 13, y - 5); x.scale(0.72, 0.72); rate(x, 0, 0, r); x.restore() } y += 12.8 }
}
const row = (x, t, color, a, b, w, own) => { P.rect(x, a, b, 6, 12, color); if (own) pen(x, t, a + 10, b + 6.2, 8.6); else text(x, t, a + 10, b + 6.4, 7.4); x.strokeStyle = '#77777e'; x.lineWidth = 0.35; if (!own) x.strokeRect(a, b, w, 12); else P.rect(x, a, b + 13.4, w, 0.3, RULE) }
const add = (x, a, b) => { P.rect(x, a, b, 12, 12, '#5fd6e0'); text(x, '+', a + 6, b + 6.2, 11, { to: 'center', w: 700 }); text(x, 'New status', a + 17, b + 6.4, 7.4) }
export const CARD5 = { w: 124, h: 168 }
/** The status card: six printed statuses, and the own ones below them. */
export const statusCard = (chosen, { list = STATUSES, own = OWN, tint = f.on.c } = {}) => (x, w, h) => {
  P.paper(x, w, h, '#f4f0e6', 4); text(x, 'Status', 8, 13, 10, { w: 700 }); P.rect(x, 6, 22, w - 12, 0.6, tint)
  list.forEach(([t, c], i) => { const [a, b] = [8 + (i % 2) * 56, 28 + Math.floor(i / 2) * 18]; row(x, t, c, a, b, 52); if (t === chosen) ringOf(x, a + 27, b + 6, 30, 9.4) })
  text(x, 'Your own', 8, 92, 7, { ink: FADED }); own.forEach(([t, c], i) => row(x, t, c, 8, 100 + i * 18, w - 16, true)); add(x, 8, 142)
}
const colorOf = (t) => STATUSES.find(([k]) => k === t)[1]
/** The cloth with the word of the status. Its left end hangs over the edge of the case. */
function cloth(t) { const w = 42; const g = new Group(); const paint = (x, a, b) => { P.rect(x, 0, 0, a, b, colorOf(t)); x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 0.4; x.setLineDash([1.6, 1.2]); for (const y of [1.6, b - 1.6]) { x.beginPath(); x.moveTo(0, y); x.lineTo(a, y); x.stroke() } x.setLineDash([]); P.text(x, t, a / 2, b / 2 + 0.4, 7.4, SANS, '#ffffff', 'center', 700) }
  put(g, sheet(w, 17, paint, { t: 1.4, k: 12, rough: 0.7 }), 0, 0, 0); return g }
const TOP = 74
/** One open case. `out`: the status card is out. */
function open(g, make, card) {
  const { h, d } = f.shape; const o = caseOpen3(g, f, card, { well: [d / 2, h / 2 + 14], alone: true }); put(g, disc3(f), o.cx, 14, 0.8, -0.14); put(g, hub3(o.m), o.cx, 14, 1.8, 0.5); put(g, slab(36, 26, 1.4, o.m, 2), o.left + d - 46, o.y + 9, 4); put(g, slab(26, 21, 1.6, matter({ color: '#0b0c10', ...near, rough: 0.6 }), 1), o.left + d - 41, o.y + 11.5, 5.2); make(o.left - d - f.shape.w)
}
export const X0 = -70.5
/** The three moments of A: the cloth at the case, the card out with a new ring, and the cloth with its new color. */
export const wayA = [['Playing', null], ['Playing', 'Completed'], ['Completed', null]].map(([word, chosen]) => (g) => open(g, (x0) => { if (!chosen) { put(g, cloth(word), x0 - 50, TOP - 6, -2); return } put(g, sheet(CARD5.w, CARD5.h, statusCard(chosen), { k: 12 }), x0 - CARD5.w + 8, -84, -4); put(g, cloth(word), x0 - CARD5.w - 28, TOP - 6, -3) }, record()))
/** The own statuses of B: a small card with a paper clip, half behind the case. */
const second = (g, x0) => { put(g, sheet(98, 78, (x, w, h) => { P.paper(x, w, h, '#f4f0e6', 6); text(x, 'Your own', 7, 10, 7, { ink: FADED }); OWN.forEach(([t, c], i) => row(x, t, c, 7, 18 + i * 18, w - 20, true)); add(x, 7, 58) }, { k: 12 }), x0 - 88, 0, -4, 0.02); put(g, tube([[0, 0, 0], [13, 0, 0], [16, 3, 0], [13, 6, 0], [-3, 6, 0], [-5, 4, 0], [-3, 2, 0], [10, 2, 0]], 0.6, gloss('#c9ced0', near), 14), x0 - 6, 52, 3.4) }
/** The three moments of B: the old ring, the pencil draws a new one, and the rubber took the old one away. */
export const wayB = [[['Playing', 1]], [['Playing', 0.28], ['Completed', 1]], [['Completed', 1]]].map((marks) => (g) => open(g, (x0) => second(g, x0), record(marks)))
void [cyl, solid]
