import assert from 'node:assert/strict'
import test from 'node:test'
import type { Texture, Vector2, WebGLRenderer } from 'three'
import { PART_BYTES, PictureParts, rowsOfPart } from './PictureParts.ts'

interface Sent { left: number; bottom: number; width: number; height: number; hasSmallVersions: boolean }

/** A graphics card that writes down what it gets. */
function createCard() {
  const versions = new Map<unknown, { __version?: number }>()
  const sent: Sent[] = []
  const propertiesOf = (texture: unknown) => {
    const found = versions.get(texture) ?? {}
    versions.set(texture, found)
    return found
  }
  const renderer = {
    properties: { get: propertiesOf },
    initTexture: (texture: Texture) => {
      assert.equal(texture.source.dataReady, false, 'The complete picture goes to the graphics card.')
      propertiesOf(texture).__version = texture.version
    },
    copyTextureToTexture: (from: Texture, to: Texture, _: null, { x, y }: Vector2) => {
      const { width, height } = from.image as HTMLCanvasElement
      sent.push({ left: x, bottom: y, width, height, hasSmallVersions: to.generateMipmaps })
    },
  } as unknown as WebGLRenderer
  Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: () => undefined }) }) } })
  return { parts: new PictureParts(renderer), sent, forget: (texture: Texture) => { versions.delete(texture) } }
}

const createPicture = (width: number, height: number) => ({ version: 1, generateMipmaps: true, flipY: true, image: { width, height }, source: { dataReady: true } }) as unknown as Texture

void test('a large picture goes to the graphics card in parts, from its upper edge to its lower one', () => {
  const { parts, sent } = createCard()
  const pictures = [createPicture(2400, 1100), createPicture(600, 100)]
  let frames = 0
  for (; !parts.areThere(pictures); frames++) parts.sendNext(pictures)
  assert.equal(frames, Math.ceil(1100 / rowsOfPart(2400)) + 1)
  assert.equal(sent.length, frames)
  for (const { width, height } of sent) assert.ok(width * height * 4 <= PART_BYTES)
  const large = sent.slice(0, -1)
  let top = 1100
  for (const { bottom, height } of large) {
    top -= height
    assert.equal(bottom, top)
  }
  assert.equal(top, 0)
  // Only the last part makes the small versions, because they come from the complete picture.
  assert.deepEqual(large.map(({ hasSmallVersions }) => hasSmallVersions), large.map((_, index) => index === large.length - 1))
})

void test('a change sends only its own place', () => {
  const { parts, sent } = createCard()
  const picture = createPicture(1000, 200)
  parts.finish([picture])
  sent.length = 0
  parts.change(picture, { left: 100, top: 20, width: 300, height: 50 })
  assert.deepEqual(sent, [{ left: 100, bottom: 130, width: 300, height: 50, hasSmallVersions: true }])
})

void test('a picture that changes on its way starts again', () => {
  const { parts, sent } = createCard()
  const picture = createPicture(2400, 1100)
  parts.sendNext([picture])
  parts.change(picture, { left: 0, top: 0, width: 10, height: 10 })
  parts.finish([picture])
  assert.equal(sent.length, 1 + Math.ceil(1100 / rowsOfPart(2400)))
})

void test('a new print in the place of a picture on its way goes completely', () => {
  const { parts, sent } = createCard()
  const [old, fresh] = [createPicture(2400, 1100), createPicture(2400, 1100)]
  parts.sendNext([old])
  parts.finish([fresh])
  assert.equal(sent.length, 1 + Math.ceil(1100 / rowsOfPart(2400)))
})

void test('a picture that starts at its upper edge gets each part at its own place, and no small versions when it has none', () => {
  const { parts, sent } = createCard()
  const picture = Object.assign(createPicture(100, 250), { flipY: false, generateMipmaps: false })
  while (!parts.areThere([picture])) parts.sendNext([picture], 40_000)
  assert.deepEqual(sent.map(({ bottom, height }) => [bottom, height]), [[0, 100], [100, 100], [200, 50]])
  assert.ok(sent.every(({ hasSmallVersions }) => !hasSmallVersions))
  assert.equal(picture.generateMipmaps, false)
})

void test('a picture that leaves the graphics card on its way goes there again from its start', () => {
  const { parts, sent, forget } = createCard()
  const picture = createPicture(100, 250)
  parts.sendNext([picture], 40_000)
  forget(picture)
  sent.length = 0
  while (!parts.areThere([picture])) parts.sendNext([picture], 40_000)
  assert.deepEqual(sent.map(({ bottom, height }) => [bottom, height]), [[150, 100], [50, 100], [0, 50]])
})
