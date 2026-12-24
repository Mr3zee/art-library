// Sketch code, not product code. The open travel case of a series: one layout for each number of seasons.
// Upper row: the case at its real width, and at its right the can that is out. Lower row: one punch strip that is as wide as the upper row.
import { CylinderGeometry } from 'three'
import * as P from './paint.js'
import { Group, put, slab } from './kit3.js'
import { sheet } from './open.js'
import { look } from './photo.js'
import { MOST, SEASON, WALL, caseSize, looks, near, outCan, place, rate, seasonCan } from './series3.js'
import { matter, measured, mesh, solid } from './things.js'

const { PEN, INK, FADED, RULE } = P.INKS
/** The space between a case and the thing beside it. */
export const GAP = 10
/** A case that stays closed shows its short side. */
const SIDE = 200
const HEAD = 34
const HIGH = 184
/** The width of both rows. */
export const rowWidth = (n, cases = 1) => (cases - 1) * (SIDE + GAP) + caseSize(n).w + GAP + SEASON.d
/** The mark of a written review: a small card with two lines of a pen. */
const written = (x, a, b) => { P.rect(x, a, b, 12, 12, '#fffaf0'); x.strokeStyle = '#8a7a5e'; x.lineWidth = 0.6; x.strokeRect(a, b, 12, 12); x.strokeStyle = PEN; x.lineWidth = 1; for (const [y, w] of [[4, 8], [8, 5.5]]) { x.beginPath(); x.moveTo(a + 2, b + y); x.lineTo(a + 2 + w, b + y); x.stroke() } }
/** One season on the strip. A row that is high enough has two lines of holes and a line of words below them. */
function season(x, q, no, a, y, w, high, on) {
  const m = y + high / 2; const size = Math.max(9.4, Math.min(12, high * 0.38)); if (on) P.rect(x, a, y + 0.4, w, high - 0.8, '#f8d2a6'); P.rect(x, a + 5, y + high - 0.2, w - 10, 0.3, RULE)
  if (high >= 70) {
    const per = Math.ceil(q.count / 2); const step = Math.min(34, high * 0.23, (w - 44) / per); const top = y + high * 0.1; P.text(x, String(no), a + 16, top + step / 2 + 0.5, size + 2, P.F.type, INK, 'center', 600); for (let e = 0; e < q.count; e++) place(x, a + 32 + ((e % per) + 0.5) * step, top + (Math.floor(e / per) + 0.5) * step, step * 0.36, e < q.seen)
    const b = y + high * 0.76; P.text(x, `${q.seen} of ${q.count}`, a + 32, b, size, P.F.type, INK, 'left'); if (q.date) P.text(x, q.date, a + w - (q.rating ? 38 : 16), b, size + 2, P.F.hand, PEN, 'right', 600); if (q.rating) rate(x, a + w - 20, b, q.rating); return
  }
  const right = 104; const step = Math.min(15, high * 0.74, (w - 32 - right) / q.most); P.text(x, String(no), a + 17, m + 0.4, size, P.F.type, INK, 'center', 600); for (let e = 0; e < q.count; e++) place(x, a + 31 + (e + 0.5) * step, m, step * 0.36, e < q.seen)
  if (q.next) { x.strokeStyle = '#e2591b'; x.lineWidth = 1.6; x.beginPath(); x.arc(a + 31 + (q.seen + 0.5) * step, m, step * 0.5, 0, 7); x.stroke() }
  if (q.note) written(x, a + w - 47, m - 6)
  if (q.date) P.text(x, q.date, a + w - right + 6, m + 0.3, size, P.F.hand, PEN, 'left', 600); if (q.rating) rate(x, a + w - 19, m, q.rating)
}
/** The complete strip. Its head has the title, so no other part shows it. `lid` is the part of the paper that lies in the lid. */
const strip = (s, seasons, { first, chosen, years, note, lid }) => (x, w, h) => {
  P.paper(x, w, h, '#f1e5c6', 6); const columns = w > 700 ? 2 : 1; const rows = Math.min(8, seasons.length); const high = (h - HEAD) / rows; const cw = w / columns; const most = Math.max(...seasons.map((q) => q.count))
  for (let c = 0; c < columns; c++) for (let i = 0; i < rows; i++) { const no = first + c * rows + i; const q = seasons[no - 1]; if (q) season(x, { ...q, most }, no, c * cw, HEAD + i * high, cw, high, no === chosen) }
  if (columns > 1) P.rect(x, cw, HEAD + 4, 0.4, h - HEAD - 8, RULE)
  P.text(x, s.title, w / 2, 12.5, 14.5, P.F.old, INK, 'center', 600); P.text(x, `${s.n} season${s.n > 1 ? 's' : ''} · ${years}`, w / 2, 25.5, 9.4, P.F.type, FADED, 'center'); P.rect(x, 5, HEAD - 1.6, w - 10, 0.5, '#cf7a6c')
  if (note) written(x, w - 25, 9)
  // The folds stand upright. The paper has the width of the lid between two folds, so it goes back into the lid.
  const [from, to] = lid; const pitch = Math.min(92, to - from); const fold = (a, k) => { const g = x.createLinearGradient(a - 3, 0, a + 3, 0); const [d, l] = pitch < 40 ? [0.13, 0.35] : [0.3, 0.7]; g.addColorStop(0, 'rgba(90,60,20,0)'); g.addColorStop(0.48, `rgba(90,60,20,${k % 2 ? d : d * 0.5})`); g.addColorStop(0.52, `rgba(255,255,245,${l})`); g.addColorStop(1, 'rgba(255,255,245,0)'); x.fillStyle = g; x.fillRect(a - 3, 0, 6, h) }
  for (let a = to, k = 1; a < w - 8; a += pitch, k++) fold(a, k); for (let a = from, k = 1; a > 30; a -= pitch, k++) fold(a, k)
}
const rod = (r, length, m) => { const c = new CylinderGeometry(r, r, length, 36); c.rotateZ(Math.PI / 2); return mesh(measured(c), m) }
/** The open case, front-on, with its middle at 0. `other` has the words of the closed case of a long series. */
export function openSeries(g, s, seasons, { chosen, first = 1, years, from = 1, to = Math.min(s.n, MOST), other, note, drawCan } = {}) {
  const n = to - from + 1; const { w, h } = caseSize(n); const wide = rowWidth(n, other ? 2 : 1); const left = -wide / 2; const x = left + (other ? SIDE + GAP : 0); const y0 = 6; const y1 = y0 - h - 5; const deep = 16
  const { fibre, metal } = looks(s, true, false); const lining = matter({ color: '#6b2a22', surface: 'cloth', relief: 1, rough: 0.95, ...near }); const { base } = look(s)
  const tray = (b, sides) => { put(g, solid(w, h, 3, fibre, 1.4), x, b, 0); put(g, solid(w - 8, h - 8, 0.6, lining, 0), x + 4, b + 4, 0.6); for (const [p, q, u, v] of [[0, 0, w, WALL - 1], [0, h - WALL + 1, w, WALL - 1], ...sides.map((e) => [e ? w - WALL + 1 : 0, 0, WALL - 1, h])]) put(g, solid(u, v, deep + 3, fibre, 1), x + p, b + q, deep); for (const p of sides) for (const q of [0, 1]) put(g, solid(13, 13, 3, metal, 2.4), x + p * (w - 12.6) - 0.2, b + q * (h - 12.6) - 0.2, deep + 0.8) }
  tray(y0, [0, 1]); for (let i = 0; i < n; i++) { const a = x + WALL + 0.2 + i * (SEASON.t + 0.4); const no = from + i; if (no === chosen) { put(g, solid(SEASON.t, 186, 0.4, matter({ color: '#120605', rough: 1, ...near }), 0), a, y0 + 7, 1.2); continue } const c = seasonCan(s, no - 1, n, seasons[no - 1], base); c.scale.z = 0.22; put(g, c, a, y0 + 8, 14) }
  // The lid is open at the side where the strip goes out.
  tray(y1, other ? [] : [0]); for (const a of w > 170 ? [0.14, 0.86] : [0.5]) put(g, solid(Math.min(22, w * 0.5), 14, 3, metal, 1.4), x + w * a - Math.min(22, w * 0.5) / 2, y0 - 9.6, deep + 1.4)
  const a0 = other ? left + 6 : x + WALL; const sw = left + wide - 6 - a0; const sy = y1 + (h - HIGH) / 2; put(g, sheet(sw, HIGH, strip(s, seasons, { first, chosen, years, note, lid: [x + (other ? 0 : WALL) - a0, x + w - a0] }), { k: 10 }), a0, sy, 12.4)
  const rows = Math.min(8, seasons.length); const wood = matter({ color: '#7a3f22', surface: 'leather', rough: 0.4, relief: 0.4, coat: 0.6, ...near }); for (const b of [sy - 2.6, sy + HIGH + 2.6]) { put(g, rod(2.4, sw, metal), a0 + sw / 2, b, 10); put(g, rod(3.4, w - 14, wood), x + w / 2, b, 10) }
  const bar = (a) => put(g, slab(8, HIGH + 14, 8, wood, 3, { bevel: 1.4 }), a, sy - 7, 17); bar(left + wide - 8); if (other) bar(left)
  // Orange tips show the season that is out. A strip with two columns has a tip only at the side of its column.
  const at = (chosen - first) % rows; const py = sy + HIGH - HEAD - (at + 0.5) * ((HIGH - HEAD) / rows); const tip = new CylinderGeometry(7.5, 7.5, 2.4, 3); tip.rotateX(Math.PI / 2); const orange = matter({ color: '#e2591b', surface: 'paint', rough: 0.3, coat: 0.7, ...near }); for (const [a, t] of [[other ? left + 3 : x + 2, -Math.PI / 2], [left + wide - 3, Math.PI / 2]].filter((_, side) => wide <= 700 || side === Math.floor((chosen - first) / rows))) put(g, mesh(measured(tip), orange), a, py, 21, t)
  const make = drawCan ?? outCan; make(g, s, chosen, x + w + GAP + SEASON.d / 2, y0 + h / 2); if (other) closed(g, s, left, y0, other, fibre, metal)
  return { wide, left, y0, y1, h }
}
/** The case that stays closed: its short side with the handle and a paper with its seasons. */
function closed(g, s, x, y, words, fibre, metal) {
  const c = new Group(); put(c, solid(SIDE - 2, 200, 16, fibre, 3), 0, 0, 14); for (const a of [0, 1]) for (const b of [0, 1]) put(c, solid(13, 13, 5, metal, 2.6), a * (SIDE - 14.6) - 0.2, b * 187.4 - 0.2, 16)
  put(c, slab(74, 12, 7, matter({ color: '#4a2a1a', surface: 'leather', rough: 0.5, relief: 1, ...near }), 6, { bevel: 3 }), 62, 152, 26); for (const a of [59, 127]) put(c, solid(12, 16, 12, metal, 2.4), a, 150, 27)
  put(c, sheet(150, 62, (q, w, h) => { P.paper(q, w, h, '#f1e5c6', 8); q.strokeStyle = '#8f3324'; q.lineWidth = 1; q.strokeRect(4, 4, w - 8, h - 8); P.text(q, 'Seasons', w / 2, 21, 14, P.F.type, INK, 'center'); P.text(q, words, w / 2, 41, 17, P.F.type, INK, 'center') }, { k: 10 }), 24, 60, 15); put(g, c, x, y, 0)
}
