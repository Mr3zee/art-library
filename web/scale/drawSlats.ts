import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { RoomProbe } from '../src/world/testHook.ts'
import { SLATS } from '../firstPicture.ts'
import { launch, prepare } from './silent.ts'

declare global {
  interface Window {
    room: RoomProbe
  }
}

/**
 * Draws the wood of the shutter from the oak of the room: `node scale/drawSlats.ts http://localhost:5173`. It needs a dev
 * server and `cwebp`. Run it again after a change of the oak.
 */
const url = process.argv[2]
if (!url) throw new Error('Give the address of a dev server.')
const temp = fileURLToPath(new URL('../node_modules/.slats.png', import.meta.url))

const browser = await launch('chromium')

const context = await prepare(await browser.newContext({ viewport: { width: 1380, height: 800 }, deviceScaleFactor: 2 }))
const page = await context.newPage()
await page.goto(`${url}/?hold=60000`)
await page.waitForFunction(() => 'room' in window && window.room.frames >= 3, null, { timeout: 90_000 })
const data = await page.evaluate(drawSlats, SLATS)
writeFileSync(temp, Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'))
execFileSync('cwebp', ['-quiet', '-m', '6', '-pass', '10', '-sharp_yuv', '-q', '30', temp, '-o', fileURLToPath(new URL('../src/world/first/slats.webp', import.meta.url))])
await browser.close()

/** Draws the slats of the shutter flat, from the oak of the room. The style sheet gives them their round form. */
async function drawSlats({ count, width, height, pixels }: typeof SLATS) {
  const { engine } = window.room
  const path = '/src/world/objects/SolidBuilder.ts'
  const { SolidBuilder } = (await import(path)) as typeof import('../src/world/objects/SolidBuilder.ts')
  const { lamp } = engine.objects
  const wood = new SolidBuilder()
  for (let index = 0; index < count; index++) wood.block({ x: 0, y: index * height, z: 0, width, height, depth: 10, bevel: 0, grain: 'x', seed: 911 + index * 7, tint: [1.1, 0.86, 1.02, 0.92, 1.16, 0.97, 0.88, 1.07, 0.95, 1.13, 0.9][index] ?? 1 })
  const mesh = lamp.group.getObjectByProperty('type', 'Mesh')?.clone() as import('three').Mesh
  mesh.position.set(0, 0, 0)
  mesh.geometry = wood.build()
  mesh.material = engine.materials.wood
  let top: import('three').Object3D = lamp.group
  while (top.parent) top = top.parent
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  const scene: import('three').Scene = top.clone(false) as import('three').Scene
  scene.add(mesh)
  scene.environment = engine.materials.environment.day
  scene.environmentIntensity = 2.2
  engine.materials.night.uNight.value = 0
  const camera = engine.rig.camera.clone()
  camera.position.set(0, 0, 100)
  camera.updateMatrixWorld()
  camera.projectionMatrix.makeOrthographic(0, width, count * height, 0, 1, 200)
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  engine.picture.watch.forget()
  engine.picture.draw(scene, camera, true)
  const canvas = document.createElement('canvas')
  canvas.width = pixels.width
  canvas.height = pixels.height
  const context = canvas.getContext('2d')
  if (!context) return ''
  context.imageSmoothingQuality = 'high'
  context.drawImage(engine.renderer.domElement, 0, 0, canvas.width, canvas.height)
  // The lamp of the room is brighter at one side of the wood. The picture comes again beside itself, so each column gets the same mean color.
  const picture = context.getImageData(0, 0, canvas.width, canvas.height)
  const { data } = picture
  const reach = 24
  for (let channel = 0; channel < 3; channel++) {
    const columns = Array.from({ length: canvas.width }, (_, x) => Array.from({ length: canvas.height }, (_, y) => data[(y * canvas.width + x) * 4 + channel] ?? 0).reduce((sum, tone) => sum + tone, 0) / canvas.height)
    const mean = columns.reduce((sum, tone) => sum + tone, 0) / columns.length
    for (let x = 0; x < canvas.width; x++) {
      const near = columns.slice(Math.max(0, x - reach), x + reach + 1)
      const even = mean / (near.reduce((sum, tone) => sum + tone, 0) / near.length)
      for (let y = 0; y < canvas.height; y++) data[(y * canvas.width + x) * 4 + channel] = (data[(y * canvas.width + x) * 4 + channel] ?? 0) * even
    }
  }
  context.putImageData(picture, 0, 0)
  return canvas.toDataURL('image/png')
}
