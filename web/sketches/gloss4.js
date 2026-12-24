// Sketch code, not product code. Red lacquer on sheet steel: few highlights, and each one is small and hard.
import { Color, Mesh, MeshBasicMaterial, PMREMGenerator, PlaneGeometry, Scene } from 'three'
import * as P from './paint.js'
import { S, matter, texture } from './things.js'

export const RED = '#9b0a22'
const BOX = { min: [-900, 34, -262], max: [2300, 1500, 1500] }
const MID = [700, 420, 500]
const kept = new Map()
/** The reflected room is dark. It has a pale ceiling, which only the folds and the top see, and one narrow strip of light on the floor. */
function dim(night) {
  if (kept.has(night)) return kept.get(night)
  const scene = new Scene(); const [x0, y0, z0] = BOX.min.map((v, i) => v - MID[i]); const [x1, y1, z1] = BOX.max.map((v, i) => v - MID[i]); const [mx, my, mz] = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]
  const face = (w, h, paint, k, place) => { const m = new MeshBasicMaterial({ map: texture(P.canvas(256, 256, 1, paint)), transparent: true }); m.side = 2; m.color = new Color(k, k, k); if (night) m.color.multiply(new Color('#6f8ad0')); const p = new Mesh(new PlaneGeometry(w, h), m); place(p); scene.add(p) }
  const flat = (c) => (x) => { x.fillStyle = c; x.fillRect(0, 0, 256, 256) }; const wall = flat('#2a1a10'); const n = night ? 0.18 : 1
  face(x1 - x0, y1 - y0, wall, n, (p) => p.position.set(mx, my, z1)); face(x1 - x0, y1 - y0, flat('#33211c'), n, (p) => p.position.set(mx, my, z0)); for (const s of [x0, x1]) face(z1 - z0, y1 - y0, wall, n, (p) => { p.position.set(s, my, mz); p.rotation.y = Math.PI / 2 })
  face(x1 - x0, z1 - z0, flat('#170c06'), n, (p) => { p.position.set(mx, y0, mz); p.rotation.x = -Math.PI / 2 }); face(x1 - x0, z1 - z0, flat('#ffe2b8'), night ? 0.5 : 2.6, (p) => { p.position.set(mx, y1, mz); p.rotation.x = Math.PI / 2 })
  // The strip of light lies on the floor in front of the cabinet and ends softly at both ends.
  const strip = (x) => { const g = x.createLinearGradient(0, 0, 256, 0); for (const [a, c] of [[0, 0], [0.18, 0.75], [0.46, 1], [0.7, 0.35], [1, 0]]) g.addColorStop(a, `rgba(255,236,206,${c})`); x.fillStyle = g; x.fillRect(0, 0, 256, 256); x.globalCompositeOperation = 'destination-in'; const e = x.createLinearGradient(0, 0, 0, 256); for (const [a, c] of [[0, 0], [0.4, 1], [0.55, 1], [1, 0]]) e.addColorStop(a, `rgba(0,0,0,${c})`); x.fillStyle = e; x.fillRect(0, 0, 256, 256) }
  face(1700, 150, strip, night ? 1.7 : 1.35, (p) => { p.position.set(480 - MID[0], y0 + 3, 700 - MID[2]); p.rotation.x = -Math.PI / 2 })
  // The mirror image of the lamp: one small spot with a hard edge.
  face(26, 26, (x) => P.disc(x, 128, 128, 126, '#fff2dc'), night ? 6 : 60, (p) => p.position.set(931 - MID[0], 88 - MID[1], 1000 - MID[2]))
  const t = new PMREMGenerator(S.renderer).fromScene(scene, 0.002, 1, 5000).texture; kept.set(night, t); return t
}
const ENV = `
#ifdef USE_ENVMAP
vec3 placed(vec3 dir) { vec3 at = clamp(vPlace, LOW + 1.0, HIGH - 1.0); dir += vec3(0.012 * sin(at.x * 0.013 + at.y * 0.009), 0.013 * sin(at.x * 0.012 + 1.3) + 0.004 * sin(at.x * 0.037 + at.y * 0.02), 0.0); vec3 far = max((HIGH - at) / dir, (LOW - at) / dir); return normalize(at + dir * min(min(far.x, far.y), far.z) - MIDDLE); }
vec3 getIBLIrradiance(const in vec3 normal) { vec3 n = transformNormalByInverseViewMatrix(normal, viewMatrix); return PI * textureLod(envMap, envMapRotation * n, ENVMAP_MAX_LOD).rgb * envMapIntensity * LEVEL; }
vec3 getIBLRadiance(const in vec3 viewDir, const in vec3 normal, const in float roughness) { vec3 r = reflect(-viewDir, normal); r = placed(transformDirectionByInverseViewMatrix(r, viewMatrix)); return textureLod(envMap, envMapRotation * r, roughnessToMip(roughness)).rgb * envMapIntensity; }
#endif`
const made = {}
/** A metal ground with color, and a thin hard coat. The metal gives the red highlight, and the coat gives its small white core. */
export const lacquer4 = (color = RED, o = {}) => {
  const key = `${color}${Boolean(S.night)}${JSON.stringify(o)}`; if (made[key]) return made[key]
  const m = matter({ shelf: false, color, surface: 'paint', rough: 0.25, metal: 0.42, relief: 0.03, coat: 1, ...o }); m.clearcoatRoughness = 0.05; m.envMap = dim(Boolean(S.night)); m.envMapIntensity = 1
  const before = m.onBeforeCompile; const old = m.customProgramCacheKey(); const v = (a) => `vec3(${a.map((n) => n.toFixed(1)).join(', ')})`
  m.onBeforeCompile = (s, r) => {
    before(s, r); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;').replace('#include <project_vertex>', '#include <project_vertex>\nvPlace = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;').replace('diffuseColor.rgb *= 0.5 + detail.r;', '').replace('float roughnessFactor = min(1.0, roughness * (0.35 + 0.65 * detail.g));', 'float roughnessFactor = roughness;').replace('#include <envmap_physical_pars_fragment>', ENV.replaceAll('LEVEL', key.includes('true') ? '5.0' : '0.9').replaceAll('LOW', v(BOX.min)).replaceAll('HIGH', v(BOX.max)).replaceAll('MIDDLE', v(MID)))
  }
  m.customProgramCacheKey = () => `${old}steel4${key.includes('true')}`; return (made[key] = m)
}
