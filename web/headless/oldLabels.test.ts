import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Material, MathUtils, Matrix4, Mesh, Vector3, type BufferAttribute, type Object3D } from 'three'
import type { LabelRing } from '../src/world/objects/LabelRing.ts'
import type { Room } from '../src/world/room.ts'
import type { BodyParts } from '../src/world/objects/RoomObject.ts'

const { tokens } = await import('../src/design/design.ts')
const { createRoom } = await import('../src/world/room.ts')
const { BOOK_WHEEL } = await import('../src/world/objects/wheelPlan.ts')
const { Motor, SoftSpring } = await import('../src/world/springs.ts')
const { lampBeam, moonBeam } = await import('../src/world/objects/beams.ts')
const { LabelRing: Ring } = await import('../src/world/objects/LabelRing.ts')
const { CARD } = await import('../src/world/objects/caseForm.ts')
const { hookOf } = await import('../src/world/objects/ringPlace.ts')
const { fromWall } = await import('../src/world/papers/route.ts')
const { layOutFilmRoom } = await import('../src/world/rooms/films/layout.ts')
const { WARM_LIGHT } = await import('../src/world/objects/lampLight.ts')

const room = createRoom({ bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens, BOOK_WHEEL)
const names = Array.from({ length: 9 }, (_, index) => ({ id: String(index), name: `Label ${String(index)}` }))

const shadeMaterial = new Material()

function hangLabels(count = 5, place: Room = room) {
  const motor = new Motor()
  const own = () => Object.assign(new Material(), { map: null, near: { value: 0 } })
  const materials = { oldLabel: own(), spareLabel: own(), ringBrass: own(), lightBrass: () => undefined, shade: shadeMaterial }
  const ring = new Ring({ materials, room: place, motor } as unknown as BodyParts)
  const spare = { onPrint: () => undefined, setNames: () => undefined, rectOf: () => [0, 0, 0.5, 0.5] as const, patch: () => [0, 0, 0.1, 0.1] as const }
  ring.setLabels(names.slice(0, count), spare, true, null)
  return { ring, motor, spare }
}

/** The parts of the ring that are in the picture and throw a shadow. */
function castersOf(ring: LabelRing): Mesh[] {
  const found: Mesh[] = []
  const look = (object: Object3D) => {
    if (!object.visible) return
    if (object instanceof Mesh && object.castShadow) found.push(object as Mesh)
    object.children.forEach(look)
  }
  ring.group.updateWorldMatrix(true, true)
  look(ring.group)
  return found
}

type Triangle = readonly [Vector3, Vector3, Vector3]

/** The triangles that a part draws now. */
function trianglesOf(mesh: Mesh, matrix = mesh.matrixWorld): Triangle[] {
  const { index, drawRange: { start, count } } = mesh.geometry
  const place = mesh.geometry.getAttribute('position')
  const end = Math.min(index?.count ?? place.count, start + count)
  const at = (corner: number) => new Vector3().fromBufferAttribute(place, index ? index.getX(corner) : corner).applyMatrix4(matrix)
  return Array.from({ length: Math.floor((end - start) / 3) }, (_, triangle) => [0, 1, 2].map((corner) => at(start + triangle * 3 + corner)) as unknown as Triangle)
}

/** The nearest face to the reader at a place, among the ones that look to the reader, or among the ones that look away. */
function depthAt(triangles: readonly Triangle[], x: number, y: number, isShadow: boolean): number {
  return Math.max(-Infinity, ...triangles.flatMap(([a, b, c]) => {
    const cross = (from: Vector3, to: Vector3) => (to.x - from.x) * (y - from.y) - (x - from.x) * (to.y - from.y)
    const [ab, bc, ca] = [cross(a, b), cross(b, c), cross(c, a)]
    const area = ab + bc + ca
    if (Math.abs(area) < 1e-6 || area < 0 !== isShadow || Math.min(ab / area, bc / area, ca / area) < 0) return []
    return [(bc * a.z + ca * b.z + ab * c.z) / area]
  }))
}

const beams = [lampBeam(room, WARM_LIGHT, room.lamp.top - 130), moonBeam(room, tokens)]
type Beam = typeof beams[number]

/** The air that a light needs between a paper and the form that throws a shadow on it, in millimeters. */
const airFor = ({ shadow: { bias, normalBias, camera: { near, far } }, position }: Beam, z: number): number =>
  normalBias + (-bias * (position.z - z) ** 2 * (far - near)) / (near * far)

function shadowOf(ring: LabelRing, { position }: Beam) {
  const meshes = castersOf(ring).filter(({ name }) => !name.startsWith('the '))
  const seen = meshes.flatMap((mesh) => trianglesOf(mesh))
  const shadow = meshes.flatMap((mesh) => {
    // The light looks straight at the wall.
    const [toLight, back] = [new Matrix4().makeTranslation(0, 0, -position.z), new Matrix4().makeTranslation(0, 0, position.z)]
    mesh.modelViewMatrix.multiplyMatrices(toLight, mesh.matrixWorld)
    ;(mesh.onBeforeShadow as () => void)()
    const triangles = trianglesOf(mesh, back.multiply(mesh.modelViewMatrix))
    ;(mesh.onAfterShadow as () => void)()
    return triangles
  })
  return { seen, shadow }
}

/** The form of the shadow is in front of the paper, and not so far that the paper is in its own shadow. */
function checkShadowAt(ring: LabelRing, x: number, y: number, name: string) {
  for (const beam of beams) {
    const { seen, shadow } = shadowOf(ring, beam)
    const [paper, form] = [depthAt(seen, x, y, false), depthAt(shadow, x, y, true)]
    assert.ok(form > paper + 0.5, `${name}: the shadow starts ${(paper - form).toFixed(1)} mm behind the paper`)
    assert.ok(form - paper < airFor(beam, paper) - 0.5, `${name}: the paper is in its own shadow, ${(form - paper).toFixed(1)} mm of ${airFor(beam, paper).toFixed(1)}`)
  }
}

void test('the chosen case and its card throw their shadow on the labels behind them, and none on themselves, in the motion and after it', () => {
  const { ring, motor } = hangLabels()
  ring.choose('0')
  let frames = 0
  const check = () => {
    const box = ring.boxOf(null)
    if (!box) return
    // A place on the leaf that the front leaf turns away from. The box is the one of the open card.
    const [middle, turn] = [box.low.clone().lerp(box.high, 0.5), box.angle + Math.PI / 2]
    checkShadowAt(ring, middle.x + Math.cos(turn) * CARD.wide * 0.6, middle.y + Math.sin(turn) * CARD.wide * 0.6, `frame ${String(frames)}`)
  }
  while (motor.isMoving && frames < 600) {
    motor.tick(1 / 60, 1000 / 60)
    frames++
    if (frames % 5 === 0) check()
  }
  assert.ok(!motor.isMoving && frames > 30, String(frames))
  check()
  // At rest, each light has enough air between the card and the labels behind it.
  const box = ring.boxOf(null)
  assert.ok(box)
  const x = (box.low.x + box.high.x) / 2
  const low = Math.min(box.low.y, box.high.y)
  for (const beam of beams) {
    const { seen, shadow } = shadowOf(ring, beam)
    const label = depthAt(seen, x, low - 6, false)
    const air = depthAt(shadow, x, low + 3, true) - label
    assert.ok(air > airFor(beam, label), `${air.toFixed(1)} mm of ${airFor(beam, label).toFixed(1)} mm`)
  }
})

/** The light looks for a shadow in a circle of this size, so a tilted paper needs more air. */
const SOFT_MM = 8
const MOST_TILT = 0.4

void test('no paper is in its own shadow while a torn label falls and comes nearer to the lamp', () => {
  const { ring, motor, spare } = hangLabels()
  ring.choose('0')
  while (motor.isMoving) motor.tick(1 / 60, 1000 / 60)
  ring.setLabels(names.slice(1, 5), spare, true, '0')
  let far = 0
  for (let frame = 0; frame < 90; frame++) {
    motor.tick(1 / 60, 1000 / 60)
    if (frame % 4 !== 0) continue
    ring.group.updateWorldMatrix(true, true)
    for (const mesh of castersOf(ring).filter(({ name, geometry }) => !name.startsWith('the ') && geometry.userData['forms'])) {
      const { elements } = mesh.matrixWorld
      // At the wall, only the leaf turns, around its fold. The test above has it.
      if (elements[14] - hookOf(room).z < 8) continue
      const tilt = Math.acos(Math.min(1, Math.abs(elements[10])))
      if (tilt > MOST_TILT) continue
      mesh.modelViewMatrix.identity()
      ;(mesh.onBeforeShadow as () => void)()
      const lift = mesh.modelViewMatrix.elements[14]
      ;(mesh.onAfterShadow as () => void)()
      for (const beam of beams) {
        const need = 0.8 + Math.tan(tilt) * SOFT_MM
        const air = airFor(beam, elements[14])
        assert.ok(air - lift > need, `frame ${String(frame)}: ${(air - lift).toFixed(1)} mm of ${need.toFixed(1)} mm, ${(elements[14] - hookOf(room).z).toFixed(0)} mm off the wall`)
      }
      far = Math.max(far, elements[14] - hookOf(room).z)
    }
  }
  assert.ok(far > 30, `${far.toFixed(0)} mm off the wall`)
})

void test('a soft shadow comes out from behind the chosen case and its card, and it lies between them and the other labels', () => {
  const { ring, motor } = hangLabels()
  const shades: Mesh[] = []
  ring.group.traverse((object) => {
    if (object instanceof Mesh && object.material === shadeMaterial) shades.push(object as Mesh)
  })
  assert.equal(shades.length, 2)
  const boxes = () => shades.map((shade) => {
    ring.group.updateWorldMatrix(true, true)
    return shade.visible ? new Box3().setFromObject(shade, true) : null
  })
  assert.deepEqual(boxes(), [null, null])
  ring.choose('0')
  let before = boxes()
  while (motor.isMoving) {
    motor.tick(1 / 60, 1000 / 60)
    const now = boxes()
    now.forEach((box, index) => {
      const last = before[index]
      // A shade that starts is hidden behind its paper, so only one that is there already can jump.
      if (box && last) assert.ok(box.min.distanceTo(last.min) < 45 && box.max.distanceTo(last.max) < 45, `${String(index)}: ${box.min.distanceTo(last.min).toFixed(0)} mm`)
    })
    before = now
  }
  const papers = castersOf(ring).filter(({ name }) => !name.startsWith('the ')).flatMap((mesh) => trianglesOf(mesh))
  const chosen = ring.boxOf(null)
  assert.ok(chosen)
  const low = Math.min(chosen.low.y, chosen.high.y)
  const middle = (chosen.low.x + chosen.high.x) / 2
  for (const box of boxes()) {
    assert.ok(box)
    assert.ok(box.max.z < depthAt(papers, middle, low + 3, false))
    assert.ok(box.min.z > depthAt(papers, middle, low - 6, false))
  }
})

/** The depth of the label editor in front of the reader, see `LabelEditor.tsx`. */
const EDITOR_Z = 150

/** The label of a removed shelf goes to the ring, as `LabelEditor` and `Papers` move it. */
function sendLabel(ring: LabelRing) {
  const way = new SoftSpring(1, 0.0006, tokens['motion.paper'], tokens['motion.take'])
  let isReady = false
  const arrive = ring.expect(() => { isReady = true })
  let isThere = false
  return {
    get isReady() { return isReady },
    get isThere() { return isThere },
    get z() { return MathUtils.lerp(ring.place.z, EDITOR_Z, fromWall(way.value).deep) },
    step: (seconds: number) => {
      if (!isReady || isThere) return
      way.aim(0)
      way.step(seconds)
      isThere = way.value === 0 && way.isAtRest
      if (isThere) arrive()
    },
  }
}

/** The nearest part of the ring and its cases to the reader. */
const frontOf = (ring: LabelRing) => Math.max(...castersOf(ring).filter(({ geometry }) => (geometry.getAttribute('position') as BufferAttribute | undefined)?.count).map((mesh) => new Box3().setFromObject(mesh, true).max.z))

const rooms = [['books', room], ['films', layOutFilmRoom({ bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens)]] as const

void test('the ring never comes through a label on its way to it: the label is always nearer to the reader', () => {
  for (const [name, place] of rooms) for (const count of [0, 1, 4, 5, 9]) for (const rate of [30, 60, 144]) {
    const { ring, motor, spare } = hangLabels(count, place)
    const label = sendLabel(ring)
    ring.setLabels([{ id: 'new', name: 'New' }, ...names.slice(0, count)], spare, false, null)
    let frames = 0
    while ((motor.isMoving || !label.isThere) && frames < 6 * rate) {
      frames++
      motor.tick(1 / rate, 1000 / rate)
      label.step(1 / rate)
      if (!label.isReady || label.isThere) continue
      const air = label.z - frontOf(ring)
      assert.ok(air > 1, `${name}, ${String(count)} labels, ${String(rate)} frames in a second: ${air.toFixed(1)} mm in frame ${String(frames)}`)
    }
    assert.ok(label.isThere && !motor.isMoving, `${name}, ${String(count)} labels: the label is in its case`)
    assert.equal(ring.order.length, count + 1)
  }
})

void test('the next new case waits until the label before it is in its case', () => {
  const { ring, motor, spare } = hangLabels(2)
  const [first, second] = [sendLabel(ring), sendLabel(ring)]
  ring.setLabels([{ id: 'b', name: 'B' }, { id: 'a', name: 'A' }, ...names.slice(0, 2)], spare, false, null)
  for (let frame = 0; frame < 900 && (motor.isMoving || !second.isThere); frame++) {
    motor.tick(1 / 60, 1000 / 60)
    for (const label of [first, second]) label.step(1 / 60)
    if (second.isReady) assert.ok(first.isThere)
    for (const label of [first, second]) if (label.isReady && !label.isThere) assert.ok(label.z > frontOf(ring) + 1, `frame ${String(frame)}`)
  }
  assert.ok(second.isThere && !motor.isMoving)
  assert.equal(ring.order.length, 4)
})
