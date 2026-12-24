// Sketch code, not product code. The lever of the games: a small digital panel, as the terminals in spy games of about 2000.
import { MeshBasicMaterial, MeshPhysicalMaterial, PointLight } from 'three'
import * as P from './paint.js'
import { Group, chrome, clear, cyl, gloss, lathe, put, range, ring, slab, soft, steel, tube } from './kit3.js'
import { reflect } from './gloss3.js'
import { S, solid, texture } from './things.js'

/** A light part keeps its brightness in the dark. */
const bright = (c, k) => { const m = new MeshBasicMaterial({ color: c }); m.color.multiplyScalar(k); return m }
const GREEN = '#7dffa6'
const AQUA = '#17a9b8'
const MONO = 'Menlo'
/** The screen in phosphor green. `row` can have a fraction: then the picture is a moment of the move. `total` rows are in the library. */
export const screen3 = ({ row = 4, total = 53, small = false, moving = 0 } = {}) => (x, w, h) => {
  P.rect(x, 0, 0, w, h, '#04140c'); const glow = x.createRadialGradient(w / 2, h * 0.45, 4, w / 2, h * 0.45, h * 0.7); glow.addColorStop(0, 'rgba(40,150,90,.34)'); glow.addColorStop(1, 'rgba(0,20,10,0)'); x.fillStyle = glow; x.fillRect(0, 0, w, h)
  x.shadowColor = GREEN; x.shadowBlur = 9; const at = Math.round(row)
  if (small) P.text(x, `${at}/${total}`, w / 2, h / 2 + 0.7, 14, MONO, GREEN, 'center', 700)
  else {
    const base = h - 18; x.strokeStyle = 'rgba(125,255,166,.14)'; x.lineWidth = 0.25; for (let a = 4; a < w; a += 6) { x.beginPath(); x.moveTo(a, 2); x.lineTo(a, base); x.stroke() } for (let b = 3; b < base; b += 6) { x.beginPath(); x.moveTo(2, b); x.lineTo(w - 2, b); x.stroke() }
    // The rows of the library. The two bright ones are the rows in the view, and the frame around them never moves.
    const step = 8.6; const mid = base * 0.47; const L = 9; const R = w - 9; x.save(); x.beginPath(); x.rect(0, 2, w, base - 4); x.clip()
    for (let i = Math.floor(row) - 6; i < row + 8; i++) { if (i < 1 || i > total) continue; const y = mid + (i - row - 0.5) * step; const on = Math.abs(i - row - 0.5) < 0.95; x.globalAlpha = on ? 1 : 0.42; P.rect(x, L, y + 2.6, R - L, 0.7, GREEN); for (let q = 0; q < 4; q++) { const cw = (R - L) / 4; const full = (((i * 7 + q * 5) % 9) + 3) / 12; P.rect(x, L + q * cw + 0.8, y - 2.6, (cw - 1.6) * full, 4.4, GREEN) } if (moving) { x.globalAlpha *= 0.3; P.rect(x, L, y + 2.6 - moving * 3, R - L, 2.6, GREEN) } }
    x.restore(); x.globalAlpha = 1; x.strokeStyle = GREEN; x.lineWidth = 0.9; for (const [a, d] of [[4.6, 1], [w - 4.6, -1]]) { x.beginPath(); x.moveTo(a + d * 3.4, mid - step - 1); x.lineTo(a, mid - step - 1); x.lineTo(a, mid + step + 1); x.lineTo(a + d * 3.4, mid + step + 1); x.stroke() }
    if (moving) for (let i = 0; i < 3; i++) { x.globalAlpha = 1 - i * 0.28; const y = moving > 0 ? 9 + i * 5 : base - 9 - i * 5; P.poly(x, [[w / 2 - 4.4, y + moving * 2], [w / 2, y - moving * 2], [w / 2 + 4.4, y + moving * 2]], GREEN) } x.globalAlpha = 1
    // The bar at the right is the complete library, and the bright part is the view.
    P.rect(x, w - 2.9, 4, 0.5, base - 8, 'rgba(125,255,166,.5)'); P.rect(x, w - 3.5, 4 + ((base - 14) * (row - 1)) / (total - 1), 1.7, 6, GREEN); P.rect(x, 2, base, w - 4, 0.6, GREEN); P.text(x, `${at} / ${total}`, w / 2, h - 8.4, 13.6, MONO, GREEN, 'center', 700)
  }
  x.shadowBlur = 0; for (let b = 0; b < h; b += 0.9) P.rect(x, 0, b, w, 0.32, 'rgba(0,8,4,.42)'); const v = x.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, h * 0.78); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,10,5,.7)'); x.fillStyle = v; x.fillRect(0, 0, w, h)
}
const hex = (g, x, y, z, m, r = 2.7) => { put(g, cyl(r, 1.8, m, 'z', r, 6), x, y, z + 0.8); put(g, cyl(r * 0.5, 0.4, soft({ color: '#101416', rough: 1 }), 'z', r * 0.5, 6), x, y, z + 1.8) }
/** A key of clear plastic with a lamp below it. `dir`: 1 is up, and -1 is down. */
function key(g, x, y, z, w, h, dir, dark) { put(g, slab(w + 3, h + 3, 2, dark, 4.4), x - 1.5, y - 1.5, z + 0.6); const m = clear(AQUA, { opacity: 0.96 }); m.emissive.set('#23d4e6'); m.emissiveIntensity = S.night ? 2.4 : 0.3; put(g, slab(w, h, 6, m, 3.6, { bevel: 2, seg: 6 }), x, y, z + 5.4); const t = cyl(h * 0.3, 0.5, bright('#f2ffff', S.night ? 4 : 1), 'z', h * 0.3, 3); t.rotation.z = dir > 0 ? Math.PI : 0; t.castShadow = false; put(g, t, x + w / 2, y + h / 2 - dir * h * 0.05, z + 5.8, t.rotation.z) }
/** The panel. Its origin is its lower left front corner. */
export function panel3({ small = false, row = 4, total = 53, moving = 0 } = {}) {
  const g = new Group(); const w = small ? 48 : 64; const h = small ? 88 : 196; const T = small ? 18 : 26; const silver = reflect(gloss('#c3c9cc', { rough: 0.34, coat: 0.8 }), { power: 0.9, key: 'silver' }); const dark = gloss('#15191b', { rough: 0.32 }); const st = steel()
  // The body of silver sheet steel, a dark front plate, and a frame around the glass.
  put(g, slab(w, h, T, silver, 9, { bevel: 4, seg: 8 }), 0, 0, 0); put(g, slab(w - 7, h - 7, 1.6, dark, 6.4, { bevel: 0.7 }), 3.5, 3.5, 1); const e = small ? 5 : 6.4; for (const [a, b] of small ? [] : [[e + 1, e + 1], [w - e - 1, e + 1], [e + 1, h - e - 1], [w - e - 1, h - e - 1]]) hex(g, a, b, 1, st)
  const sw = small ? 40 : 53; const sh = small ? 23 : 102; const sx = (w - sw) / 2; const sy = h - sh - (small ? 7 : 14); put(g, slab(sw + 4, sh + 4, 3.4, silver, 5, { bevel: 1.4, holes: [] }), sx - 2, sy - 2, 3); put(g, slab(sw, sh, 1, dark, 3.4, { bevel: 0.3 }), sx, sy, 3.6)
  const pic = texture(P.canvas(sw, sh, small ? 16 : 14, screen3({ row, total, small, moving }))); const glass = reflect(new MeshPhysicalMaterial({ color: '#020805', roughness: 1, specularIntensity: 0, clearcoat: S.night ? 1 : 0.35, clearcoatRoughness: 0.03, emissive: '#ffffff', emissiveMap: pic, emissiveIntensity: S.night ? 5 : 2.4 }), { power: S.night ? 0.2 : 0.05, wave: 0, key: 'glass' })
  const f = put(g, slab(sw - 1, sh - 1, 1, glass, 3, { bevel: 0.3 }), sx + 0.5, sy + 0.5, 4.2); f.castShadow = false
  if (small) { key(g, 5, 10, 1, 17, 26, 1, dark); key(g, 26, 10, 1, 17, 26, -1, dark) } else {
    // The dial at the left moves row by row with a click. The keys at the right move while the finger is on them.
    const c = [21.4, 38]; put(g, lathe([[0, 0.8], [16, 0.8], [17, 0]], silver, 'z', 96), ...c, 1); put(g, ring(15.6, 0.7, bright('#23d4e6', S.night ? 4 : 1)), ...c, 2).castShadow = false; put(g, lathe([[0, 10.4], [9.4, 10.4], [11.6, 9.4], [12.6, 7.4], [13, 1], [13.4, 0]], chrome({ rough: 0.3 }), 'z', 96), ...c, 1.8)
    for (let i = 0; i < 40; i++) { const a = (i / 40) * 6.283; put(g, solid(1.1, 1.1, 7, st, 0.3, 1), c[0] + Math.cos(a) * 12.9 - 0.55, c[1] + Math.sin(a) * 12.9 - 0.55, 9.6, 0) } put(g, lathe([[0, 0], [2.6, 0.3], [3, 0.9], [3.4, 0.9]], dark, 'z', 40), c[0] + 5.2, c[1] + 5, 12.2)
    key(g, 41, 41, 1, 16.6, 21, 1, dark); key(g, 41, 15, 1, 16.6, 21, -1, dark)
  }
  const l = new PointLight('#5dffa0', S.night ? (small ? 9000 : 60000) : (small ? 300 : 2200), small ? 300 : 700, 2); l.position.set(w / 2, sy + sh / 2, 3.4); g.add(l); g.userData = { w, h, T }; return g
}
/** A steel tube with rings for a cable, as at a public telephone. */
export function conduit(pts, r) { const g = new Group(); const m = steel({ rough: 0.3 }); const t = tube(pts, r, m, 18); g.add(t); const curve = t.geometry.parameters?.path; if (curve) { const n = Math.floor(curve.getLength() / 2.6); for (let i = 1; i < n; i++) { const p = curve.getPointAt(i / n); const d = curve.getTangentAt(i / n); const k = ring(r, 0.75, m); k.position.copy(p); k.lookAt(p.x + d.x, p.y + d.y, p.z + d.z); g.add(k) } } return g }
const screwX = (g, x, y, z, m) => { put(g, cyl(3.4, 1.2, m, 'x'), x + 0.6, y, z); put(g, cyl(2.6, 2.6, m, 'x', 2.6, 6), x + 2.2, y, z) }
/**
 * The panel at the side of the cabinet. `side` is the outer side of the cabinet, and `x` is the left edge of the panel.
 * A steel plate with four screws is on the side. Two arms go from it to the panel, and the cable goes through a guide into the cabinet.
 */
export function leverPanel(side, x, y, o = {}) {
  const g = new Group(); const st = steel({ rough: 0.32 }); const p = panel3(o); const { h, T } = p.userData; const z = 12; put(g, p, x, y, z)
  put(g, slab(3.4, h - 34, 60, st, 1.4, { bevel: 0.8 }), side, y + 17, -8); for (const b of [y + 27, y + h - 27]) for (const c of [-22, -54]) screwX(g, side + 3.4, b, c, chrome())
  for (const b of [y + 44, y + h - 58]) { put(g, slab(x - side + 14, 15, 4, st, 2, { bevel: 1 }), side + 1, b, z - T + 4); put(g, slab(4.4, 15, 24, st, 1.4, { bevel: 0.8 }), side + 0.6, b, z - T + 4); hex(g, x - 5.4, b + 7.5, z - T + 4, chrome(), 3) }
  // The cable guide: a gland at the panel, a steel tube, and a gland in the side of the cabinet.
  const a = x + 20; const zz = z - 13; put(g, lathe([[0, 0], [7.4, 0], [7.4, 6], [5.6, 9], [0, 9]], chrome(), 'y'), a, y - 8.6, zz); g.add(conduit([[a, y - 6, zz], [a, y - 18, zz], [a - 4, y - 30, zz - 3], [a - 14, y - 38, zz - 8], [side + 12, y - 40, zz - 12], [side + 5, y - 40, zz - 13]], 4.2)); const n = lathe([[0, 0], [10, 0], [10, 3], [7, 5], [7, 10], [0, 10]], chrome(), '-x'); n.rotation.y = Math.PI; put(g, n, side, y - 40, zz - 13); return g
}
/** The small panel at the right post of the trolley. Two clamps hold it, and its cable goes into the lower end of the post. */
export function cartPanel(post, x, y, z, o = {}) {
  const g = new Group(); const st = steel({ rough: 0.32 }); const p = panel3({ small: true, row: 1, total: 4, ...o }); const { h, T } = p.userData; put(g, p, x, y, z)
  for (const b of [y + 20, y + h - 22]) { put(g, cyl(9, 11, chrome()), post, b, z - 12); put(g, slab(x - post + 6, 9, 4, st, 2, { bevel: 1 }), post, b - 4.5, z - T + 6); hex(g, post, b, z - 3, chrome(), 2.6) }
  g.add(conduit([[x + 14, y + 3, z - 9], [x + 13, y - 10, z - 9], [x + 6, y - 20, z - 10], [post + 5, y - 24, z - 12]], 2.4)); put(g, cyl(8.4, 13, chrome()), post, y - 24, z - 12); return g
}
void range
