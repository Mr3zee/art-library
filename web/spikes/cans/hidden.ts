// The points that a card shades in the order of drawing, and the part of them that the picture shows. The method is from round three of the
// performance work. Usage: node spikes/cans/hidden.ts 1920x1080@1 VARIANT...
import type { Group, Scene } from 'three'
import { launch } from '../../scale/silent.ts'
import { openVariant, refuseInQuietWindow } from './pages.ts'

const [, , size = '1920x1080@1', ...variants] = process.argv
refuseInQuietWindow()
const browser = await launch('chromium')
for (const variant of variants) {
  const page = await openVariant(browser, variant, { size })
  const rows = await page.evaluate(() => {
    const { engine } = window.room
    const { renderer } = engine
    const { camera } = engine.rig
    const gl = renderer.getContext() as WebGL2RenderingContext
    // The test of the engine isn't for this, so the root is private.
    const root = Reflect.get(engine, 'root') as Group
    const scene = root.parent as Scene
    let part = ''
    let wanted = ''
    let isCounting = false
    const parts = new Set<string>()
    root.traverseVisible((object) => {
      if (!('isMesh' in object) || !('material' in object)) return
      const name = Object.entries(engine.materials).find(([, value]) => value === object.material || (value && typeof value === 'object' && !('isMaterial' in value) && Object.values(value as object).includes(object.material)))?.[0] ?? '?'
      parts.add(name)
      const before = object.onBeforeRender.bind(object)
      object.onBeforeRender = (...values) => { part = name; before(...values) }
    })
    for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const) {
      const own = (gl[name] as (...values: number[]) => void).bind(gl)
      Reflect.set(gl, name, (...values: number[]) => {
        if (!wanted || renderer.getRenderTarget() !== null) { own(...values); return }
        const was = gl.isEnabled(gl.BLEND)
        const weights = [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA].map((each) => gl.getParameter(each) as number) as [number, number, number, number]
        const color = gl.getParameter(gl.BLEND_COLOR) as Float32Array
        gl.enable(gl.BLEND)
        // Each point adds a part to one channel, in place of its color.
        gl.blendColor(0, 0, 0, 0.85)
        gl.blendFuncSeparate(gl.ZERO, isCounting && (wanted === 'ALL' || part === wanted) ? gl.CONSTANT_ALPHA : gl.ONE, gl.ZERO, gl.ONE)
        own(...values)
        gl.blendFuncSeparate(...weights)
        gl.blendColor(color[0] ?? 0, color[1] ?? 0, color[2] ?? 0, color[3] ?? 0)
        if (!was) gl.disable(gl.BLEND)
      })
    }
    const { width, height } = gl.canvas
    const data = new Uint8Array(width * height * 4)
    const layers = () => {
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data)
      let sum = 0
      for (let at = 0; at < data.length; at += 4) sum += Math.log(Math.max(1, data[at] ?? 255) / 255) / Math.log(0.85)
      return (sum / (data.length / 4)) * 100
    }
    renderer.setClearColor(0xffffff, 1)
    scene.background = null
    const result: [string, number, number][] = []
    for (const name of ['ALL', ...parts]) {
      wanted = name
      isCounting = true
      renderer.render(scene, camera)
      const drawn = layers()
      isCounting = false
      renderer.render(scene, camera)
      renderer.autoClear = false
      isCounting = true
      renderer.render(scene, camera)
      renderer.autoClear = true
      result.push([name, drawn, layers()])
    }
    return result
  })
  console.log(`${size} ${variant}: part | shaded | visible | hidden, in points for 100 pixels`)
  for (const [name, drawn, seen] of rows) if (drawn > 0.4) console.log(`  ${name} | ${drawn.toFixed(1)} | ${seen.toFixed(1)} | ${(drawn - seen).toFixed(1)}`)
  await page.context().close()
}
await browser.close()
