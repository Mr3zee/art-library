import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PlaneGeometry, Vector3 } from 'three'
import { joinGeometries } from '../../objects/joinGeometries.ts'
import { CABLE_RADIUS, contactShade, floorCable, ON_FLOOR, PLUG, SOCKET, SPACE } from './floorCable.ts'

void test('the cable starts in the sleeve of the plug, lies on the floor, and never goes into it', () => {
  const [x, y, z] = ON_FLOOR[0] ?? [0, 0, 0]
  assert.ok(Math.hypot(x - SOCKET.x, z - SOCKET.z) < PLUG.sleeve)
  assert.equal(y, SOCKET.height + PLUG.axis)
  const cable = floorCable([[165, 240, -165]])
  cable.computeBoundingBox()
  assert.ok((cable.boundingBox?.min.y ?? -1) >= 0, String(cable.boundingBox?.min.y))
  assert.ok(ON_FLOOR.filter((point) => point[1] < CABLE_RADIUS + 0.2).length >= 5)
})

void test('the cable and its socket stay between the table and the column', () => {
  const cable = floorCable([[165, 240, -165]])
  cable.computeBoundingBox()
  assert.ok(Math.max(cable.boundingBox?.max.x ?? SPACE + 1, SOCKET.x + SOCKET.radius) <= SPACE, String(cable.boundingBox?.max.x))
})

void test('the cable has no sharp bend on the floor', () => {
  const points = ON_FLOOR.map((point) => new Vector3(...point))
  for (let index = 1; index < points.length - 1; index++) {
    const [from, middle, to] = [points[index - 1], points[index], points[index + 1]] as [Vector3, Vector3, Vector3]
    assert.ok(middle.clone().sub(from).angleTo(to.clone().sub(middle)) < 0.95, String(index))
  }
})

void test('the shadow joins the one of the table in one draw call', () => {
  assert.doesNotThrow(() => joinGeometries([new PlaneGeometry(430, 330), contactShade()]))
})

void test('the shadow on the floor looks up', () => {
  const shade = contactShade()
  const [position, index] = [shade.getAttribute('position'), shade.getIndex()]
  for (let first = 0; first < (index?.count ?? 0); first += 3) {
    const [a, b, c] = [0, 1, 2].map((each) => new Vector3().fromBufferAttribute(position, index?.getX(first + each) ?? 0)) as [Vector3, Vector3, Vector3]
    assert.ok(b.sub(a).cross(c.sub(a)).y > -1e-6, String(first))
  }
})
