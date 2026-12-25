import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SpotLight } from 'three'
import { WebGLExtensions } from 'three/src/renderers/webgl/WebGLExtensions.js'
import { WebGLLights } from 'three/src/renderers/webgl/WebGLLights.js'

const extensions = new WebGLExtensions({ getExtension: () => ({}) } as unknown as WebGL2RenderingContext)

/** `Picture` draws two scenes with the same materials. With equal versions, the second scene would have the lights of the first one. */
void test('three.js gives the lights of two scenes different versions, also when their numbers are the same', () => {
  const [first, second] = [0, 1].map(() => {
    const scene = new WebGLLights(extensions)
    scene.setup([new SpotLight()])
    return scene.state.version
  })
  assert.notEqual(first, second)
})
