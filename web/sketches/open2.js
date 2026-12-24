// Sketch code, not product code. Round two: the opened items in front of the reader.
import { BufferAttribute, CatmullRomCurve3, CylinderGeometry, Group, PlaneGeometry, RingGeometry, TorusGeometry, TubeGeometry, Vector3 } from 'three'
import { hash } from '../src/design/noise.ts'
import * as P from './paint.js'
import { cover, look, title, FOCUS } from './photo.js'
import { CAN, lidFace, roll, show, strapped } from './cans.js'
import { PLATFORMS, SHAPES, hub, plastic, play, ratio, sign } from './cases.js'
import { discOf, sheet } from './open.js'
import { M } from './rooms.js'
import { boxSet, matter, measured, mesh, ratingOf, solid, statusColor, texture } from './things.js'

const near = { shelf: false, own: true }
const { PEN, RED, INK, FADED, RULE } = P.INKS
const put = (g, o, x, y, z, turn = 0) => { o.position.set(x, y, z); o.rotation.z = turn; g.add(o); return o }
const metal = (color = '#b4afa3', o = {}) => matter({ color, surface: 'brass', rough: 0.42, metal: 0.85, relief: 1.8, ...near, ...o })
const flatCyl = (r, l, m, open = false) => { const c = new CylinderGeometry(r, r, l, 128, 1, open); c.rotateX(Math.PI / 2); return mesh(measured(c), m) }
const ring = (r, t, m) => mesh(measured(new TorusGeometry(r, t, 12, 128)), m)
const S1 = '#efe2c2'
/** A folded slip with the private note, under a clip of steel wire. */
function slip(g, x, y, z, turn = 0.02) {
  put(g, sheet(50, 34, (c, w, h) => { P.paper(c, w, h, '#dfeaf0', 4); c.fillStyle = 'rgba(40,60,80,.16)'; c.fillRect(0, h * 0.72, w, h); c.fillStyle = 'rgba(40,60,80,.4)'; c.fillRect(0, h * 0.72, w, 0.3); P.text(c, 'Private note', 5, 13, 7, P.F.hand, '#4d4a55', 'left', 600) }, { t: 1.1 }), x, y, z, turn)
  const pts = [[0, 0], [0, 13], [3, 16], [6, 13], [6, -3], [4, -5], [2, -3], [2, 10]].map(([a, b]) => new Vector3(a, b, 0)); put(g, mesh(measured(new TubeGeometry(new CatmullRomCurve3(pts), 60, 0.5, 8)), metal('#d0d0cc')), x + 34, y + 27, z + 1, turn)
}
/** The stamp of the rating with its brass wheel, as on the card of a book. */
function stampTool(g, x, y, z) {
  const wood = matter({ color: '#7a3f22', surface: 'leather', rough: 0.4, relief: 0.4, coat: 0.6, ...near }); const brass = M.materials.brass; put(g, flatCyl(11, 12, wood), x, y, z + 6); put(g, flatCyl(9, 3, brass), x, y, z + 13); put(g, flatCyl(5.4, 6, wood), x, y, z + 17)
  for (let i = 0; i < 28; i++) { const a = (i / 28) * 6.283; put(g, solid(1.4, 1.4, 3, brass, 0.3), x + Math.cos(a) * 9 - 0.7, y + Math.sin(a) * 9 - 0.7, z + 14.5) }
}
const line = (x, w, y) => { x.fillStyle = RULE; x.fillRect(6, y, w - 12, 0.3) }
/** The card of a film: the report that a projectionist fills in for each show. */
export const inspection = (f, lines) => (x, w, h) => {
  P.paper(x, w, h, S1, 5); x.strokeStyle = INK; x.lineWidth = 0.4; x.strokeRect(4, 4, w - 8, h - 8); P.disc(x, w / 2, 9.5, 2.4, '#3a2c1e')
  P.text(x, 'PRINT INSPECTION CARD', w / 2, 18, 5.6, 'Futura', INK, 'center', 500, 0.5); P.rect(x, 4, 23, w - 8, 0.4, INK)
  const cell = (a, b, ww, t, v) => { P.text(x, t, a + 2, b + 3.4, 2.8, 'Futura', FADED); P.text(x, v, a + 2, b + 9.4, 5, P.F.type, INK) ; void ww }
  cell(4, 23, 80, 'TITLE', f.title); P.rect(x, 4, 35.6, w - 8, 0.3, INK); cell(4, 36, 50, 'DIRECTOR', f.by); cell(w * 0.55, 36, 30, 'YEAR', String(f.year)); cell(w * 0.76, 36, 30, 'MINUTES', '104'); for (const a of [w * 0.545, w * 0.755]) P.rect(x, a, 35.6, 0.3, 13, INK); P.rect(x, 4, 48.4, w - 8, 0.3, INK)
  P.text(x, 'DATE OF SHOW', 7, 53.6, 3, 'Futura', FADED); P.text(x, 'RATING', w - 7, 53.6, 3, 'Futura', FADED, 'right'); P.rect(x, 6, 56.6, w - 12, 0.4, '#cf7a6c')
  rows(x, w, h, 64.5, lines)
}
function rows(x, w, h, from, lines) { for (let y = from, i = 0; y < h - 7; y += 8.2, i++) { line(x, w, y); const l = lines[i]; if (!l) continue; if (l.hint) P.text(x, l.hint, 7, y - 3, 5.6, P.F.hand, '#6b604f'); if (l.date) P.text(x, l.date, 7, y - 3, 6, P.F.hand, PEN, 'left', 600); if (l.rating) P.scaleOfTen(x, w * 0.42, w - 9, y - 3.2, l.rating); if (l.note) P.text(x, l.note, 7, y - 3, 6.2, P.F.hand, PEN, 'left', 600); if (l.stamp) P.stamp(x, l.stamp, 7, y - 6.4); if (l.right) P.text(x, l.right, w - 8, y - 3, 6, P.F.hand, PEN, 'right', 600) } }
/** A strip of film that comes out of the reel along a curve. Its first part is a leader in the color of the status. */
function strip(f, points, w, z) {
  const curve = new CatmullRomCurve3(points.map(([a, b]) => new Vector3(a, b, 0))); const L = curve.getLength(); const N = 120
  const c = P.canvas(L, w, 10, (x) => {
    P.rect(x, 0, 0, L, w, '#1a120e'); const lead = L * 0.42; P.rect(x, 0, 0, lead, w, statusColor('read')); P.text(x, `${f.title} – head`, 14, w / 2 + 0.4, 7.4, P.F.hand, '#fff8e4', 'left', 700)
    for (let i = 0, a = lead + 3; a < L - 12; i++, a += 12.6) { if (i === 0) x.drawImage(cover(f), 0, 330, 600, 560, a, 2.6, 11.4, w - 5.2); else { P.rect(x, a, 2.6, 11.4, w - 5.2, '#c9bda2'); x.strokeStyle = '#2a1c14'; x.lineWidth = 0.35; x.beginPath(); x.arc(a + 5.7, w / 2, 4, 0, 7); x.stroke(); P.text(x, String(((i - 1) % 8) + 2), a + 5.7, w / 2 + 0.4, 6, 'Futura', '#2a1c14', 'center', 700) } }
    for (let a = 2; a < L; a += 4.2) { P.rect(x, a, 0.7, 1.7, 1.2, '#050302'); P.rect(x, a, w - 1.9, 1.7, 1.2, '#050302') }
  })
  const g = new PlaneGeometry(1, 1, N, 1); const p = g.attributes.position; const uv = g.attributes.uv; const mm = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) { const u = (i % (N + 1)) / N; const s = i > N ? -1 : 1; const q = curve.getPointAt(u); const t = curve.getTangentAt(u); p.setXYZ(i, q.x - t.y * s * w / 2, q.y + t.x * s * w / 2, z + Math.sin(u * 3.1) * 3 + (u < 0.06 ? 0 : 0)); uv.setXY(i, u, i > N ? 0 : 1); mm[i * 2] = u * L; mm[i * 2 + 1] = s * w / 2 }
  g.setAttribute('mm', new BufferAttribute(mm, 2)); g.computeVertexNormals(); const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 0, 1)
  return mesh(g, matter({ map: texture(c), rough: 0.35, relief: 0.4, coat: 0.5, double: true, ...near }))
}
/** The lower part of a can with a reel in it. */
function openCan(r = CAN.r, label) {
  const g = new Group(); const wall = metal('#a49f92', { double: true }); put(g, flatCyl(r, 1, metal('#8d887c')), 0, 0, 0); put(g, flatCyl(r, 18, wall, true), 0, 0, 9); put(g, ring(r, 1.2, metal()), 0, 0, 18)
  const coil = P.canvas(2 * r - 16, 2 * r - 16, 8, (s, w) => { P.rect(s, 0, 0, w, w, '#1c120e'); for (let i = 0; i < 150; i++) { s.strokeStyle = `rgba(${130 + 60 * hash(i, 2, 2)},${90 + 40 * hash(i, 3, 2)},70,${0.08 + 0.26 * hash(i, 1, 2)})`; s.lineWidth = 0.24; s.beginPath(); s.arc(w / 2, w / 2, w * 0.17 + (i * w * 0.31) / 150, 0, 7); s.stroke() } })
  const R = r - 8; const film = new RingGeometry(R * 0.32, R * 0.95, 128); put(g, mesh(measured(film), matter({ map: texture(coil), rough: 0.35, relief: 0.4, coat: 0.3, ...near })), 0, 0, 11.4); put(g, flatCyl(R * 0.95, 10, matter({ color: '#1c120e', rough: 0.4, ...near }), true), 0, 0, 6)
  // The flange of the reel: a rim, spokes with round windows, and a hub.
  const m = metal('#c6c2b8'); put(g, ring(R, 1.7, m), 0, 0, 13); for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283 + 0.3; const s = solid(10, R * 0.72, 1.4, m, 0.6); s.geometry.translate(-5, R * 0.28, 0); put(g, s, 0, 0, 14.2, a) } put(g, flatCyl(R * 0.36, 1.8, m), 0, 0, 13.6)
  const lab = P.canvas(R * 0.6, R * 0.6, 10, (x, w) => { P.disc(x, w / 2, w / 2, w / 2, S1); x.strokeStyle = RED; x.lineWidth = 0.5; x.beginPath(); x.arc(w / 2, w / 2, w / 2 - 1.6, 0, 7); x.stroke(); label?.(x, w) }); const face = new RingGeometry(4, R * 0.3, 96); const uv = face.attributes.uv; const p = face.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / (R * 0.6) + 0.5, p.getY(i) / (R * 0.6) + 0.5); put(g, mesh(measured(face), matter({ map: texture(lab), rough: 0.9, ...near })), 0, 0, 14.7); put(g, flatCyl(4, 0.4, matter({ color: '#0f0a07', ...near })), 0, 0, 14.6)
  return g
}
const reelWords = (a, b) => (x, w) => { P.text(x, a, w / 2, w * 0.27, 5, P.F.type, INK, 'center'); P.text(x, b, w / 2, w * 0.75, 4.2, P.F.type, FADED, 'center') }
function lid(f, state) { const g = new Group(); put(g, flatCyl(CAN.r, 11, metal('#a49f92'), true), 0, 0, 5.5); put(g, lidFace(f, CAN.r, state, near), 0, 0, 11); return g }

const board = (color, o = {}) => matter({ color, rough: 0.95, relief: 1.5, ...near, ...o })
/** One half of an opened plastic case: a floor, a raised rim, and round corners. */
function half(w, h, color) { const g = new Group(); const m = plastic(color, near); put(g, solid(w, h, 2.4, m, 1, 3), 0, 0, 0); for (const [a, b, ww, hh] of [[0, 0, w, 3], [0, h - 3, w, 3], [0, 0, 3, h], [w - 3, 0, 3, h]]) put(g, solid(ww, hh, 7, m, 1.2, 4), a, b, 6); return g }
function clip(g, x, y, z, m) { const c = new CylinderGeometry(9, 9, 1.6, 40, 1, false, 0, Math.PI); c.rotateX(Math.PI / 2); put(g, mesh(measured(c), m), x, y, z) }
const STATES = ['Playing', 'Finished', 'All done', 'Dropped', 'Endless']
/** The card of a game in the style of the printed paper of its platform. */
export const playCard = (f, { store = 'Corner shop, Varna', copy = 'Disc', state = 1, lines }) => (x, w, h) => {
  const { on } = f; P.paper(x, w, h, '#f4f0e6', 7); P.rect(x, 0, 0, w, 15, on.c); sign(x, on.sign, 10, 7.5, 4.4, on.ink); P.text(x, 'PLAY RECORD', w - 7, 8, 5, 'Avenir Next', on.ink, 'right', 700, 0.4)
  const q = P.words(x, f.title, w - 14, 8, 'Avenir Next', { max: 1, upper: false, weight: 700 }); P.text(x, q.lines[0], 7, 23, q.size, 'Avenir Next', '#1d1d20', 'left', 700)
  P.text(x, `${f.year} · ${f.by}`, 7, 30, 4, 'Avenir Next', '#55555c', 'left', 500); P.text(x, `${copy} · ${store}`, 7, 36, 4, 'Avenir Next', '#55555c', 'left', 500)
  const cw = (w - 14) / 5; STATES.forEach((s, i) => { const a = 7 + i * cw; x.strokeStyle = '#55555c'; x.lineWidth = 0.3; x.strokeRect(a, 41, cw - 1.6, 8.6); P.text(x, s, a + (cw - 1.6) / 2, 45.5, Math.min(3.7, cw * 0.165), 'Avenir Next', i === state ? '#1d1d20' : '#77777e', 'center', i === state ? 800 : 500); if (i === state) { x.save(); x.strokeStyle = RED; x.lineWidth = 0.9; x.globalAlpha = 0.85; x.beginPath(); x.ellipse(a + (cw - 1.6) / 2, 45.4, cw * 0.54, 6, -0.06, 0, 7); x.stroke(); x.restore() } })
  P.text(x, 'PLAYED', 7, 56, 3, 'Avenir Next', '#77777e', 'left', 700); P.text(x, 'HOURS', w - 8, 56, 3, 'Avenir Next', '#77777e', 'right', 700); P.rect(x, 6, 58.6, w - 12, 0.5, on.c === '#f0f0ee' || on.c === '#e4e2dc' || on.c === '#f2f2f0' ? on.ink : on.c); rows(x, w, h, 66.5, lines)
}
const GAME_LINES = [{ hint: 'Write a line' }, { date: 'Jan – Mar 2026', right: '41' }, { date: ' ', rating: 9.25 }, { note: 'The bell puzzle took a week.' }, { note: 'Slept badly, happily.' }, { date: 'Dec 2011', right: '6' }, { date: ' ', rating: 5.5 }]
const manual = (f, w, h) => sheet(w, h, (x) => { x.drawImage(cover(f, w / (h - 10)), 0, 0, w, h - 10); P.rect(x, 0, h - 10, w, 10, f.on.c); sign(x, f.on.sign, 8, h - 5, 3, f.on.ink); P.text(x, 'Instruction booklet', w - 5, h - 4.8, 4.4, 'Avenir Next', f.on.ink, 'right', 600); P.wear(x, w, h, f.seed, 1.2); x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(2.2, 0, 0.4, h) }, { t: 2.4, rough: 0.4 })
const gameDisc = (f) => discOf((x, w) => { const c = cover(f, ratio(f), false); const s = c.width; x.drawImage(c, 0, Math.min(c.height - s, FOCUS[f.scene].v * c.height), s, s, 0, 0, w, w); x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(0, w * 0.66, w, w * 0.34); title(x, f, w / 2, w * 0.7, w * 0.6, 14, 1); sign(x, f.on.sign, w / 2, w * 0.14, 6, '#ffffff'); P.text(x, 'DISC 1', w * 0.17, w * 0.5, 3.6, 'Avenir Next', '#fff', 'center', 700) })

const EPISODES = { weather: [{ count: 10, seen: 10, rating: 8.5, date: 'Mar 2025' }, { count: 10, seen: 10, rating: 9, date: 'Jun 2025', note: 'The flood!' }, { count: 12, seen: 12, rating: 7.75, date: 'Dec 2025' }, { count: 10, seen: 4, date: 'now' }, { count: 8, seen: 0 }] }
/** The punch card of a long series: one line for each season, with up to 26 holes. */
export const longCard = (s, counts) => (x, w, h) => {
  P.paper(x, w, h, S1, 6); P.text(x, `${s.n} seasons · ${s.year} – ${s.year + s.n - 1}`, w / 2, 7, 3.8, P.F.type, INK, 'center'); P.text(x, s.title, w / 2, 13, 5.6, P.F.type, INK, 'center'); P.rect(x, 5, 18, w - 10, 0.35, '#cf7a6c')
  const step = (h - 24) / s.n; const p = Math.min(4.9, (w - 62) / 24)
  for (let i = 0; i < s.n; i++) { const y = 20 + (i + 0.5) * step; const n = counts[i]; const seen = Math.round(Math.max(0, Math.min(1, s.seen - i)) * n); P.text(x, String(i + 1), 9, y + 0.3, 4.4, P.F.type, INK, 'center')
    for (let e = 0; e < n; e++) { const a = 17 + e * p; if (e < seen) { P.disc(x, a, y, p * 0.36, '#4c3820'); x.strokeStyle = 'rgba(255,250,230,.8)'; x.lineWidth = 0.2; x.beginPath(); x.arc(a, y, p * 0.39, 0.4, 2.4); x.stroke() } else { x.strokeStyle = FADED; x.lineWidth = 0.18; x.beginPath(); x.arc(a, y, p * 0.36, 0, 7); x.stroke() } }
    if (seen) P.text(x, i < Math.floor(s.seen) ? `${['Jan', 'May', 'Oct'][i % 3]} ${2019 + Math.floor(i / 3)}` : 'now', w - 40, y, 4.8, P.F.hand, PEN, 'left', 600)
    if (i < Math.floor(s.seen)) { const r = ratingOf(700 + i * 3) || 8.25; x.save(); x.translate(w - 10, y); x.strokeStyle = RED; x.lineWidth = 0.25; x.beginPath(); x.arc(0, 0, 3.1, 0, 7); x.stroke(); const q = Math.round((r % 1) * 4); if (q) { x.lineWidth = 0.9; x.beginPath(); x.arc(0, 0, 3.1, -1.571, -1.571 + (q * Math.PI) / 2); x.stroke() } P.text(x, String(Math.floor(r)), 0, 0.3, 3.8, P.F.type, INK, 'center'); x.restore() } line(x, w, y + step / 2) }
}
/** The opened fibre case: the punch card is in the lid, and the can of the season is in the body. */
function caseOpen(g, s, card, cw, season) {
  const fibre = matter({ color: '#3a2a20', surface: 'leather', rough: 0.7, relief: 1.2, ...near }); const lining = board('#6b2a22', { surface: 'cloth', relief: 1 }); const m = metal('#b9b2a2'); const H = 206
  const tray = (x, deep) => { put(g, solid(H, H, 3, fibre, 1.4), x, -H / 2, 0); put(g, solid(H - 8, H - 8, 0.6, lining, 0), x + 4, -H / 2 + 4, 0.6); for (const [a, b, w, h] of [[0, 0, H, 5], [0, H - 5, H, 5], [0, 0, 5, H], [H - 5, 0, 5, H]]) put(g, solid(w, h, deep + 3, fibre, 1), x + a, b - H / 2, deep); for (const a of [0, 1]) for (const b of [0, 1]) put(g, solid(17, 17, 3, m, 3), x + a * (H - 16.4) - 0.3, -H / 2 + b * (H - 16.4) - 0.3, deep + 0.7) }
  tray(-214, 10); tray(8, 24); for (const y of [-62, 42]) put(g, solid(18, 26, 2, m, 1.4), -9, y, 9)
  const ch = 180; put(g, sheet(cw, ch, card, { k: 10 }), -214 + (H - cw) / 2, -ch / 2, 2.4, -0.006); const web = matter({ color: statusColor(s.status), surface: 'cloth', rough: 0.85, relief: 1.2, ...near })
  const f = { ...s, title: `Season ${season}`, by: s.title, seed: s.seed + season }; put(g, lid(f, 'crop'), 8 + H / 2, 0, 9)
  // One tab for each season at the edge of the body. A press brings the can of this season to the top.
  const n = s.n; const th = Math.min(20, (H - 40) / n); for (let i = 0; i < n; i++) { const on = i + 1 === season; put(g, sheet(on ? 19 : 14, th - 1.6, (x, w, h) => { P.paper(x, w, h, on ? '#f6ecd2' : ['#c9a86a', '#b98d5a', '#c4b184'][i % 3], 30 + i); P.text(x, String(i + 1), w - 6.5, h / 2 + 0.3, Math.min(8, h * 0.8), P.F.type, INK, 'center') }, { t: 1 }), 8 + H - 3, H / 2 - 19 - (i + 1) * th, 25.6 + (on ? 1.4 : 0)) }
  // The open strap hangs down at the lower edge.
  put(g, solid(14, 26, 1.6, web, 0.4), 60, -H / 2 - 24, 25); put(g, solid(14, 26, 1.6, web, 0.4), 150, -H / 2 - 24, 25); for (const [a, b, w, h] of [[-3, -6, 20, 3], [-3, 6, 20, 3], [-3, -6, 3, 14], [14, -6, 3, 14]]) put(g, solid(w, h, 3, m, 1), 60 + a, -H / 2 - 24 + b, 27)
}
export const opened2 = {
  film(g) {
    const f = { ...roll(0), scene: 'desert' }; put(g, lid(f, 'crop'), -166, 14, 0, 0.02); const base = openCan(CAN.r, reelWords(f.title, 'Reel 1 of 1')); put(g, base, 24, 14, 0); put(g, strip(f, [[-244, -112], [-150, -116], [-76, -98], [-10, -70], [44, -58], [84, -40]], 16, 21), 0, 0, 0)
    put(g, sheet(130, 206, inspection(f, [{ hint: 'Write a line' }, { date: '3 Oct 2026', rating: 8.75 }, { note: 'Rain on the lens. Still the' }, { note: 'best last minute of all.' }, { date: 'May 2019', rating: 8 }, { note: 'The ferry scene!' }, { date: '1998', rating: 7 }]), { k: 11 }), 112, -102, 25, -0.012); slip(g, 104, -120, 27); stampTool(g, 222, -108, 26)
  },
  seriesCase(g) { const s = show(0); caseOpen(g, s, (x, w, h) => P.punchCard(x, w, h, { title: s.title, sub: '5 seasons · 2009 – 2014', seasons: EPISODES.weather }), 160, 4) },
  seriesLong(g) { const s = show(5); caseOpen(g, s, longCard(s, Array.from({ length: 20 }, (_, i) => [22, 24, 22, 23, 13, 22, 24, 22][i % 8])), 194, 13) },
  seriesShort(g) { const s = show(3); caseOpen(g, s, (x, w, h) => P.punchCard(x, w, h, { title: s.title, sub: '1 season · 2021', seasons: [{ count: 6, seen: 2, date: 'now' }] }), 160, 1) },
  seriesStrap(g) {
    const s = show(0); const st = strapped(0, { s, shelf: false, own: true }); st.position.set(-228, -90, 0); g.add(st); const f = { ...s, title: 'Season 4', by: s.title, seed: s.seed + 4 }; put(g, lid(f, 'crop'), -36, 2, 0, -0.02)
    put(g, sheet(160, 200, (x, w, h) => P.punchCard(x, w, h, { title: s.title, sub: '5 seasons · 2009 – 2014', seasons: EPISODES.weather }), { k: 10 }), 66, -100, 1, -0.01)
  },
  seriesDiscs(g) {
    const s = show(0); const b = boxSet(0, { own: true, shelf: false }); put(g, b, -226, -97, 0); const c = half(142, 192, '#23262c'); put(g, c, -136, -96, 0); put(g, hub(plastic('#2c3036', near)), -65, 8, 3); put(g, gameDisc({ ...s, title: 'Season 4', on: PLATFORMS.pc, shape: SHAPES.keep }), -65, 8, 4, -0.1); put(g, sheet(118, 24, (x, w) => { P.paper(x, w, 24, S1, 2); P.text(x, 'Season 4 · disc 1 of 2', w / 2, 12.4, 6, P.F.type, INK, 'center') }), -124, -90, 3)
    put(g, sheet(200, 194, (x, w, h) => P.punchCard(x, w, h, { title: s.title, sub: '5 seasons · 2009 – 2014', seasons: EPISODES.weather }), { k: 9 }), 24, -97, 1, -0.01)
  },
  gameDisc(g) { const f = { ...play(3, 'ps2'), scene: 'dragon', year: 2004 }; discCase(g, f, playCard(f, { lines: GAME_LINES })) },
  gameDigital(g) {
    const f = { ...play(24, 'switch'), scene: 'sky', year: 2023 }; const { w, h } = f.shape; caseHalves(g, f, playCard(f, { copy: 'Digital', store: 'Harbor Store', state: 0, lines: [{ hint: 'Write a line' }, { date: 'Nov 2026 – now', right: '12' }, { note: 'One more island.' }] }), '#aeb4b7'); const cx = right(f)
    put(g, sheet(w0(f) - 18, 92, (x, a, b) => { P.paper(x, a, b, '#f4ecd8', 3); P.rect(x, 0, 0, a, 14, f.on.c); sign(x, f.on.sign, 9, 7, 4, '#fff'); P.text(x, 'NO DISC, NO CARD', a - 5, 7.4, 4.6, 'Avenir Next', '#fff', 'right', 700); P.text(x, 'This copy is digital.', a / 2, 26, 5.6, P.F.type, INK, 'center'); P.text(x, 'Store', 7, 40, 3.6, P.F.type, FADED); P.text(x, 'Harbor Store', a - 7, 40, 5.4, P.F.hand, PEN, 'right', 600); line(x, a, 44); P.text(x, 'Bought', 7, 52, 3.6, P.F.type, FADED); P.text(x, '4 Nov 2026', a - 7, 52, 5.4, P.F.hand, PEN, 'right', 600); line(x, a, 56); for (let i = 0; i < 24; i++) P.disc(x, (i + 0.5) * (a / 24), 66, 0.7, '#8a7a5a'); P.text(x, 'VOUCHER', a / 2, 79, 11, 'Avenir Next', f.on.c, 'center', 800, 1.4) }, { t: 0.8 }), cx - (w0(f) - 18) / 2, -h / 2 + 46, 4, 0.02)
    void w
  },
  gameCart(g) {
    const f = { ...play(6, 'cart'), scene: 'mascot', year: 1993 }; const { h, d } = f.shape; const card = matter({ map: texture(P.canvas(d, h, 8, (x) => { x.drawImage(cover(f, d / (h - 13)), 0, 13, d, h - 13); P.rect(x, 0, 0, d, 13, f.on.c); sign(x, f.on.sign, 9, 6.5, 4, f.on.ink); P.wear(x, d, h, f.seed, 2.6) })), rough: 0.55, relief: 1.4, ...near }); const e = board('#b01c28')
    put(g, solid(d, h, 26, [e, e, e, e, card, e], 0.8), -224, -98, 0, 0.012); put(g, solid(d - 6, 24, 0.8, [e, e, e, e, board('#cdbd97'), e], 0), -223, 81, 1, 0.012); for (const [x, t] of [[-240, 0.3], [-100, -0.3]]) put(g, solid(14, 20, 0.8, board('#cdbd97'), 0), x + (t > 0 ? 6 : 0), 78, -2, t)
    // The tray of gray pulp with the cartridge.
    const pulp = board('#a39a8a', { surface: 'cloth', relief: 0.7 }); put(g, solid(140, h, 4, pulp, 2), -84, -92, 0); for (const [a, b, w, hh] of [[0, 0, 140, 12], [0, h - 12, 140, 12], [0, 0, 11, h], [129, 0, 11, h], [0, 62, 140, 9]]) put(g, solid(w, hh, 18, pulp, 3, 4), -84 + a, -92 + b, 18)
    const sh = matter({ color: '#a7a9ae', surface: 'paint', rough: 0.55, relief: 0.35, coat: 0.15, ...near }); const c = new Group(); put(c, solid(112, 88, 17, sh, 5, 5), 0, 0, 0); for (let i = 0; i < 6; i++) for (const x of [5, 97]) put(c, solid(10, 3, 1.6, sh, 0.6), x, 14 + i * 9, 0.8); put(c, solid(74, 62, 0.6, matter({ map: texture(P.canvas(74, 62, 12, (x, w, hh) => { const q = cover(f, 0.72, false); x.drawImage(q, 0, q.height * 0.12, q.width, (q.width * hh) / w, 0, 0, w, hh); title(x, f, w / 2, hh * 0.66, w * 0.9, 13, 1); P.rect(x, 0, 0, w, 7, f.on.c); sign(x, f.on.sign, 6, 3.5, 2.4, '#fff'); P.wear(x, w, hh, 3, 1.4) })), rough: 0.5, coat: 0.5, relief: 0.5, ...near }), 0), 19, 16, 0.5); put(g, c, -70, -14, 20)
    put(g, manual(f, 104, 46), -66, -78.5, 7, 0.012); put(g, sheet(136, 196, playCard(f, { copy: 'Cartridge, with box', store: 'Flea market', state: 2, lines: [{ hint: 'Write a line' }, { date: 'Summer 1994', right: '60' }, { date: ' ', rating: 10 }, { note: 'Every star. Twice.' }, { date: 'Apr 2024', right: '9' }, { date: ' ', rating: 8.5 }, { note: 'My thumbs forgot nothing.' }] }), { k: 10 }), 74, -98, 1, -0.01); slip(g, 160, -114, 3)
  },
}
const w0 = (f) => f.shape.d
const right = (f) => -f.shape.d * 0.5 + 58 + f.shape.w + f.shape.d
/** Left: the booklet that slid out. Middle: the play card under the clips of the lid. Right: the place of the disc. */
function caseHalves(g, f, card, color) {
  const { h, d, w } = f.shape; const x0 = -d * 0.5 + 58 - d / 2 - d / 2 + d / 2; const y = -h / 2; const m = plastic(color, near); put(g, half(d, h, color), x0, y, 0); put(g, half(d, h, color), x0 + d + w, y, 0); put(g, solid(w + 1, h - 1, 1.6, m, 0.6), x0 + d - 0.5, y + 0.5, -0.6)
  put(g, manual(f, d - 14, h - 12), x0 - d - 2, y + 6, 0, 0.022); put(g, sheet(d - 10, h - 9, card, { k: 11 }), x0 + 5, y + 4.5, 3.4); for (const q of [0.24, 0.76]) for (const s of [0, 1]) { const c = new CylinderGeometry(7, 7, 1.3, 40, 1, false, s ? Math.PI : 0, Math.PI); c.rotateX(Math.PI / 2); put(g, mesh(measured(c), m), x0 + (s ? d - 3.6 : 3.6), y + h * q, 5.4) }
  slip(g, x0 + d - 62, y - 9, 6.5, -0.02)
}
function discCase(g, f, card) { caseHalves(g, f, card, f.on.case); const cx = right(f); const cy = 10; const m = plastic(f.on.case, near); put(g, ring(62.5, 1.1, m), cx, cy, 2.6); put(g, hub(m), cx, cy, 2.4); put(g, gameDisc(f), cx, cy, 3.2, -0.14); put(g, solid(34, 40, 3, m, 2), cx + f.shape.d / 2 - 44, -f.shape.h / 2 + 7, 4.6); put(g, solid(26, 32, 0.6, matter({ color: '#0b0c10', ...near, rough: 0.6 }), 0), cx + f.shape.d / 2 - 40, -f.shape.h / 2 + 11, 5) }
export { look, clip, slip, stampTool, lid, openCan, rows, manual, gameDisc, metal, board, near }
