// Sketch code, not product code. The reviews of a series: the card of one season in its can, and the card of the whole series behind the head of the strip.
// Both cards have one place: the lower row, at the right of the strip. So no card covers the strip.
import * as P from './paint.js'
import { Group, put, slab } from './kit3.js'
import { show } from './cans.js'
import { lid, openCan, slip, stampTool } from './open2.js'
import { sheet } from './open.js'
import { GAP, openSeries } from './layout3.js'
import { SEASON, near, place as hole, rate } from './series3.js'
import { matter } from './things.js'

const { PEN, INK, FADED, RULE } = P.INKS
export const CARD = { w: 246, h: 200 }
const SEASONS = [{ count: 10, seen: 10, rating: 8.5, date: 'Mar 2025', note: true }, { count: 10, seen: 10, rating: 9, date: 'Jun 2025' }, { count: 12, seen: 12, rating: 7.75, date: 'Dec 2025', note: true }, { count: 10, seen: 4, date: 'now', next: true }, { count: 8, seen: 0 }]
/** The card of a season or of a series: lines, as on the inspection card of a film. The newest line is at the top. No text on it is smaller than 9 mm. */
const card = ({ title, sub, lines, episodes }) => (x, w, h) => {
  P.paper(x, w, h, '#efe2c0', 5); x.strokeStyle = INK; x.lineWidth = 0.5; x.strokeRect(4, 4, w - 8, h - 8)
  P.text(x, title, 12, 17, 15, P.F.old, INK, 'left', 600); P.text(x, sub, w - 12, 18, 9.4, P.F.type, FADED, 'right'); P.rect(x, 4, 28, w - 8, 0.5, INK); let y = 45
  if (episodes) { P.text(x, 'Episodes', 12, 38, 9.4, P.F.type, FADED); for (let e = 0; e < episodes.count; e++) hole(x, 72 + e * Math.min(14, 164 / episodes.count), 38, 4.9, e < episodes.seen); P.rect(x, 4, 48, w - 8, 0.5, '#cf7a6c'); y = 65 }
  for (let i = 0; y < h - 6; i++, y += 17.6) { P.rect(x, 10, y, w - 20, 0.35, RULE); const l = lines[i]; if (!l) continue; if (l.hint) P.text(x, l.hint, 12, y - 5.4, 10, P.F.hand, '#6b604f'); if (l.date) P.text(x, l.date, 12, y - 5.4, 12, P.F.hand, l.pencil ? '#5b5650' : PEN, 'left', 700); if (l.rating) rate(x, w - 22, y - 8.4, l.rating); if (l.note) P.text(x, l.note, 12, y - 5.4, 11.4, P.F.hand, l.pencil ? '#5b5650' : PEN, 'left', 600) }
}
const total = 303 + GAP + CARD.w + 26
const place = (g) => put(g, new Group(), -total / 2 + 303 / 2, 0, 0)
function lay(g, o, words) { const x = o.left + o.wide + GAP; const y = o.y1 + (o.h - CARD.h) / 2; put(g, sheet(CARD.w, CARD.h, card(words), { k: 11 }), x, y, 6); const n = new Group(); n.scale.setScalar(1.4); slip(n, 0, 0, 0, 0.02); put(g, n, x + CARD.w - 78, y + 4, 8); stampTool(g, x + CARD.w + 15, y + CARD.h - 24, 5) }
/** Season 3 is open, and its card has the episodes, one entry for each showing with its end date, rating, and review, and the private note. The strip is the overview, and it punches the next episode: the lower part of its can stays in its place, the lid with the poster lies at its right, and the card lies below the lid. */
export function seasonReview(root) {
  const g = place(root); const s = show(0); const o = openSeries(g, s, SEASONS, { chosen: 3, years: '2009 – 2014', note: true, drawCan: (q, f, no, x, y) => { put(q, openCan(SEASON.d / 2, (c, w) => { P.text(c, String(no), w / 2, w * 0.3, 11, P.F.type, INK, 'center', 600) }), x, y, 0); put(q, lid({ ...f, title: `Season ${no}`, by: f.title, seed: f.seed + no }, 'crop'), x + SEASON.d + GAP + 20, y, 0, 0.02) } })
  lay(g, o, { title: 'Season 3', sub: 'The Weather Station', episodes: { count: 12, seen: 12 }, lines: [{ hint: 'Write a line' }, { date: '14 Dec 2025', rating: 7.75 }, { note: 'Slower than I remembered. The lighthouse' }, { note: 'is still the best hour of the show.' }, { date: '2 Apr 2019', rating: 8.5 }, { note: 'All of it in one rainy week.' }] })
}
/** The card of the whole series is out. The user still watches it, so its open line is in pencil and has no date. The can of the current season stays closed. The mark on the head is the place that the user pressed. */
export function seriesReview(root) {
  const g = place(root); const s = show(0); const o = openSeries(g, s, SEASONS, { chosen: 4, years: '2009 – 2014', note: true })
  lay(g, o, { title: 'The whole series', sub: 'The Weather Station', lines: [{ hint: 'Write a line' }, { date: 'So far', rating: 8.25, pencil: true }, { note: 'It gets better when it gets slower.', pencil: true }, { note: 'Watch it in winter, one episode a night,', pencil: true }, { note: 'and don’t read about season 4.', pencil: true }] })
  // A tongue of the card stays behind the head of the strip, so the reader sees where the card came from.
  put(g, slab(GAP + 14, 24, 0.6, matter({ color: '#efe2c0', rough: 0.95, ...near }), 1, { bevel: 0.1, seg: 1 }), o.left + o.wide - 12, o.y1 + o.h - 37, 5)
}
