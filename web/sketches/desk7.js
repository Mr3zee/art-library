/* global document, window */
// Sketch code, not product code. The large figures of the rooms at their place on the real front desk, drawn into the running app.
import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three'
import { tokens } from '../src/design/design.ts'
import { planDesk } from '../src/world/deskPlan.ts'
import { Baker } from '../src/world/materials/bake.ts'
import { PatientCompiler } from '../src/world/materials/patience.ts'
import { SolidBuilder } from '../src/world/objects/SolidBuilder.ts'
import { allSurfaces } from './bookRoom.js'
import * as P from './paint.js'
import { figure3 } from './figures3.js'
import { createSolidMaterial } from '../src/world/materials/solidMaterial.ts'
import { Group, brassy, card, cyl, put, slab } from './kit3.js'
import { M } from './rooms.js'
import { S, mesh } from './things.js'

/** The place of the figures, in millimeters at the right of the card slot. */
const HOME = 760
const INK = P.INKS.INK
const own = { own: true, shelf: false }
const paper = (w, h, words, size, seed = 5) => card(w, h, (c, a, b) => { P.paper(c, a, b, '#f4ecd8', seed); P.text(c, words, a / 2, b / 2 + 0.3, size, P.F.old, INK, 'center', 600) }, { ...own, k: 16 })
/** A figure in its real size, 138 mm wide. */
function figure(kind, list) { const g = new Group(); const f = figure3(kind); list?.push(f); g.add(f); shadeOn(g, 4, 0.5, -14, 150, 76, 0.6, true); return g }
/** A small slip of paper that leans at the base of a figure. */
function tagOn(g, x, y, words, z = 21) { const t = put(g, paper(46, 11.4, words, 7.3, 7), x - 23, y + 0.4, z); t.rotation.x = -0.18 }
/** The small sign beside the card, with the look of the way sign on the wall. */
function roomsSign(g, x, z, high) {
  const b = new SolidBuilder(); b.block({ x: -19, y: 0, z: -11, width: 38, height: 6, depth: 22, bevel: 2, grain: 'x', seed: 71 }); const s = new Group(); s.add(mesh(b.build(), M.materials.wood)); put(s, cyl(1.5, high, brassy({ own: true })), 0, 6 + high / 2, 0)
  const [w, h] = [78, 23]; put(s, slab(w + 4, h + 4, 2, brassy({ own: true }), 3), -w / 2 - 2, high - 2, 2.6)
  put(s, card(w, h, (c, a, e) => { P.rect(c, 0, 0, a, e, '#143a2d'); P.text(c, 'Rooms', a / 2 - 9, e / 2 + 0.6, 13.4, P.F.old, '#f3e7c6', 'center', 600); c.strokeStyle = '#f3e7c6'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(a - 22, e / 2); c.lineTo(a - 7, e / 2); c.moveTo(a - 12, e / 2 - 4.4); c.lineTo(a - 7, e / 2); c.lineTo(a - 12, e / 2 + 4.4); c.stroke() }, { ...own, k: 16, rough: 0.4, coat: 0.5 }), -w / 2, high, 3.6)
  put(g, s, x, 0, z)
}

/** Prepares the materials of the sketches in the page of the real app. */
export function prepareIn(engine) {
  const baker = new Baker(engine.renderer); S.surfaces = allSurfaces(baker, tokens); S.k = 6
  const compiler = new PatientCompiler(engine.renderer); baker.compile(compiler)
  const { materials } = engine; const { deskWood } = materials
  // The walnut of the films has the light of the desk, as the oak beside it.
  const walnut = createSolidMaterial({ map: deskWood.map, normalMap: deskWood.normalMap, normalScale: deskWood.normalScale, color: '#9c5c3e', roughness: 0.5 }, { hasRoots: true, wear: 0.4, isOnDesk: true })
  Object.assign(M, { materials: { ...materials, wood: materials.deskWood, brass: materials.deskBrass }, styles: { books: { tint: null }, films: { wood: walnut }, games: {} } })
  return compiler.finish(() => undefined).then(() => { baker.finish() })
}
const veilOf = (opacity) => { const m = new Mesh(new PlaneGeometry(9000, 6000), new MeshBasicMaterial({ color: '#0c0603', transparent: true, opacity, depthWrite: false, toneMapped: false })); m.position.set(0, 0, -204); m.renderOrder = 4; return m }
let shadePicture = null
/** A soft shadow: a flat dark picture, as `footShade` in the product. The lamp of the desk is at the upper left, so it falls to the right. */
export function shadeOn(g, x, y, z, w, h, strength = 0.5, isFlat = false) {
  if (!shadePicture) { const c = document.createElement('canvas'); c.width = c.height = 128; const q = c.getContext('2d'); q.filter = 'blur(11px)'; q.fillStyle = '#000'; q.fillRect(26, 26, 76, 76); shadePicture = new CanvasTexture(c) }
  const m = new Mesh(new PlaneGeometry(w * 1.5, h * 1.5), new MeshBasicMaterial({ map: shadePicture, transparent: true, opacity: strength, depthWrite: false })); if (isFlat) m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.userData.isShade = true; g.add(m)
}
const lit = new WeakSet()
/** The lamp of the desk lights a drawn thing at night too, see `uOwnLight` in `eye.ts`. The solid materials of the product already have this value. */
function lightOfDesk(m) {
  if (lit.has(m) || m.isMeshBasicMaterial || m.customProgramCacheKey() === 'solid') return
  lit.add(m); const [compile, key] = [m.onBeforeCompile, m.customProgramCacheKey()]
  m.onBeforeCompile = (shader, renderer) => { compile.call(m, shader, renderer); shader.uniforms.uOwnLight = { value: 1 } }
  m.customProgramCacheKey = () => `${key}-desk`; m.needsUpdate = true
}
let shown = null
/** Puts one sketch on the real desk. `paint` shows the figures in one color for the measure, or in their own colors. */
export function show(engine, name) {
  const { desk } = engine.objects; const what = scenes[name]; const light = desk.group.children.find((o) => o.isLight)
  if (shown) { desk.group.remove(shown.group); light.position.y = shown.y; light.position.z = shown.z; light.intensity = shown.power }
  const g = new Group(); const figures = []; const { width, height } = { width: window.innerWidth, height: window.innerHeight }
  what.draw(g, figures, { width, height }); if (what.veil) g.add(veilOf(what.veil))
  g.traverse((o) => { if (!o.isMesh) return; o.castShadow = false; o.receiveShadow = false; for (const m of [o.material].flat()) lightOfDesk(m) })
  shown = { group: g, y: light.position.y, z: light.position.z, power: light.intensity }
  if (what.lamp) { const { x, y, z, power } = what.lamp; light.position.set(desk.walk.x + x, y, z); light.intensity = power * (y ** 2 + z ** 2) }
  desk.group.add(g); g.updateMatrixWorld(true)
  const meshes = []; for (const f of figures) f.traverse((o) => { if (o.isMesh) meshes.push([o, o.material]) })
  window.paintFigures = (color) => { const m = color && new MeshBasicMaterial({ color, toneMapped: false }); for (const [o, real] of meshes) o.material = m ?? real; engine.changeShadows() }
  engine.changeShadows(); return figures.length
}

/** The figures go along the desk behind the slot, the ink, and the pen, so their way is free from end to end. */
const PATH_Z = -38
/** From the middle of one figure to the middle of the other one: the bases are 152 mm wide, with a small gap. */
const PITCH = 160
const NEAR_LAMP = { x: -90, y: 300, z: 300, power: 5.2 }
/** The light of the desk on its way to the figures: 0 at the card, and 1 near them. */
const lampAt = (share) => { const [from, to] = [{ x: -210, y: 430, z: 560, power: 4.4 * (1 + 210 ** 2 / (430 ** 2 + 560 ** 2)) }, NEAR_LAMP]; return Object.fromEntries(Object.keys(to).map((key) => [key, from[key] + (to[key] - from[key]) * share])) }
const isNarrow = (size) => size.width < 600
/** Two figures on their high dark bases. `tag` marks a room that isn't open. */
function onBases(g, figures, middle, { tag } = {}) {
  ;['books', 'films'].forEach((kind, i) => {
    const x = middle + (i - 0.5) * PITCH; const b = new SolidBuilder(); b.block({ x: x - 76, y: 0, z: PATH_Z - 58, width: 152, height: 26, depth: 80, bevel: 3, grain: 'x', seed: 12 + i, tint: 0.3 }); g.add(mesh(b.build(), M.materials.wood))
    shadeOn(g, x + 5, 0.3, PATH_Z - 16, 172, 98, 0.65, true); put(g, figure(kind, figures), x, 26, PATH_Z); if (tag === kind) tagOn(g, x + 51, 26, 'Not open yet', PATH_Z + 21)
  })
}
/** The question on a strip of paper that leans at the two bases. */
function question(g, middle, size) {
  const [w, h] = [isNarrow(size) ? 300 : 274, 23]; const small = isNarrow(size) ? 10.2 : 7.4
  const q = card(w, h, (c, a, b) => { P.paper(c, a, b, '#f4ecd8', 5); P.text(c, 'Which room do you want to open first?', a / 2, isNarrow(size) ? 6.6 : 8, isNarrow(size) ? 11 : 11.4, P.F.old, INK, 'center', 600); P.text(c, 'You can open the other room later, here at the front desk.', a / 2, isNarrow(size) ? 17.4 : 18, small, P.F.old, INK, 'center', 500) }, { ...own, k: 16 })
  put(g, q, middle - w / 2, 0.6, PATH_Z + 25); q.rotation.x = -0.08
}
const first = (x) => (g, figures, size) => { onBases(g, figures, x); question(g, x, size) }
const atHome = (g, figures) => { onBases(g, figures, HOME, { tag: 'films' }) }
const goingHome = (x) => (g, figures) => { onBases(g, figures, x) }
const sign = (g, size) => { if (isNarrow(size)) roomsSign(g, 66, -168, 150); else roomsSign(g, 262, -168, 74) }
const none = () => undefined
/** `veil`: there is no room yet, so it is darker than the desk makes it. `leans`: in a narrow window, the reader leans back until both figures are in the view. */
const scenes = {
  desk: { at: 0, draw: (g, f, size) => { sign(g, size) } },
  keeper: { at: -900, draw: none },
  // The shade takes a half of the light at night too, and not a third.
  'desk-darker': { at: 0, draw: (g, f, size) => { sign(g, size) }, veil: 0.26 }, 'rooms-darker': { at: HOME, draw: atHome, lamp: NEAR_LAMP, veil: 0.26 },
  rooms: { at: HOME, draw: atHome, lamp: NEAR_LAMP, leans: true },
  'rooms-one': { at: HOME - PITCH / 2, draw: atHome, lamp: NEAR_LAMP }, 'rooms-two': { at: HOME + PITCH / 2, draw: atHome, lamp: NEAR_LAMP },
  first: { at: 0, draw: first(0), veil: 0.72, isHeld: true, lamp: NEAR_LAMP, leans: true },
  ...Object.fromEntries([560, 420, 280, 140].map((x) => [`come-${x}`, { at: 0, draw: first(x), veil: 0.72, isHeld: true, lamp: NEAR_LAMP, leans: true }])),
  ...Object.fromEntries([200, 400].map((x) => [`home-${x}`, { at: 0, draw: goingHome(x), isHeld: true, lamp: NEAR_LAMP, leans: true }])),
  ...Object.fromEntries([190, 380, 570].map((x) => [`walk-${x}`, { at: x, draw: (g, f, size) => { sign(g, size); atHome(g, f) }, lamp: lampAt(x / HOME) }])),
}
export const placeOf = (name) => ({ at: scenes[name].at, isHeld: Boolean(scenes[name].isHeld) })
/** The view of a reader who leans back in a narrow window: both figures with their bases are between the edges. */
export function lean(engine, name) {
  const { width, height } = { width: window.innerWidth, height: window.innerHeight }; const { above, sitDown, distance } = planDesk({ width, height }, tokens)
  const focal = height / 2 / Math.tan((tokens['scene.lens'] * Math.PI) / 360); const away = scenes[name].leans ? Math.max(distance, (focal * (PITCH / 2 + 76 + 4)) / (width / 2) + PATH_Z + 22) : distance
  // The front edge of the desk stays at the lower edge of the window.
  const over = ((height / 2 - 14) * (away - distance)) / focal; const rise = -sitDown
  engine.rig.look({ isDesk: true, rise, lift: above.library + rise - above.desk - over, shift: 0, back: away - distance }, true)
}
