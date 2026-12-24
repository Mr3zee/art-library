// The time until a program can draw for the first time. Usage: node spikes/cans/compile.ts 'cans&program=own' books
import { launch } from '../../scale/silent.ts'
import { load, openVariant, refuseInQuietWindow } from './pages.ts'

const variants = process.argv.slice(2)
refuseInQuietWindow()
const browser = await launch('chromium')
console.log(`the programs of items, compiled again in a new context, ${load()}`)
for (const variant of variants) {
  const page = await openVariant(browser, variant, { size: '1150x650@1' })
  const lines = await page.evaluate(() => {
    const { renderer } = window.room.engine
    const old = renderer.getContext()
    const programs = (renderer.info.programs ?? []).filter(({ cacheKey }) => /(^|,)(book|can)(,|$)/.test(cacheKey))
    const gl = document.createElement('canvas').getContext('webgl2')
    if (!gl) return ['No WebGL.']
    return programs.map((program) => {
      const [vertex = '', fragment = ''] = old.getAttachedShaders(program.program as WebGLProgram)?.map((shader) => old.getShaderSource(shader) ?? '') ?? []
      const times = [0, 1, 2, 3, 4].map((round) => {
        // A new constant in the result keeps the caches of the browser and of the driver away.
        const number = (Math.random() * 1e-6 + round * 1e-6).toFixed(12)
        const mark = (source: string) => source.replace(/\}\s*$/, source === fragment ? `  if (gl_FragCoord.x < -${number}) discard;\n}` : `  gl_Position.x += ${number};\n}`)
        const start = performance.now()
        const own = gl.createProgram()
        for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
          const shader = gl.createShader(type)
          if (!shader) continue
          gl.shaderSource(shader, mark(source))
          gl.compileShader(shader)
          gl.attachShader(own, shader)
        }
        gl.linkProgram(own)
        const isLinked = gl.getProgramParameter(own, gl.LINK_STATUS) as boolean
        gl.useProgram(own)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
        return isLinked ? performance.now() - start : NaN
      })
      return `${program.name} | ${String(fragment.length)} characters | ${times.map((time) => time.toFixed(0)).join(' ')} ms`
    })
  })
  for (const line of lines) console.log(`${variant} | ${line}`)
  await page.context().close()
}
console.log(load())
await browser.close()
