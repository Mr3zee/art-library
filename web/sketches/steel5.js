// Sketch code, not product code. The red cabinet at its real size, in millimeters: round folds, pressed vents, and a clear coat over a matte red.
import { BufferAttribute, BufferGeometry, MeshPhysicalMaterial, MeshStandardMaterial } from 'three'
import { Group, chrome, lathe, put, range } from './kit3.js'
import { mesh, solid } from './things.js'

export const REAL5 = { w: 1190, h: 630, d: 360 }
let red = null
/** The room that the coat reflects is a formula: an even gray, a pale ceiling, and one window behind the reader with sharp panes. So a flat door gets no gradient. */
const ROOM = `
#ifdef USE_ENVMAP
vec3 getIBLIrradiance(const in vec3 normal) { vec3 n = transformNormalByInverseViewMatrix(normal, viewMatrix); return PI * mix(0.2, 0.44, n.y * 0.5 + 0.5) * vec3(0.97, 1.0, 1.03) * envMapIntensity; }
vec3 getIBLRadiance(const in vec3 viewDir, const in vec3 normal, const in float roughness) {
  vec3 r = transformDirectionByInverseViewMatrix(reflect(-viewDir, normal), viewMatrix); vec3 light = mix(vec3(0.17), vec3(0.62), smoothstep(0.12, 0.6, r.y)); light = mix(light, vec3(0.1), smoothstep(0.3, 0.8, -r.y)); light += vec3(2.6, 2.75, 2.9) * smoothstep(0.42, 0.47, r.y) * (1.0 - smoothstep(0.8, 0.85, r.y)) + vec3(1.3, 1.4, 1.5) * smoothstep(0.93, 0.95, abs(r.x));
  if (roughness < 0.2 && r.z > 0.05) {
    r += vec3(0.0035 * sin(vPlace.x * 0.017 + vPlace.y * 0.008), 0.005 * sin(vPlace.x * 0.011 + 0.7) + 0.002 * sin(vPlace.y * 0.03 + vPlace.x * 0.02), 0.0);
    vec2 p = (vPlace + r * (3300.0 - vPlace.z) / r.z).xy - vec2(1500.0, 640.0); vec2 half_ = vec2(150.0, 210.0); vec2 e = half_ - abs(p); float soft_ = 7.0 + 500.0 * roughness;
    float pane = smoothstep(0.0, soft_, e.x) * smoothstep(0.0, soft_, e.y); pane *= smoothstep(6.0, 6.0 + soft_, abs(p.x)) * smoothstep(6.0, 6.0 + soft_, abs(abs(p.y) - 70.0)); light += pane * vec3(8.2, 8.8, 9.4); }
  return light * envMapIntensity; }
#endif`
export function lacquer5(color = '#a80c1e') {
  if (red && color === '#a80c1e') return red
  const m = new MeshPhysicalMaterial({ color, roughness: 0.62, specularIntensity: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.035 }); m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;').replace('#include <project_vertex>', '#include <project_vertex>\nvPlace = (modelMatrix * vec4(transformed, 1.0)).xyz;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;').replace('#include <envmap_physical_pars_fragment>', ROOM)
  }; m.customProgramCacheKey = () => 'steel5'; if (color === '#a80c1e') red = m; return m
}
export const silver5 = () => new MeshStandardMaterial({ color: '#c3c8cb', roughness: 0.38, metalness: 0.75 })
const dark = () => new MeshStandardMaterial({ color: '#120203', roughness: 1 })
/** A folded sheet: the outer radius of the fold is 1.5 mm, and it has 6 segments. */
const fold5 = (w, h, d, m, r = 1.5) => solid(w, h, d, m, r, 6)
/** One vent, pressed out of the sheet: a round hood that ends in a lip of 1.2 mm, with an open slot below. */
function vent(w, h, out, m) {
  const [U, V] = [56, 22]; const p = []; const ix = []; const lip = 1.2
  const prof = range(V + 1, 0, (j) => { const t = j / V; return [h * (1 - t), out * Math.sin((Math.PI / 2) * Math.min(1, t * 1.06)) ** 1.5] }); prof.push([-0.5, out - 0.15], [-0.75, out - lip * 0.5], [-0.5, out - lip], [0.5, out - lip - 0.1], [h * 0.35, out * 0.5])
  for (let i = 0; i <= U; i++) { const x = (i / U) * w; const e = Math.min(1, Math.min(x, w - x) / 11); const k = Math.sin((Math.PI / 2) * e) ** 0.8; for (const [y, z] of prof) p.push(x, y, z * k + 0.05) }
  const n = prof.length; for (let i = 0; i < U; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j; ix.push(a, a + 1, a + n, a + 1, a + n + 1, a + n) } const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(Float32Array.from(p), 3)); g.setIndex(ix); g.computeVertexNormals(); return mesh(g, m)
}
export function vents5(g, x, y, z, w = 105, n = 5, step = 25.2, m = lacquer5(), k = 1) { for (let i = 0; i < n; i++) { put(g, solid(w - 12 * k, 4.6 * k, 0.2, dark(), 0), x + 6 * k, y + i * step - 0.6 * k, z + 0.12); put(g, vent(w, step * 0.52, 7.4 * k, m), x, y + i * step, z) } }
/** The cylinder lock: a ring with a bevel, a sunk disc, and the slot of the key. */
export function lock5(g, x, y, z, r = 16.5, turn = 0.7) { const m = chrome({ rough: 0.2 }); put(g, lathe([[0, 0.3 * r], [0.5 * r, 0.3 * r], [0.56 * r, 0.25 * r], [0.6 * r, 0.14 * r], [0.66 * r, 0.14 * r], [0.7 * r, 0.42 * r], [0.76 * r, 0.5 * r], [0.86 * r, 0.5 * r], [0.95 * r, 0.42 * r], [r, 0.3 * r], [r, 0]], m, 'z', 128), x, y, z); const s = solid(0.15 * r, 0.62 * r, 0.4, dark(), 0); s.geometry.translate(-0.075 * r, -0.31 * r, 0); put(g, s, x, y, z + 0.31 * r, turn) }
/** The cabinet. Its origin is the lower left front corner. `label` puts a strip on a door. */
export function cabinet5(label) {
  const g = new Group(); const m = lacquer5(); const st = silver5(); const [W, H, D] = [1190, 630, 360]; const leg = 199; const box = (x, y, w, h, d, z, k, r) => put(g, fold5(w, h, d, k, r), x, y, z)
  for (const x of [3, W - 25]) for (const z of [-3, -D + 25]) box(x, 0, 22, leg - 1, 22, z, st, 1.6); for (const z of [-3, -D + 25]) box(25, leg - 18, W - 50, 17, 22, z, st, 1.2); for (const x of [3, W - 25]) box(x, leg - 18, 22, 17, D - 50, -25, st, 1.2)
  const top = H - 27; const h = top - leg; box(24, leg + 4, W - 48, h - 8, D - 40, -17, dark(), 0); for (const [x, w, d] of [[0.5, 24, D - 2], [(W - 27) / 2, 27, 20], [W - 24.5, 24, D - 2]]) box(x, leg, w, h - 1, d, 0, m); for (const y of [leg, top - 7]) box(24, y, W - 48, 6, 18, -0.4, m, 1.2); box(6, leg + 2, W - 12, h - 4, 3, -D + 4, m, 1)
  // The doors: 1 mm behind the body, with a dark gap of 3 mm around each one.
  const dw = (W - 27) / 2 - 24.5 - 6; const y0 = leg + 9; const dh = h - 19; range(2, 0, (i) => { const door = put(g, new Group(), i ? (W + 27) / 2 + 3 : 27.5, y0, -1); put(door, fold5(dw, dh, 16, m), 0, 0, 0); for (const f of i ? [0.197, 0.6] : [0.199, 0.602]) vents5(door, f * dw, dh * 0.835 - 100.8, 0); lock5(door, (i ? 0.045 : 0.955) * dw, dh * 0.53, 0, 16.5, i ? -0.7 : 0.7); label?.(door, i, dw, dh) })
  box(-3, top + 1.5, W + 6, 25.5, D + 4, 3, m); return g
}
