/* global document, window, location, URLSearchParams, requestAnimationFrame */
// Sketch code, not product code. Draws one picture: /sketches/index.html?scene=film-a-shelf
import { PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { loadFonts, tokens } from '../src/design/design.ts'
import { chooseReducedMotion } from '../src/design/reducedMotion.ts'
import { Baker } from '../src/world/materials/bake.ts'
import { EYE_TONE_MAPPING } from '../src/world/materials/eye.ts'
import { createMaterials } from '../src/world/materials/materials.ts'
import { PatientCompiler } from '../src/world/materials/patience.ts'
import { bakeSurfaces } from '../src/world/materials/surfaces.ts'
import { Motor } from '../src/world/springs.ts'
import { prepareRooms } from './rooms.js'
import { prepareEpochs } from './rooms2.js'
import { scenes } from './scenes.js'
import { scenes2, sheetOf } from './scenes2.js'
import { scenes3 } from './scenes3.js'
import { scenes4 } from './games4.js'
import { scenes5 } from './games5.js'
import { S } from './things.js'

const name = new URLSearchParams(location.search).get('scene') ?? 'film-a-shelf'
chooseReducedMotion(true)
await loadFonts()
// Round two has the names without a prefix in the folder `round-2`: ?scene=2/film-shelf
const what = name.startsWith('5/') ? scenes5[name.slice(2)] : name.startsWith('4/') ? scenes4[name.slice(2)] : name.startsWith('3/') ? scenes3[name.slice(2)] : name.startsWith('2/') ? scenes2[name.slice(2)] : scenes[name]
const { width = 1600, height = 900 } = what
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(2); renderer.setSize(width, height); renderer.toneMapping = EYE_TONE_MAPPING; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap
document.body.append(renderer.domElement)
const compiler = new PatientCompiler(renderer)
const materials = createMaterials(renderer, tokens, false, compiler)
const baker = new Baker(renderer); S.surfaces = bakeSurfaces(baker, tokens)
prepareRooms(materials, baker); if (what.r2) prepareEpochs()
baker.compile(compiler); await compiler.finish(() => undefined); baker.finish(); materials.finish()
S.renderer = renderer; S.night = Boolean(what.night)
const scene = new Scene(); scene.environment = materials.environment.now
const motor = new Motor()
const view = { x: 684, y: 397, height: 794, ...what.view }
S.k = Math.min(16, Math.max(3, ((height * 2) / view.height) * 1.1))
if (what.k) S.k = what.k
const camera = new PerspectiveCamera(tokens['scene.lens'], width / height, 20, 20000)
const z = view.z ?? 0
camera.position.set(view.x, view.y, z + view.height / 2 / Math.tan((tokens['scene.lens'] * Math.PI) / 360)); camera.lookAt(view.x, view.y, z)
const shots = await what.shots?.({ S, scene, motor, materials, camera, view, renderer })
const many = what.frames?.({ scene, motor, materials, camera, view, renderer }); if (!many && !shots) await what.build({ scene, motor, materials, camera, view, renderer })
if (what.night !== undefined) materials.eye(what.night ? 1 : 0)
scene.traverse((o) => { if (o.isLight && o.shadow) o.shadow.needsUpdate = true })
renderer.shadowMap.needsUpdate = true
if (shots) {
  // Many small cameras look at one scene, and a sheet of paper takes the pictures.
  const half = Math.tan((tokens['scene.lens'] * Math.PI) / 360)
  const pics = shots.list.map((q) => {
    q.show?.(); const [w, h] = q.size ?? [800, 450]; const deep = q.z ?? 0; renderer.setPixelRatio(q.ratio ?? 2); renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix()
    camera.position.set(q.x + (q.side ?? 0), q.y + (q.rise ?? 0), deep + q.height / 2 / half); camera.lookAt(q.x, q.y, deep); if (q.night !== undefined) materials.eye(q.night ? 1 : 0)
    scene.traverse((o) => { if (o.isLight && o.shadow) o.shadow.needsUpdate = true }); renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); renderer.render(scene, camera)
    const c = document.createElement('canvas'); c.width = renderer.domElement.width; c.height = renderer.domElement.height; c.getContext('2d').drawImage(renderer.domElement, 0, 0); return c
  })
  renderer.domElement.remove(); document.body.append(shots.sheet(pics))
} else if (many) {
  camera.position.set(0, 417, 419 / Math.tan((tokens['scene.lens'] * Math.PI) / 360)); camera.rotation.set(0, 0, 0)
  const pics = many.xs.map((x, i) => { camera.position.x = x; many.show(i); renderer.render(scene, camera); renderer.render(scene, camera); const c = document.createElement('canvas'); c.width = 1600; c.height = 900; c.getContext('2d').drawImage(renderer.domElement, 0, 0, 1600, 900); return c })
  renderer.domElement.remove(); document.body.append(sheetOf(pics, many.xs, what.words))
} else { renderer.render(scene, camera); renderer.render(scene, camera) }
if (what.after) what.after(document.body)
window.info = what.check ? what.check({ scene, camera }) : renderer.info.render
requestAnimationFrame(() => { window.ready = true })
