import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, type Texture, type WebGLRenderer } from 'three'
import { PicturesAhead } from './PicturesAhead.ts'

/** A room with one picture of words for each size, in pixels, and the bytes that each call sends. */
function roomWith(...sizes: number[]) {
  const memory = { textures: 0 }
  const sent: number[] = []
  const initTexture = (texture: Texture) => {
    memory.textures++
    sent.push((texture.image as { width: number }).width * 4)
  }
  const pictures = new PicturesAhead({ info: { memory }, initTexture } as unknown as WebGLRenderer)
  const room = new Group()
  for (const width of sizes) room.add(new Mesh(undefined, new MeshBasicMaterial({ map: new CanvasTexture({ width, height: 1 } as HTMLCanvasElement) })))
  const send = (most?: number) => {
    sent.length = 0
    return pictures.send(room, most) ? [...sent] : null
  }
  return { room, send }
}

void test('one call sends one picture, or as many as the limit has space for, and each picture goes one time', () => {
  const { send } = roomWith(100, 50, 50, 300, 10)
  assert.deepEqual(send(), [400])
  assert.deepEqual(send(400), [200, 200])
  assert.deepEqual(send(400), [1200], 'A picture that is larger than the limit goes alone.')
  assert.deepEqual(send(400), [40])
  assert.equal(send(400), null)
})

void test('a hidden thing keeps its picture for itself', () => {
  const { room, send } = roomWith(100)
  for (const thing of room.children) thing.visible = false
  assert.equal(send(400), null)
})
