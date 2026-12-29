import assert from 'node:assert/strict'
import test from 'node:test'
import { BoxGeometry, Group, type Texture, type WebGLRenderer } from 'three'
import { PART_BYTES, type Region } from '../PictureParts.ts'
import type { Motor } from '../springs.ts'
import { TrolleyLoader } from './TrolleyLoader.ts'

/** A loader with a graphics card that writes down the bytes of each picture that it gets. */
function createLoader() {
  const properties = new Map<unknown, { __version?: number }>()
  const of = (texture: unknown) => {
    const found = properties.get(texture) ?? {}
    properties.set(texture, found)
    return found
  }
  const sent: number[] = []
  let drawings = 0
  const renderer = {
    properties: { get: of },
    initTexture: (texture: Texture) => { of(texture).__version = texture.version },
    copyTextureToTexture: ({ image }: Texture) => { sent.push((image as HTMLCanvasElement).width * (image as HTMLCanvasElement).height * 4) },
    info: { render: { calls: 0, triangles: 0 }, autoReset: true },
    shadowMap: { needsUpdate: false },
    getRenderTarget: () => null,
    setRenderTarget: () => undefined,
    render: () => { drawings++ },
  } as unknown as WebGLRenderer
  Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: () => undefined }) }) } })
  let step: ((seconds: number) => boolean) | null = null
  const motor = { lead: () => undefined, start: (next: (seconds: number) => boolean) => { step = next }, stop: () => { step = null } } as unknown as Motor
  /** @returns `true` while the loader wants frames */
  const frame = () => {
    if (step && !step(1 / 60)) step = null
    return step !== null
  }
  return { loader: new TrolleyLoader(motor, renderer, () => new Group()), sent, frame, drawings: () => drawings }
}

function createSheet() {
  const changes: Region[] = []
  const texture = { version: 1, generateMipmaps: true, image: { width: 2100, height: 1360 }, source: { dataReady: true } } as unknown as Texture
  return { sheet: { texture, takeChanges: () => changes.splice(0) }, changes }
}

void test('the picture of the trolley goes to the graphics card in parts, and later words send only their own place', () => {
  const { loader, sent, frame } = createLoader()
  const { sheet, changes } = createSheet()
  loader.sendPicture(sheet)
  assert.ok(!loader.isPictureThere)
  let frames = 1
  while (frame()) frames++
  assert.ok(loader.isPictureThere)
  assert.equal(sent.length, frames)
  assert.ok(Math.max(...sent) <= PART_BYTES)
  assert.equal(sent.reduce((sum, bytes) => sum + bytes, 0), 2100 * 1360 * 4)
  sent.length = 0
  changes.push({ left: 0, top: 10, width: 200, height: 60 })
  loader.sendChanges()
  assert.deepEqual(sent, [200 * 60 * 4])
  assert.ok(!frame(), 'The loader draws frames without work.')
  sent.length = 0
  changes.push({ left: 0, top: 0, width: 2100, height: 700 })
  loader.sendChanges()
  assert.ok(!loader.isLoadThere)
  assert.ok(loader.isPictureThere, 'The delivery card needs nothing of the deck.')
  while (frame()) assert.ok(!loader.isLoadThere)
  assert.ok(sent.length > 1 && Math.max(...sent) <= PART_BYTES)
  assert.equal(sent.reduce((sum, bytes) => sum + bytes, 0), 2100 * 700 * 4)
})

void test('a picture that the reader sees already is there at once', () => {
  const { loader, frame } = createLoader()
  loader.sendPicture(createSheet().sheet)
  loader.finishPicture()
  assert.ok(loader.isPictureThere)
  assert.ok(!frame())
})

void test('the forms of a load come after the picture, and a new load begins again', () => {
  const { loader, frame, drawings } = createLoader()
  loader.sendPicture(createSheet().sheet)
  loader.sendForms(new BoxGeometry())
  while (!loader.isPictureThere) {
    assert.equal(drawings(), 0)
    frame()
  }
  assert.ok(!loader.isLoadThere)
  loader.sendForms(new BoxGeometry())
  while (frame()) assert.ok(!loader.isLoadThere)
  assert.ok(loader.isLoadThere)
  // The points, and then the triangles.
  assert.equal(drawings(), 3)
})
