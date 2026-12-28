import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Vector3, type BufferGeometry } from 'three'
import { DESK } from '../../deskPlan.ts'
import { FLAPS, buildBoxBrass, buildBoxWood, buildFlap, buildMoving, HOLES, MOVING, poseOf, type MovingPart } from './boxForm.ts'
import { BOX, FACE, goalOfLever, knobAt, LETTER, LEVER_MODES, modeBeside, onFace, unitFromNear } from './boxPlan.ts'
import { placeBoxSlip, placeBoxStrip } from './boxPapersPlace.ts'
import { buildCloth, buildNotice, CLOTH, NOTICE, pushOut } from './clothForm.ts'

const WINDOWS = [[1440, 860], [820, 600], [844, 390], [667, 375]] as const
const boxOf = (geometry: BufferGeometry) => new Box3().setFromArray(geometry.getAttribute('position').array)
const placed = (part: MovingPart, value: number) => {
  const form = buildMoving()[MOVING.indexOf(part)]
  assert.ok(form)
  return boxOf(form.applyMatrix4(poseOf(part, value)))
}

void test('the first motion takes the lever halfway to the new position, and an unknown mode is at no position', () => {
  assert.equal(goalOfLever('OPEN', null), 2)
  assert.equal(goalOfLever('OPEN', 'ALLOWLIST'), 1.5)
  assert.equal(goalOfLever('OPEN', 'OFF'), 1)
  for (const [index] of LEVER_MODES.entries()) assert.notEqual(goalOfLever(null, null), index)
})

void test('the lever has a next position on each side, but none after the ends', () => {
  assert.equal(modeBeside('ALLOWLIST', 1), 'OPEN')
  assert.equal(modeBeside('ALLOWLIST', -1), 'OFF')
  assert.equal(modeBeside('OPEN', 1), null)
  assert.equal(modeBeside('OFF', -1), null)
})

void test('in each low window, the complete face is in the view, and its words have 12 pixels', () => {
  for (const [width, height] of WINDOWS) {
    const face = onFace(FACE, { width, height })
    assert.ok(face.left > 0 && face.top > 0 && face.left + face.width < width && face.top + face.height < height, `${String(width)}×${String(height)}`)
    assert.ok(unitFromNear({ width, height }) * LETTER >= 12, `${String(width)}×${String(height)}: ${String(unitFromNear({ width, height }) * LETTER)} px`)
  }
})

void test('the openings of the face are apart from each other and inside of it', () => {
  for (const [index, [left, low, right, high]] of HOLES.entries()) {
    assert.ok(left > FACE.left && right < FACE.right && low > FACE.low && high < FACE.high)
    for (const [a, b, c, d] of HOLES.slice(index + 1)) assert.ok(a >= right || c <= left || b >= high || d <= low)
  }
})

void test('the box stands on the desk top, in front of the shelves', () => {
  const { min, max } = boxOf(buildBoxWood())
  assert.ok(Math.abs(min.y) < 0.01)
  assert.ok(Math.abs(max.y - BOX.height) < 0.01)
  assert.ok(BOX.z + min.z > DESK.back)
  assert.ok(boxOf(buildBoxBrass()).min.y > BOX.foot)
})

void test('the closed guard is in front of the knob at each position, and the open one leaves the way free', () => {
  for (const at of [0, 0.5, 1, 1.5, 2]) {
    const knob = placed('lever', at)
    assert.ok(placed('guard', 0).max.z > knob.max.z, `position ${String(at)}`)
    assert.ok(placed('guard', 1).max.x < knob.min.x, `position ${String(at)}`)
  }
})

void test('the cloth covers the wood, the guard, and the crank, and its hem hangs over the bar below the face', () => {
  const { min, max } = boxOf(buildCloth())
  const wood = boxOf(buildBoxWood())
  assert.ok(min.x < wood.min.x && max.x > wood.max.x && max.y > wood.max.y)
  assert.ok(min.y > BOX.foot && min.y < FACE.low + 4, `The hem is at ${String(min.y)}.`)
  for (const part of MOVING) {
    if (part === 'pin') continue
    const place = placed(part, 0)
    const [x, y] = [(place.min.x + place.max.x) / 2, (place.min.y + place.max.y) / 2]
    assert.ok(CLOTH.front + pushOut(x, y) > place.max.z, `${part}: ${String(CLOTH.front + pushOut(x, y))} mm, and it needs ${String(place.max.z)}`)
  }
})

void test('no corner of the lid comes through the cloth, and the cloth is behind the paper on it', () => {
  const lid = boxOf(buildBoxWood()).max
  const point = new Vector3()
  const [cloth, paper] = [buildCloth().getAttribute('position'), buildNotice([0, 0, 1, 1]).getAttribute('position')]
  const places = Array.from({ length: cloth.count }, (_, index) => point.fromBufferAttribute(cloth, index).clone())
  for (const { x, y, z } of places) {
    if (y < lid.y && y > BOX.foot + 10 && z > 0) assert.ok(Math.abs(x) > lid.x || z > lid.z, `${String([x, y, z])} is in the lid`)
  }
  for (let index = 0; index < paper.count; index++) {
    point.fromBufferAttribute(paper, index)
    const behind = places.filter(({ x, y, z }) => z > 0 && Math.abs(x - point.x) < 3 && Math.abs(y - point.y - NOTICE.y) < 5)
    for (const { z } of behind) assert.ok(point.z > z, `the cloth is ${String(z - point.z)} mm in front of the paper at ${String([point.x, point.y])}`)
  }
})

void test('each form of a flap has another outline', () => {
  const outlines = FLAPS.map((form) => Array.from(buildFlap(form, [0, 0, 1, 1]).getAttribute('position').array).map((value) => value.toFixed(2)).join())
  assert.equal(new Set(outlines).size, FLAPS.length)
})

void test('the slip and the strip are in the window, and the slip leaves the lever free', () => {
  for (const [width, height] of [...WINDOWS, [390, 844]] as const) {
    const screen = { width, height }
    const long = Array.from({ length: 10 }, () => 'x'.repeat(200))
    for (const { left, top, width: wide, height: tall } of [placeBoxSlip(screen, false), placeBoxSlip(screen, true), placeBoxStrip(screen, ['x'], 13), placeBoxStrip(screen, long, 13)]) {
      assert.ok(left >= 0 && top >= 0 && left + wide <= width && top + tall <= height, `${String(width)}×${String(height)}`)
    }
    const words = onFace({ left: FACE.left, right: -66, low: knobAt(0), high: knobAt(2) }, screen)
    const slip = placeBoxSlip(screen, false)
    assert.ok(slip.left >= words.left + words.width || slip.top >= words.top + words.height, `${String(width)}×${String(height)}`)
  }
})
