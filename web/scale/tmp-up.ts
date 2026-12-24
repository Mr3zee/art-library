import { webkit, firefox } from '@playwright/test'
import { prepare } from './silent.ts'
for (const [n, t] of [['webkit', webkit], ['firefox', firefox]] as const) {
  const b = await t.launch({ headless: n === 'webkit' }); const c = await b.newContext(); await prepare(c); const p = await c.newPage(); await p.goto(process.argv[2]! + '/first-bar.js').catch(() => 0)
  console.log(n, JSON.stringify(await p.evaluate(async () => {
    const gl = document.createElement('canvas').getContext('webgl2')!; const out: Record<string, number[]> = {}
    const px = new Uint8Array(4); const fb = gl.createFramebuffer()
    for (let r = 0; r < 4; r++) for (const flip of [0, 1]) for (const pre of [0, 1]) for (const rf of [false, true]) for (const src of ['canvas', 'data']) {
      const cv = document.createElement('canvas'); cv.width = 2360; cv.height = 1890; const x = cv.getContext('2d', { willReadFrequently: rf })!; x.font = '40px serif'; for (let i = 0; i < 40; i++) x.fillText('some text on the page ' + i, 20, 45 * i)
      if (src === 'data' && !rf) continue
      await new Promise((d) => setTimeout(d, 30))
      const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pre)
      const s = performance.now()
      if (src === 'data') { const d = x.getImageData(0, 0, 2360, 1890); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, 2360, 1890, 0, gl.RGBA, gl.UNSIGNED_BYTE, d.data) }
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cv)
      const m = performance.now(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0); gl.readPixels(5, 5, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
      const e = performance.now(); (out[`${src} flip${flip} pre${pre} rf${rf}`] ??= []).push(Math.round(m - s), Math.round(e - m)); gl.deleteTexture(tx)
    }
    return out
  }), null, 1).replace(/\n\s+(\d|\])/g, ' $1'))
  await b.close()
}
