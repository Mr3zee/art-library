// Sketch code, not product code. The gloss of red lacquer: a room that the lacquer reflects at the right place.
import { BackSide, Color, Mesh, MeshBasicMaterial, PMREMGenerator, PlaneGeometry, Scene, SphereGeometry } from 'three'
import * as P from './paint.js'
import { S, matter, texture } from './things.js'

export const RED = '#9c0718'
/** The reflected room, in millimeters: the floor, the wall behind the reader, and the wall behind the furniture. */
const BOX = { min: [-900, 34, -262], max: [2300, 1500, 1500] }
const MID = [700, 420, 500]
const rooms = new Map()
/** Paints what stands behind the reader: two tall windows with thin curtains by day, and the moon at one of them by night. */
function reflected(night) {
  if (rooms.has(night)) return rooms.get(night)
  const scene = new Scene(); const [x0, y0, z0] = BOX.min.map((v, i) => v - MID[i]); const [x1, y1, z1] = BOX.max.map((v, i) => v - MID[i])
  const face = (w, h, paint, bright, place) => { const m = new MeshBasicMaterial({ map: texture(P.canvas(256, 256, 1, paint)), side: BackSide }); m.side = 2; m.color = new Color(bright, bright, bright); const p = new Mesh(new PlaneGeometry(w, h), m); place(p); scene.add(p) }
  const wall = night ? ['#0a0e16', '#05070b'] : ['#8a6a48', '#2c1a10']; const floor = night ? ['#070a10', '#04050a'] : ['#5a3416', '#1d0f07']
  const plain = ([a, b]) => (x) => { const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, 0, 256, 256) }
  const [mx, my, mz] = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]
  face(x1 - x0, y1 - y0, plain(wall), 1, (p) => { p.position.set(mx, my, z1); p.rotation.y = Math.PI }); face(x1 - x0, y1 - y0, plain(wall), 1.2, (p) => p.position.set(mx, my, z0))
  for (const s of [x0, x1]) face(z1 - z0, y1 - y0, plain(wall), 0.9, (p) => { p.position.set(s, my, mz); p.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2 })
  face(x1 - x0, z1 - z0, plain(floor), 1, (p) => { p.position.set(mx, y0, mz); p.rotation.x = -Math.PI / 2 }); face(x1 - x0, z1 - z0, plain(night ? wall : ['#e0c090', '#a07848']), 1, (p) => { p.position.set(mx, y1, mz); p.rotation.x = Math.PI / 2 })
  // A window has soft sides, so its reflection is a clear shape with a soft edge.
  const pane = (x) => { x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256); const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#fff'); g.addColorStop(0.75, '#d8c8a8'); g.addColorStop(1, '#6a5030'); x.fillStyle = g; x.fillRect(10, 4, 236, 248); x.fillStyle = '#20140c'; for (const a of [90, 172]) x.fillRect(a, 0, 5, 256); x.fillRect(0, 96, 256, 5) }
  const windows = night ? [[-560, 250, 5]] : [[-560, 330, 22], [180, 360, 19], [900, 260, 13]]; for (const [a, w, bright] of windows) { face(w, 1000, pane, bright, (p) => { p.position.set(a, y0 + 530, z1 - 4); p.rotation.y = Math.PI; if (night) p.material.color.multiply(new Color('#7f9ad8')) })
    // The light of the window lies on the polished floor. The low doors reflect it.
    face(w * 1.15, 1240, (x) => { const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#fff'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); for (const q of [0, 1]) { const e = x.createLinearGradient(q * 256, 0, q ? 206 : 50, 0); e.addColorStop(0, '#000'); e.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = e; x.fillRect(q * 206, 0, 50, 256) } }, bright * 0.4, (p) => { p.position.set(a, y0 + 2, z1 - 622); p.rotation.x = -Math.PI / 2; p.rotation.z = Math.PI; if (night) p.material.color.multiply(new Color('#7f9ad8')) }) }
  if (!night) { const l = new Mesh(new SphereGeometry(60, 24, 16), new MeshBasicMaterial({ color: new Color(16, 11, 6) })); l.position.set(1219 - MID[0], 735 - MID[1], 24 - MID[2]); scene.add(l) }
  const g = new PMREMGenerator(S.renderer); const t = g.fromScene(scene, 0.004, 1, 5000).texture; rooms.set(night, t); return t
}
/** Adds the reflected room to a material. The direction is corrected for the place, so a flat door shows a part of the room and not one color. */
export function reflect(m, { power = 1, wave = 0.006, key = 'gloss' } = {}) {
  m.envMap = reflected(Boolean(S.night)); m.envMapIntensity = power; const before = m.onBeforeCompile; const old = m.customProgramCacheKey()
  m.onBeforeCompile = (shader, r) => {
    before(shader, r); const v = (a) => `vec3(${a.map((n) => n.toFixed(1)).join(', ')})`
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;').replace('#include <project_vertex>', '#include <project_vertex>\nvPlace = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;').replace('diffuseColor.rgb *= 0.5 + detail.r;', 'diffuseColor.rgb *= 0.92 + 0.16 * detail.r;').replace('float roughnessFactor = min(1.0, roughness * (0.35 + 0.65 * detail.g));', 'float roughnessFactor = roughness;').replace('#include <envmap_physical_pars_fragment>', ENV.replaceAll('LOW', v(BOX.min)).replaceAll('HIGH', v(BOX.max)).replaceAll('MIDDLE', v(MID)).replaceAll('WAVE', wave.toFixed(4)))
  }
  m.customProgramCacheKey = () => `${old}${key}${wave}`; return m
}
const ENV = `
#ifdef USE_ENVMAP
vec3 placed(vec3 dir) { vec3 at = clamp(vPlace, LOW + 1.0, HIGH - 1.0); dir += WAVE * vec3(sin(at.y * 0.035 + at.x * 0.011) + 0.6 * sin(at.x * 0.05), sin(at.x * 0.028 + at.y * 0.02), 0.0); vec3 far = max((HIGH - at) / dir, (LOW - at) / dir); return normalize(at + dir * min(min(far.x, far.y), far.z) - MIDDLE); }
vec3 getIBLIrradiance(const in vec3 normal) { vec3 n = transformNormalByInverseViewMatrix(normal, viewMatrix); return PI * textureLod(envMap, envMapRotation * n, ENVMAP_MAX_LOD).rgb * envMapIntensity * 0.16; }
vec3 getIBLRadiance(const in vec3 viewDir, const in vec3 normal, const in float roughness) {
  vec3 r = reflect(-viewDir, normal); r = normalize(mix(r, normal, pow4(roughness))); r = placed(transformDirectionByInverseViewMatrix(r, viewMatrix));
  return textureLod(envMap, envMapRotation * r, roughnessToMip(roughness)).rgb * envMapIntensity; }
#endif`
/** High-gloss lacquer on sheet steel: color below, and a hard clear coat above it. */
const cans = {}
export const lacquer = (color = RED, o = {}) => { const key = `${color}${Boolean(S.night)}${JSON.stringify(o)}`; if (cans[key]) return cans[key]; const m = matter({ shelf: false, color, surface: 'paint', rough: 0.36, relief: 0.06, coat: 1, ...o }); m.clearcoatRoughness = 0.045; return (cans[key] = reflect(m, { power: S.night ? 0.8 : 1 })) }
