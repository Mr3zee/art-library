// Sketch code, not product code. The lamp of the games room: a flat box of the same red sheet steel as the cabinet.
import { MeshBasicMaterial, Vector3 } from 'three'
import { WALL_Z } from '../src/world/objects/furniture.ts'
import { epochLamp } from './rooms2.js'
import { Group, clear, cyl, put, ring, soft, steel, tube } from './kit3.js'
import { HAND } from './objects3.js'
import { lacquer4 } from './gloss4.js'
import { lock4, louvers4, sheet4, silver } from './steel4.js'
import { solid } from './things.js'

/** The shade: 150 wide, 58 high, and 120 deep. Its origin is the middle of its lower edge. */
export function shade4(on) {
  // The beam of the lamp starts close to the front of the shade, so the lit shade has a darker color. The product has one color and one weaker light there.
  const g = new Group(); const m = on ? lacquer4('#5e000c', { metal: 0.75, rough: 0.5, coat: 0.04 }) : lacquer4(); const [w, h, d] = [150, 58, 120]; const glow = new MeshBasicMaterial({ color: on ? '#ffd79a' : '#1a100c' }); if (on) glow.color.multiplyScalar(1.5); const z = d / 2
  // The front is one sheet with two groups of real slits. Light comes through them.
  const face = new Group(); put(g, face, -w / 2, 0, z); const rows = 5; const step = 6.6; const y0 = 15; const cols = [[22, 40], [88, 40]]
  put(face, solid(w - 6, h - 6, 0.4, glow, 0), 3, 3, -2.2).castShadow = false
  const strips = [[0, 0, w, y0], [0, y0 + rows * step, w, h - y0 - rows * step], [0, y0, cols[0][0], rows * step], [62, y0, 26, rows * step], [128, y0, w - 128, rows * step]]; for (const [a, b, ww, hh] of strips) put(face, solid(ww, hh, 1.6, m, 0), a, b, 0)
  for (const [a, ww] of cols) for (let i = 0; i < rows; i++) { const l = new Group(); put(face, l, a, y0 + i * step, 0); put(l, solid(ww, step * 0.56, 1.6, m, 0), 0, step * 0.44, 0); louvers4(l, 0, step * 0.44, 0, ww, 1, step * 0.9, m); l.children[1].visible = false }
  for (const x of [-w / 2, w / 2 - 1.6]) put(g, sheet4(1.6, h, d - 2, m, 0.3), x, 0, z - 1); put(g, sheet4(w, h, 1.6, m, 0.3), -w / 2, 0, -z + 1.6)
  put(g, sheet4(w + 2.4, 9.6, d + 2.4, m), -w / 2 - 1.2, h, z + 1.2)
  const st = silver(); for (const [x, ww, zz, dd] of [[-w / 2, w, z, 5], [-w / 2, w, -z + 5, 5], [-w / 2, 5, z - 5, d - 10], [w / 2 - 5, 5, z - 5, d - 10]]) put(g, sheet4(ww, 5, dd, st, 0.3), x, -5.4, zz)
  put(g, solid(w - 10, 1, d - 10, glow, 0), -w / 2 + 5, 1, z - 5).castShadow = false; put(g, cyl(7, 7, steel()), 0, h + 13, 0); g.traverse((o) => { o.castShadow = false }); return g
}
/** The end of the cord: the ring of the round lock, and the clear blue middle that the hand takes. */
export function pull4() { const g = new Group(); put(g, cyl(0.8, 40, soft({ color: '#d9d2c2', surface: 'cloth', rough: 1 })), 0, 31, 0); put(g, cyl(9.6, 6, clear(HAND.games, { opacity: 0.95 }), 'z'), 0, 1, 0); const l = new Group(); lock4(l, 0, 0, 0, 11, 0.7); l.children[1].visible = false; put(g, ring(10.4, 2, steel()), 0, 1, 3); put(g, cyl(2.4, 5, steel()), 0, 13, 0); return g }
export function lamp4(motor, night) {
  const l = epochLamp('games', motor, night); const { body, string, drop } = l; for (const c of body.children) if (c.isMesh) c.visible = false; for (const c of string.children) c.visible = false
  put(body, shade4(!night), 0, -drop - 72, 0); string.position.set(-52, string.position.y, 72); const e = pull4(); e.position.y = -48; string.add(e)
  // The arm comes from a plate on the wall, so the reader sees what holds the lamp.
  const st = silver(); const y = -drop + 26; const at = body.getWorldPosition(new Vector3()); const w = WALL_Z - at.z; put(body, sheet4(10, 10, -w + 5, st, 0.4), -5, y - 5, 5); put(body, sheet4(46, 46, 5, lacquer4(), 0.4), -23, y - 23, w + 5); for (const a of [-16, 16]) for (const b of [-16, 16]) put(body, cyl(2, 1.6, steel(), 'z', 2, 6), a, y + b, w + 6); put(body, cyl(3.4, 34, st), 0, y - 14, 0)
  body.add(tube([[4, y - 8, 0], [7, y - 18, 3], [5, y - 30, 0]], 1.1, soft({ color: '#26292c' }), 10))
  return l
}
