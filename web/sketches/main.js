/* global document, window, location, URLSearchParams, requestAnimationFrame */
// Sketch code, not product code. Draws one picture: /sketches/index.html?scene=film-a-shelf
import { PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { loadFonts, tokens } from '../src/design/design.ts'
import { chooseReducedMotion } from '../src/design/reducedMotion.ts'
import { Baker } from '../src/world/materials/bake.ts'
import { EYE_TONE_MAPPING } from '../src/world/materials/eye.ts'
import { createMaterials } from '../src/world/materials/materials.ts'
import { bakeSurfaces } from '../src/world/materials/surfaces.ts'
import { Motor } from '../src/world/springs.ts'
import { prepareRooms } from './rooms.js'
import { scenes } from './scenes.js'
import { S } from './things.js'

const name = new URLSearchParams(location.search).get('scene') ?? 'film-a-shelf'
chooseReducedMotion(true)
await loadFonts()
const what = scenes[name]
const { width = 1600, height = 900 } = what
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(2); renderer.setSize(width, height); renderer.toneMapping = EYE_TONE_MAPPING; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap
document.body.append(renderer.domElement)
const materials = createMaterials(renderer, tokens, false)
const baker = new Baker(renderer); S.surfaces = bakeSurfaces(baker, tokens)
prepareRooms(materials, baker)
const scene = new Scene(); scene.environment = materials.environment.now
const motor = new Motor()
const view = { x: 684, y: 397, height: 794, ...what.view }
S.k = Math.min(16, Math.max(3, ((height * 2) / view.height) * 1.1))
if (what.k) S.k = what.k
const camera = new PerspectiveCamera(tokens['scene.lens'], width / height, 20, 20000)
const z = view.z ?? 0
camera.position.set(view.x, view.y, z + view.height / 2 / Math.tan((tokens['scene.lens'] * Math.PI) / 360)); camera.lookAt(view.x, view.y, z)
what.build({ scene, motor, materials, camera, view })
if (what.night !== undefined) materials.eye(what.night ? 1 : 0)
scene.traverse((o) => { if (o.isLight && o.shadow) o.shadow.needsUpdate = true })
renderer.shadowMap.needsUpdate = true
renderer.render(scene, camera)
renderer.render(scene, camera)
if (what.after) what.after(document.body)
window.info = renderer.info.render
requestAnimationFrame(() => { window.ready = true })
