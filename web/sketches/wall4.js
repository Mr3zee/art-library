// Sketch code, not product code. The painted walls of the games room: real paint, no pattern.
import { BoxGeometry, MeshStandardMaterial, PlaneGeometry } from 'three'
import { hash } from '../src/design/noise.ts'
import { WALL_Z } from '../src/world/objects/furniture.ts'
import * as P from './paint.js'
import { Group, put, soft } from './kit3.js'
import { F } from './objects3.js'
import { mesh, measured, solid, texture } from './things.js'

/** The picture of the wall: from X0 to X1, and from the floor to TOP. */
const X0 = -760; const X1 = 2200; const TOP = F + 1100; const W = X1 - X0; const H = TOP - F
const X = (v) => v - X0; const Y = (v) => TOP - v
/** The field behind the shelves, from edge to edge. */
export const FIELD = [6, 978]
export const WALLS = {
  petrol: { name: 'A  One strong color', line: 'Deep petrol, all of the wall', skirt: '#eae4d6', paint: (x) => P.rect(x, 0, 0, W, H, '#397f98') },
  block: { name: 'B  Color block', line: 'Petrol behind the shelves, warm white beside them', skirt: '#eae4d6', paint: (x) => { P.rect(x, 0, 0, W, H, '#d8d0bf'); P.rect(x, X(FIELD[0]), 0, FIELD[1] - FIELD[0], H, '#397f98') } },
  ink: { name: 'C  Dark feature wall', line: 'Ink blue, near black: the cases glow', skirt: '#222b35', paint: (x) => P.rect(x, 0, 0, W, H, '#212c39') },
  stripe: { name: 'D  Pale, with stripes', line: 'Cool pale gray, two painted stripes behind the shelves', skirt: '#eee9de', paint: (x) => { P.rect(x, 0, 0, W, H, '#bfc6c3'); P.rect(x, 0, Y(640), W, 66, '#397f98'); P.rect(x, 0, Y(562), W, 18, '#a3091c') } },
  fade: { name: 'E  Fade to the floor', line: 'Petrol at the floor, pale mist at the ceiling', skirt: '#eae4d6', paint: (x) => { const g = x.createLinearGradient(0, Y(860), 0, Y(F + 60)); g.addColorStop(0, '#cfd3c8'); g.addColorStop(0.5, '#7d9d9a'); g.addColorStop(1, '#2b6c86'); x.fillStyle = g; x.fillRect(0, 0, W, H) } },
}
let last = null
/** Paint from a roller: the coat is a little uneven, in soft upright lanes, and it is matte. */
function coat(kind) {
  if (last?.kind === kind) return last.m
  const c = P.canvas(W, H, 1, (x) => { WALLS[kind].paint(x); x.save(); x.filter = 'blur(26px)'; for (let i = 0; i < 190; i++) { const w = 60 + 60 * hash(i, 1, 9); const h = 200 + 500 * hash(i, 2, 9); x.fillStyle = i % 2 ? `rgba(255,255,255,${0.01 + 0.014 * hash(i, 5, 9)})` : `rgba(0,0,0,${0.01 + 0.016 * hash(i, 6, 9)})`; x.fillRect(hash(i, 3, 9) * W - 40, hash(i, 4, 9) * H - 100, w, h) } x.restore(); const d = x.getImageData(0, 0, x.canvas.width, x.canvas.height); let q = 1234567; for (let i = 0; i < d.data.length; i += 4) { q ^= q << 13; q ^= q >>> 17; q ^= q << 5; const n = ((q & 255) / 255 - 0.5) * 7; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n } x.putImageData(d, 0, 0) })
  const m = new MeshStandardMaterial({ map: texture(c), roughness: 0.9 }); last = { kind, m }; return m
}
const place = (g, dx, dy) => { const p = g.attributes.position; const uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + dx - X0) / W, (p.getY(i) + dy - F) / H); return measured(g) }
/** A part of the house in the same paint as the wall, for example the box in which the shelves disappear. */
export function boxed(kind, x, y, w, h, z, d) { const g = place(new BoxGeometry(w, h, d), x + w / 2, y + h / 2); return mesh(g, coat(kind), [x + w / 2, y + h / 2, z - d / 2]) }
export function wall4(kind, from, to) {
  last = null; const g = new Group(); g.add(mesh(place(new PlaneGeometry(to - from, H), (from + to) / 2, F + H / 2), coat(kind), [(from + to) / 2, F + H / 2, WALL_Z]))
  const s = soft({ color: WALLS[kind].skirt, surface: 'paint', rough: 0.5, relief: 0.4, coat: 0.2 }); put(g, solid(to - from, 74, 14, s, 1.4), from, F, WALL_Z + 14); return g
}
