import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { RoomProbe } from '../src/world/testHook.ts'
import { MATCH, PICTURES, SLATS } from '../src/world/first/pictures.ts'
import { silence } from './silent.ts'

declare global {
  interface Window {
    room: RoomProbe
  }
}

/**
 * Draws the first pictures from the real room: `node scale/firstPictures.ts http://localhost:5173`. It needs a dev server
 * and `cwebp`. Run it again after a change of the furniture or of the night.
 */
const url = process.argv[2]
if (!url) throw new Error('Give the address of a dev server.')
const folder = fileURLToPath(new URL('../src/world/first/', import.meta.url))
const temp = fileURLToPath(new URL('../node_modules/.first-picture.png', import.meta.url))

const browser = await chromium.launch({ headless: false, channel: 'chromium', args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-gpu'] })

function save(name: string, data: string, quality: number) {
  writeFileSync(temp, Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'))
  execFileSync('cwebp', ['-quiet', '-m', '6', '-pass', '10', '-sharp_yuv', '-q', String(quality), temp, '-o', `${folder}${name}.webp`])
}

for (const kind of ['wide', 'narrow'] as const) {
  const { area, width, window: size } = PICTURES[kind]
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2 })
  await context.addInitScript(silence)
  const page = await context.newPage()
  await page.goto(`${url}/?hold=60000`)
  await page.waitForFunction(() => 'room' in window && window.room.frames >= 3, null, { timeout: 90_000 })
  for (const light of ['night', 'match'] as const) {
    const data = await page.evaluate(
      async ({ area, width, light, match }) => {
        const { engine } = window.room
        const { rig, objects } = engine
        engine.showEmptyShelves(true)
        // The desk belongs to the window and not to the room, so it isn't in the picture.
        objects.desk.group.visible = false
        objects.lamp.setFire(light === 'match' ? { ...match, level: 1, dark: 1 } : null)
        // The night fades in, and the shadows need a frame.
        await new Promise((resolve) => setTimeout(resolve, 2500))
        const { camera } = rig
        const { x, y, distance } = rig.view
        const share = camera.near / distance
        camera.projectionMatrix.makePerspective((area.left - x) * share, (area.right - x) * share, (area.top - y) * share, (area.bottom - y) * share, camera.near, camera.far)
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
        let scene = objects.lamp.group.parent
        while (scene?.parent) scene = scene.parent
        engine.renderer.shadowMap.needsUpdate = true
        engine.renderer.render(scene as never, camera)
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = Math.round((width * (area.top - area.bottom)) / (area.right - area.left))
        const context = canvas.getContext('2d')
        if (!context) return ''
        // The blur hides the low resolution, and the browser makes the picture large without steps.
        context.imageSmoothingQuality = 'high'
        context.filter = 'blur(0.7px)'
        context.drawImage(engine.renderer.domElement, 0, 0, canvas.width, canvas.height)
        return canvas.toDataURL('image/png')
      },
      { area, width, light, match: MATCH[kind] },
    )
    save(`${light}-${kind}`, data, 62)
  }
  if (kind === 'wide') save('slats', await page.evaluate(drawSlats, SLATS), 42)
  await context.close()
}
await browser.close()

/** Draws the slats of the shutter flat, from the oak of the room. The style sheet gives them their round form. */
async function drawSlats({ count, width, height, pixels }: typeof SLATS) {
  const { engine } = window.room
  const path = '/src/world/objects/SolidBuilder.ts'
  const { SolidBuilder } = (await import(path)) as typeof import('../src/world/objects/SolidBuilder.ts')
  const { lamp } = engine.objects
  const wood = new SolidBuilder()
  for (let index = 0; index < count; index++) wood.block({ x: 0, y: index * height, z: 0, width, height, depth: 10, bevel: 0, grain: 'x', seed: 911 + index * 7, tint: 1 + ((index * 5) % 3) * 0.05 })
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
  engine.renderer.render(scene, camera)
  const canvas = document.createElement('canvas')
  canvas.width = pixels.width
  canvas.height = pixels.height
  const context = canvas.getContext('2d')
  if (!context) return ''
  context.imageSmoothingQuality = 'high'
  context.drawImage(engine.renderer.domElement, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}
