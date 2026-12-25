// Sketch code, not product code. The status cloth as a real part of a case, a film can, and the case of a series. All sizes are millimeters.
import * as P from './paint.js'
import { BufferAttribute, Group, lathe, put, slab, steel } from './kit3.js'
import { CAN, can3, roll3 } from './cans3.js'
import { show } from './cans.js'
import { play } from './cases.js'
import { turnOut } from './face4.js'
import { case3, hub3 } from './games3.js'
import { near, openCan } from './open2.js'
import { caseOpen3, disc3, leader } from './open3.js'
import { sheet } from './open.js'
import { travelCase } from './series3.js'
import { CARD5, record, statusCard } from './status5.js'
import { S, matter, solid, statusColor } from './things.js'

void BufferAttribute
const COLOR = { Playing: 'reading', Completed: 'read', 'Not played': 'unread', Postponed: 'postponed', Watching: 'reading', Watched: 'read' }
const own = (make) => { const b = S.bare; S.bare = true; const r = make(); S.bare = b; return r }
/** Woven ribbon: fine ribs across, a firm edge at both sides. `stitch`: the distance of the stitched end from the left. `up`: the ribbon runs up. */
function weave(l, w, color, { word, stitch, up = false } = {}) {
  const paint = (x) => { if (up) { x.translate(0, l); x.rotate(-Math.PI / 2) } P.rect(x, 0, 0, l, w, color); for (let a = 0; a < l; a += 0.9) { P.rect(x, a, 0, 0.42, w, 'rgba(0,0,0,.2)'); P.rect(x, a + 0.45, 0, 0.25, w, 'rgba(255,255,255,.13)') } for (const b of [0, w - 0.9]) { P.rect(x, 0, b, l, 0.9, color); P.rect(x, 0, b ? b : 0.8, l, 0.14, 'rgba(0,0,0,.35)') }
    if (stitch !== undefined) { x.strokeStyle = '#f6efe0'; x.lineWidth = 0.42; x.setLineDash([1.3, 0.7]); for (const s of [stitch, stitch + 1.5]) { x.beginPath(); x.moveTo(s, 0.9); x.lineTo(s, w - 0.9); x.stroke() } x.setLineDash([]) } if (word) P.text(x, word, l / 2 + 2.5, w / 2 + 0.3, 6.3, 'Avenir Next', '#ffffff', 'center', 700) }
  return up ? sheet(w, l, paint, { t: 0.9, k: 22, rough: 0.7 }) : sheet(l, w, paint, { t: 0.9, k: 22, rough: 0.7 })
}
const W = 10
const rivet = (g, x, y, z) => { put(g, lathe([[0, 1.3], [1.5, 1.1], [2.5, 0]], steel({ rough: 0.24 }), 'z', 40), x, y, z); put(g, solid(1.1, 1.1, 0.2, matter({ color: '#3c4246', ...near }), 0), x - 0.55, y - 0.55, z + 1.4) }
/** The end that the hand pulls: folded and stitched. */
const pull = (g, x, y, z, t, l = 45) => { const c = statusColor(COLOR[t]); put(g, weave(l, W, c, { word: t, stitch: 5.2 }), x, y, z); put(g, solid(6.4, W, 0.8, matter({ color: c, surface: 'cloth', rough: 0.7, ...near }), 0.4), x - 0.1, y, z - 0.9) }
/** The end at the spine: a loop that stands 5 mm above the case. */
const flag = (g, x, y, z, w, name) => put(g, weave(9, w, statusColor(name), { stitch: 1.2, up: true }), x, y - 4, z)
/** Shut cases on a shelf, and one with the cover to the reader. */
export function shut() {
  const g = new Group(); let a = -100; put(g, solid(260, 12, 170, matter({ color: '#1d1f21', rough: 0.6, ...near }), 1), -118, -107, 8)
  for (const [i, platform, s] of [[3, 'ps2', 'reading'], [5, 'ps2', 'read'], [7, 'x360', 'unread'], [2, 'ps3', 'read'], [9, 'ps4', 'postponed']]) { const c = own(() => case3(i, { platform, shelf: false, own: true, k: 16 })); put(g, c, a, -95, 0); const { w, h } = c.userData; flag(g, a + w / 2 - 3.5, h - 95, -3.4, 7, s); a += w + 1 }
  const o = turnOut(own(() => case3(11, { platform: 'ps2', front: true, shelf: false, own: true, k: 12 }))); put(g, o, -12, -95, -2); put(g, weave(17, W, statusColor('reading'), { stitch: 12 }), -12 + o.userData.w - 8, 68, -3); return g
}
const TOP = 66
const f = { ...play(3, 'ps2'), scene: 'realm', year: 2004 }
/** The open case. `out`: how far the status card is out. */
function opened(g, word, chosen) {
  const { h, d, w } = f.shape; const o = caseOpen3(g, f, record(), { well: [d / 2, h / 2 + 14], alone: true }); put(g, disc3(f), o.cx, 14, 0.8, -0.14); put(g, hub3(o.m), o.cx, 14, 1.8, 0.5); const x0 = o.left - d - w; const c = statusColor(COLOR[word]); const dark = matter({ color: '#050608', rough: 1, ...near }); const top = o.y + h; const sx = o.left - w / 2 - W / 2
  // The end at the spine: it comes from behind the card, turns up below a steel guide, and leaves through the notch. It goes in while the card is out.
  put(g, solid(3.4, W + 2, 0.3, dark, 0), o.left - w - 3.3, TOP - 1, 5.1); put(g, solid(W + 2.4, 5, 0.4, dark, 0), sx - 1.2, top - 5, 0.6); if (!chosen) { put(g, weave(sx - (o.left - w - 9) + W, W, c), o.left - w - 9, TOP, 5.5); put(g, weave(top + 5 - TOP, W, c, { up: true, stitch: top - TOP + 0.6 }), sx, TOP, 6.1) }
  put(g, solid(W + 3.6, 3.4, 1, steel({ rough: 0.24 }), 0.5), sx - 1.8, top - 12, 7.2)
  // The free end: it leaves through a slot in the wall of the lid.
  put(g, solid(3.4, W + 2, 0.4, dark, 0), x0, TOP - 1, 5.1)
  if (chosen) { put(g, sheet(CARD5.w, CARD5.h, statusCard(chosen), { k: 12 }), x0 - CARD5.w + 8, -84, -4); pull(g, x0 - CARD5.w - 31, TOP, -2, word); rivet(g, x0 - CARD5.w + 11, TOP + W / 2, -1.8) } else pull(g, x0 - 45 + 3, TOP, 5.6, word)
}
const FILMS = [['Not watched', 'unread'], ['Watching', 'reading'], ['Watched', 'read'], ['Postponed', 'postponed'], ['Dropped', 'dropped']].map(([t, c]) => [t, statusColor(c)])
const SERIES = [['Not started', FILMS[0][1]], ...FILMS.slice(1), ['Waiting', '#6c5a9e']]
const look = (list, tint) => ({ list, tint, own: [['With Jo', '#1f8a86'], ['Winter', '#b5562b']] })
export const cloths = {
  shut: (g) => { g.add(shut()) },
  open: (g) => opened(g, 'Playing'), out: (g) => opened(g, 'Playing', 'Completed'), back: (g) => opened(g, 'Completed'),
  can: (g) => { let a = -62; put(g, solid(260, 14, 190, matter({ color: '#5a3520', rough: 0.6, ...near }), 1), -130, -CAN.r - 14, 8); for (const i of [0, 1, 2, 3, 4]) { const c = can3(i, { shelf: false, own: true, k: 12 }); put(g, c, a, -CAN.r, 0); a += c.userData.w + 1 } },
  canOut: (g) => { put(g, openCan(CAN.r, (x, w) => P.text(x, 'Reel 1', w / 2, w * 0.25, 3.6, P.F.type, '#241a12', 'center')), 70, 6, 0); put(g, sheet(CARD5.w, CARD5.h, statusCard('Watched', look(FILMS, '#c94c14')), { k: 12 }), -138, -62, -6); put(g, leader({ ...roll3(3), title: 'Watching', status: 'reading' }, [[-196, -60], [-130, -64], [-60, -72], [20, -84], [84, -86], [116, -62], [130, -34]], [70, 6]), 0, 0, 0); rivet(g, -133, -57.5, 3); rivet(g, -88, -60.5, 3) },
  series: (g) => { const c = travelCase({ ...show(0) }, { shelf: false, own: true }); put(g, solid(260, 14, 190, matter({ color: '#5a3520', rough: 0.6, ...near }), 1), -130, -114, 8); put(g, c, -c.userData.w / 2, -100, 0) },
  seriesOut: (g) => { const c = travelCase({ ...show(0) }, { shelf: false, own: true }); const { w } = c.userData; put(g, c, -150, -100, 0); const x = -150 + w; put(g, sheet(CARD5.w, CARD5.h, statusCard('Waiting', look(SERIES, '#8a5a24')), { k: 12 }), x - 6, -86, -8); put(g, weave(150, 11, statusColor('reading'), { stitch: 143, word: 'Watching' }), x, 76, -3); for (const a of [6, 112]) rivet(g, x + a, 81.5, -2.8) },
}
void slab
