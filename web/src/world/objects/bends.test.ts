import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferGeometry } from 'three'
import { buildTent, leanOf } from '../visit/tentForm.ts'
import { ADDRESS_BOOK, BLOCK, Spine } from './bookForms.ts'
import { AJAR, bendOf, bodyOf, flapOf, formOf, layFlap, MOUTH, mouthShade, openingOf, PLACES, pointAt, styleOf, type EnvelopeStyle } from './envelopeForm.ts'
import { LiveForm } from './LiveForm.ts'
import { ENVELOPE } from './plans.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { addWire, straightsOf } from './wire.ts'

function pointsOf(geometry: BufferGeometry): Vector3[] {
  const position = geometry.getAttribute('position')
  return Array.from({ length: position.count }, (_, index) => new Vector3().fromBufferAttribute(position, index))
}

/** The back of an envelope. @param turn how far its flap is open */
const backOf = (style: EnvelopeStyle, turn: number) => new LiveForm([bodyOf(style, ENVELOPE, 0, { turn, stacked: 1 }), openingOf(style, ENVELOPE, 0), ...flapOf(style, ENVELOPE, 0, () => ({ turn, stacked: 1 }))])

void test('the pieces of a bent wire meet: a bend is as long as the space between two straight pieces', () => {
  const bend = 5
  const [first, second] = straightsOf([[0, 0, 0], [0, 40, 0], [30, 40, 0]], bend)
  assert.ok(Math.abs(first.to.distanceTo(second.from) - bend * Math.SQRT2) < 1e-6)
  assert.deepEqual([first.from.toArray(), second.to.toArray()], [[0, 0, 0], [30, 40, 0]])
})

void test('a wire has the same thickness in its bend', () => {
  const [radius, bend] = [1.1, 5]
  const wire = new SolidBuilder()
  addWire(wire, [[0, 0, 0], [0, 40, 0], [30, 40, 0]], radius, bend)
  const middle = new Vector3(bend, 40 - bend, 0)
  for (const point of pointsOf(wire.build())) {
    // In the corner, the middle line of the wire is a quarter of a circle.
    if (point.x >= bend || point.y <= 40 - bend) continue
    const flat = Math.hypot(point.x - middle.x, point.y - middle.y)
    assert.ok(Math.abs(Math.hypot(flat - bend, point.z) - radius) < 0.02, `${String(point.toArray())} is not on the wire`)
  }
})

void test('two envelopes have different flaps, and one envelope always has the same one', () => {
  assert.deepEqual(styleOf('a'), styleOf('a'))
  const link = (time: string) => formOf({ id: `password-link-${time}`, kind: 'PASSWORD_LINK_USED' })
  assert.equal(link('2026-01-02T03:04:05Z'), link('2026-01-02T03:04:06.7Z'))
  const flaps = new Set(['a', 'b', 'c', 'd', 'e'].map((id) => styleOf(id).flap.toFixed(4)))
  assert.equal(flaps.size, 5)
})

void test('the flap of an envelope has a round end, and it stays on the envelope', () => {
  assert.ok(Math.abs(pointAt(0.5, 0.15) - 1) < 1e-9)
  assert.ok(Math.abs(pointAt(0, 0.15)) < 1e-9)
  // A sharp point goes down as fast at its end as everywhere else. A round one is almost flat there.
  assert.ok(pointAt(0.5, 0.15) - pointAt(0.49, 0.15) < 0.006)
  for (const id of ['a', 'b', 'c', 'd']) {
    const { geometry } = backOf(styleOf(id), 0)
    assert.ok([...geometry.getAttribute('tint').array].every((tint) => tint > 0.15 && tint < 2.1), 'a place without a brightness is black')
    for (const { x, y } of pointsOf(geometry)) {
      assert.ok(x >= -1e-6 && x <= ENVELOPE.width + 1e-6 && y >= -1e-6 && y <= ENVELOPE.height + 1e-6)
    }
  }
})

void test('the folded card has a round fold and two feet at the same height', () => {
  const [width, height] = [150, 88]
  const points = pointsOf(buildTent(width, height))
  const lowest = (side: number) => Math.min(...points.filter(({ z }) => Math.sign(z) === side).map(({ y }) => y))
  assert.ok(Math.abs(lowest(1)) < 1e-3 && Math.abs(lowest(-1)) < 1e-3)
  const top = Math.max(...points.map(({ y }) => y))
  assert.ok(top > height * Math.cos(leanOf(height)) && top < height + 1.5)
  // Two sheets that meet in an edge are almost at the same place there. A round fold is wide at once.
  const fold = points.filter(({ y }) => y > top - 0.5)
  assert.ok(Math.max(...fold.map(({ z }) => z)) - Math.min(...fold.map(({ z }) => z)) > 1.5, 'the fold is an edge')
})

void test('the words of the folded card cover its whole front, and its other sides are blank', () => {
  const [width, height] = [150, 88]
  const rect = [0.25, 0.5, 0.5, 0.4] as const
  const tent = buildTent(width, height, { rect, length: height })
  const [position, places, uv] = [tent.getAttribute('position'), tent.getAttribute('pictureRect'), tent.getAttribute('uv')]
  const seen = pointsOf(tent).map((point, index) => ({ point, x: places.getX(index), y: places.getY(index), grain: places.getZ(index) + places.getW(index) }))
  assert.equal(position.count, uv.count)
  // The coordinates of the pattern don't move the picture.
  assert.ok(seen.every(({ grain }) => grain === 0))
  // The two points of the front foot, and the two ends of the front.
  const [left, right, ...above] = seen
  const [upLeft] = above
  assert.ok(upLeft)
  assert.deepEqual([left.point.x, left.point.y, right.point.x], [-width / 2, 0, width / 2])
  assert.ok(left.point.z > 0)
  assert.deepEqual([left.x, right.x].map((x) => x.toFixed(4)), ['0.2500', '0.7500'])
  assert.equal(left.y, 0.5)
  assert.ok(Math.abs(upLeft.point.distanceTo(left.point) - height) < 0.01, 'the front is as long as the picture')
  // The other points show the ground just below the upper edge.
  assert.ok(above.every(({ y }) => y > 0.89 && y < 0.9))
})

void test('the flap of an opened envelope stands off the paper, and it keeps its length', () => {
  const long = 20
  assert.equal(layFlap(bendOf(0), long, long).z, 0)
  const end = layFlap(bendOf(AJAR), long, long)
  assert.ok(end.z > long * 0.2 && end.y < 0)
  // The steps along the paper are as long as the paper.
  const points = Array.from({ length: 41 }, (_, step) => layFlap(bendOf(AJAR), (long * step) / 40, long))
  const way = points.slice(1).reduce((sum, { y, z }, index) => sum + Math.hypot(y - (points[index]?.y ?? 0), z - (points[index]?.z ?? 0)), 0)
  assert.ok(Math.abs(way - long) < 0.3, String(way))
})

void test('an opened envelope is as wide and as high as a shut one, and only its flap comes forward', () => {
  const style = styleOf('a')
  const boxOf = (geometry: BufferGeometry) => {
    geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox ?? assert.fail('The geometry has no size.')
    return { min, max }
  }
  const shut = boxOf(backOf(style, 0).geometry)
  const open = boxOf(backOf(style, AJAR).geometry)
  for (const axis of ['x', 'y'] as const) {
    assert.ok(Math.abs(shut.min[axis] - open.min[axis]) < 0.2 && Math.abs(shut.max[axis] - open.max[axis]) < 0.2, axis)
  }
  assert.ok(open.max.z > shut.max.z + 2)
})

void test('the reader sees the opening below the whole edge of an open flap, and a shut flap covers it', () => {
  const { height } = ENVELOPE
  for (const id of ['a', 'b', 'c', 'd', 'e']) {
    const { flap, tip } = styleOf(id)
    for (const x of PLACES.filter((each) => each > 0.18 && each < 0.82)) {
      const lowest = (turn: number) => Math.min(...[0.25, 0.5, 0.75, 1].map((share) => layFlap(bendOf(turn), height * flap * pointAt(x, tip) * share, height * flap).y))
      const mouth = -height * MOUTH * pointAt(x, 0.04)
      assert.ok(lowest(AJAR) - mouth > 0.5, `${id} at ${x.toFixed(2)}: ${String(lowest(AJAR) - mouth)}`)
      assert.ok(lowest(0) < mouth, id)
    }
  }
})

void test('a flap that lies behind the envelope throws no shadow on its front, and one that stands over it does', () => {
  const { height } = ENVELOPE
  /** The least light just below the edge of the opening, in parts of the light far below it. */
  const lightAt = (turn: number) => {
    const { geometry } = new LiveForm([bodyOf(styleOf('a'), ENVELOPE, 0, { turn, stacked: 0 })])
    const tint = geometry.getAttribute('tint')
    const rows = pointsOf(geometry).map((point, index) => ({ x: point.x, y: point.y, light: tint.getX(index) })).filter(({ x }) => Math.abs(x - ENVELOPE.width * 0.25) < ENVELOPE.width * 0.04)
    const mouth = Math.max(...rows.map(({ y }) => y))
    return Math.min(...rows.filter(({ y }) => y > mouth - height * 0.03).map(({ light }) => light)) / Math.max(...rows.filter(({ y }) => y < mouth - height * 0.12).map(({ light }) => light))
  }
  assert.ok(lightAt(AJAR) < 0.8, String(lightAt(AJAR)))
  assert.ok(lightAt(1) > 0.84, String(lightAt(1)))
  // The opening throws its own shadow on the sheet behind it, inside of the envelope.
  const shade = pointsOf(mouthShade(ENVELOPE, 0))
  assert.ok(shade.every(({ x, y }) => x >= 0 && x <= ENVELOPE.width && y > 0 && y <= height))
})

void test('the bare strip with the gum follows the edge of the flap without teeth', () => {
  const style = styleOf('a')
  const [, inner] = flapOf(style, ENVELOPE, 0, () => ({ turn: 1, stacked: 0 }))
  assert.ok(inner)
  const spot = { x: 0, y: 0, z: 0, tint: 1 }
  /** Where the light of the inner side changes from the lining to the gum, from the edge, in millimeters. */
  const wides = PLACES.flatMap((_, column) => {
    const rows = Array.from({ length: inner.rows }, (_, row) => {
      inner.at(column, row, spot)
      return { ...spot }
    })
    const last = rows.at(-1)
    const at = rows.findIndex(({ tint }, row) => row > 0 && tint > (rows[row - 1]?.tint ?? 0) + 0.05)
    if (at < 0 || !last) return []
    const [before, after] = [rows[at - 1], rows[at]]
    if (Math.hypot(last.y - (rows[0]?.y ?? 0), last.z) < ENVELOPE.height * 0.12) return []
    // The change goes over the space between two rows.
    return [{ change: Math.abs(after.y - before.y), wide: Math.abs(last.y - after.y) }]
  })
  assert.ok(wides.length > 10)
  assert.ok(wides.every(({ change }) => change < ENVELOPE.height * 0.01), 'The edge of the lining is not sharp.')
  const all = wides.map(({ wide }) => wide)
  assert.ok(Math.max(...all) - Math.min(...all) < ENVELOPE.height * 0.01, `${Math.min(...all).toFixed(2)} to ${Math.max(...all).toFixed(2)} mm`)
})

void test('in an open book, the cloth goes in a slope from board to board and stays behind the pages', () => {
  const spine = new Spine(ADDRESS_BOOK)
  for (const share of [0.1, 0.5, 0.9]) {
    const left = BLOCK * share
    const plane = BLOCK - left + 2
    spine.set(plane, left, Math.PI)
    const points = pointsOf(spine.geometry)
    // The outer sides of the two boards are the back of the pages.
    const [right, other] = [0, plane - left - 2]
    const lowest = Math.min(right, other)
    for (const { x, z } of points) assert.ok(z < (x > 0 ? right : other) + 1.1, `share ${String(share)}: ${String(x)} ${String(z)}`)
    assert.ok(points.every(({ x, z }) => Math.abs(x) < 3.2 && z > lowest - 0.6))
  }
  spine.dispose()
})
