// Sketch code, not product code. The final round: small tools for materials and shapes.
import { BufferAttribute, CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Matrix4, Path, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3 } from 'three'
import * as P from './paint.js'
import { matter, measured, mesh, solid, texture } from './things.js'

export const at = (x, y, z) => new Matrix4().makeTranslation(x, y, z)
export const turnX = (a) => new Matrix4().makeRotationX(a)
export const turnZ = (a) => new Matrix4().makeRotationZ(a)
export const range = (n, from, make) => Array.from({ length: n }, (_, i) => make(from + i))
export const put = (g, o, x, y, z, turn = 0) => { o.position.set(x, y, z); if (turn) o.rotation.z = turn; g.add(o); return o }
/** `near`: the thing is in front of the reader and not in the room. */
export const soft = (o) => matter({ shelf: false, ...o })
export const gloss = (color, o = {}) => soft({ color, surface: 'paint', rough: 0.34, relief: 0.25, coat: 0.7, ...o })
export const clear = (color, o = {}) => { const m = soft({ color, surface: 'paint', rough: 0.12, relief: 0.1, coat: 1, opacity: 0.72, ...o }); m.emissive.set(color); m.emissiveIntensity = 0.1; return m }
export const chrome = (o = {}) => soft({ color: '#e2e2de', surface: 'brass', rough: 0.2, metal: 0.95, relief: 0.4, ...o })
export const brassy = (o = {}) => soft({ color: '#d2a751', surface: 'brass', rough: 0.3, metal: 0.88, relief: 0.8, ...o })
export const steel = (o = {}) => soft({ color: '#c4c8ca', surface: 'brass', rough: 0.36, metal: 0.9, relief: 0.9, ...o })
export const cyl = (r, l, m, axis = 'y', r2 = r, seg = 64, open = false) => { const c = new CylinderGeometry(r, r2, l, seg, 1, open); if (axis === 'x') c.rotateZ(Math.PI / 2); if (axis === 'z') c.rotateX(Math.PI / 2); return mesh(measured(c), m) }
export const ball = (r, m, seg = 40) => mesh(measured(new SphereGeometry(r, seg, seg * 0.7)), m)
export const ring = (r, t, m, axis = 'z') => { const g = new TorusGeometry(r, t, 14, 72); if (axis === 'y') g.rotateX(Math.PI / 2); if (axis === 'x') g.rotateY(Math.PI / 2); return mesh(measured(g), m) }
export const tube = (pts, r, m, per = 12) => mesh(measured(new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3(...p))), pts.length * per, r, 14)), m)
/** A turned body. `axis` is where its upper end looks: up, or to the reader. */
export const lathe = (profile, m, axis = 'y', seg = 72) => { const up = profile[0][1] > profile.at(-1)[1] ? [...profile].reverse() : profile; const g = new LatheGeometry(up.map(([a, b]) => new Vector2(a, b)), seg); if (axis === 'z') g.rotateX(Math.PI / 2); if (axis === '-x') g.rotateZ(Math.PI / 2); return mesh(measured(g), m) }
/** A flat body with its own radius for each corner. Its origin is the lower left front corner, and it goes back by `t`. The front takes a picture. */
export function slab(w, h, t, m, r = 4, { bevel = 0.8, holes = [], seg = 5 } = {}) {
  const [tl, tr, br, bl] = Array.isArray(r) ? r : [r, r, r, r]; const b = Math.min(bevel, t / 2.2); const s = new Shape(); const [x0, y0, x1, y1] = [b, b, w - b, h - b]; const q = (v) => Math.max(0.01, v - b)
  s.moveTo(x0 + q(bl), y0); s.lineTo(x1 - q(br), y0); s.absarc(x1 - q(br), y0 + q(br), q(br), -Math.PI / 2, 0); s.lineTo(x1, y1 - q(tr)); s.absarc(x1 - q(tr), y1 - q(tr), q(tr), 0, Math.PI / 2); s.lineTo(x0 + q(tl), y1); s.absarc(x0 + q(tl), y1 - q(tl), q(tl), Math.PI / 2, Math.PI); s.lineTo(x0, y0 + q(bl)); s.absarc(x0 + q(bl), y0 + q(bl), q(bl), Math.PI, Math.PI * 1.5)
  for (const [a, c, rad, hh] of holes) { const p = new Path(); if (hh) { p.moveTo(a, c); p.lineTo(a, c + hh); p.lineTo(a + rad, c + hh); p.lineTo(a + rad, c); p.lineTo(a, c) } else p.absarc(a, c, rad, 0, Math.PI * 2, true); s.holes.push(p) }
  const g = new ExtrudeGeometry(s, { depth: Math.max(0.05, t - 2 * b), bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: seg, curveSegments: 20 }); g.translate(0, 0, -t + b)
  const p = g.attributes.position; const uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w, p.getY(i) / h)
  return mesh(measured(g), m)
}
/** A printed sheet with round corners in front of the reader or in the room. */
export const card = (w, h, paint, { r = 0, t = 0.5, k = 8, rough = 0.9, coat = 0, relief = 0.8, shelf = false, own = false } = {}) => { const m = matter({ map: texture(P.canvas(w, h, k, paint)), rough, coat, relief, shelf, own }); return r ? slab(w, h, t, m, r, { bevel: 0.15, seg: 1 }) : solid(w, h, t, m, 0) }
/** Embossed tape of a label maker, as in the 1960s: raised white letters on shiny plastic. */
export function tape(text, { w, h = 12, color = '#1d1a19', size = h * 0.66 } = {}) {
  const pace = size > 13 ? 0.61 : 0.86; const face = size > 13 ? 'Avenir Next Condensed' : 'Helvetica Neue'; const width = w ?? text.length * size * pace + 8
  return card(width, h, (x) => {
    P.rect(x, 0, 0, width, h, color); x.fillStyle = 'rgba(255,255,255,.12)'; x.fillRect(0, 0, width, 0.7); x.fillStyle = 'rgba(0,0,0,.3)'; x.fillRect(0, h - 0.6, width, 0.6)
    const t = text.toUpperCase(); let s = size; const step = () => Math.min((width - 5) / t.length, s * pace); s = Math.min(s, ((width - 5) / t.length) / (pace * 0.93))
    ;[...t].forEach((c, i) => { const a = width / 2 + (i - (t.length - 1) / 2) * step(); const b = h / 2 + s * 0.05 + (Math.sin(i * 5.3) * s) / 40; x.save(); x.shadowColor = 'rgba(255,255,255,.55)'; x.shadowBlur = 5; P.text(x, c, a, b, s, face, '#fbf8ef', 'center', 700); x.restore() })
  }, { r: 0.8, t: 0.8, k: 12, rough: 0.35, coat: 0.6, relief: 0.2 })
}
/** A thin line of thread on a round thing. */
export function helix(r, from, to, turns, wire, m) { const pts = []; for (let i = 0; i <= turns * 14; i++) { const a = (i / 14) * Math.PI * 2; pts.push([Math.cos(a) * r, from + ((to - from) * i) / (turns * 14), Math.sin(a) * r]) } return tube(pts, wire, m, 3) }
export { BufferAttribute, Group, Vector3 }
