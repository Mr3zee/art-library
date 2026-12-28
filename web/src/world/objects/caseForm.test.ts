import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferGeometry } from 'three'
import { BODY_MIDDLE, buildCardShade, buildCase, buildCaseShade, buildCaseShadow, CASE, CASE_END, LABEL_Z, tearAt, WINDOW, type CaseFilling } from './caseForm.ts'

/** The paper of a shelf label. */
const strip = { width: 93, height: 14.4 }
const NAME = [0, 0, 0.5, 0.5] as const
const COLORS = { card: [0.6, 0.6, 0, 0], blank: [0.9, 0.9, 0, 0] } as const
const build = (seed: number, filling: CaseFilling) => buildCase(strip, COLORS, seed, filling)

const pointsOf = (geometry: BufferGeometry) => {
  const place = geometry.getAttribute('position')
  return Array.from({ length: place.count }, (_, index) => new Vector3().fromBufferAttribute(place, index))
}

/** All triangles as three points. */
function trianglesOf(geometry: BufferGeometry): [Vector3, Vector3, Vector3][] {
  const [points, index] = [pointsOf(geometry), geometry.getIndex()]
  return Array.from({ length: (index?.count ?? 0) / 3 }, (_, triangle) => [0, 1, 2].map((corner) => points[index?.getX(triangle * 3 + corner) ?? 0] ?? new Vector3()) as [Vector3, Vector3, Vector3])
}

const cross = (a: Vector3, b: Vector3, x: number, y: number) => (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y)

/** The depth of the first face that the reader meets at a place, or `null`. */
function depthAt(geometry: BufferGeometry, x: number, y: number): number | null {
  const depths = trianglesOf(geometry).flatMap(([a, b, c]) => {
    const [ab, bc, ca] = [cross(a, b, x, y), cross(b, c, x, y), cross(c, a, x, y)]
    const area = ab + bc + ca
    if (Math.abs(area) < 1e-9 || Math.min(ab / area, bc / area, ca / area) < 0) return []
    return [(bc * a.z + ca * b.z + ab * c.z) / area]
  })
  return depths.length > 0 ? Math.max(...depths) : null
}

void test('the reader sees the label in the window, the card around it, and the wall through the hole', () => {
  const geometry = build(1, { label: NAME, hasCard: true })
  for (const along of [-40, -10.3, 0.2, 21.7, 43]) assert.ok(Math.abs((depthAt(geometry, 1.3, WINDOW.y + along) ?? 0) - LABEL_Z) < 0.01, String(along))
  assert.ok(Math.abs(depthAt(geometry, WINDOW.width / 2 + 1.4, WINDOW.y + 3.1) ?? -9) < 0.05)
  assert.equal(depthAt(geometry, 0.1, 0.2), null)
  assert.equal(depthAt(geometry, CASE.width / 2 - 0.5, CASE.eye - 0.5), null)
  // Without a label, the back layer is in the window.
  assert.ok((depthAt(build(1, { label: null, hasCard: true }), 1.3, WINDOW.y) ?? 0) < -CASE.layer - CASE.gap + 0.01)
})

void test('the triangles of a case look to the same side as their normals', () => {
  for (const part of ['whole', 'stub', 'body'] as const) {
    const geometry = build(3, { label: NAME, hasCard: part !== 'stub', part })
    const [normal, index] = [geometry.getAttribute('normal'), geometry.getIndex()]
    trianglesOf(geometry).forEach(([a, b, c], triangle) => {
      const face = b.clone().sub(a).cross(c.clone().sub(a))
      const own = new Vector3().fromBufferAttribute(normal, index?.getX(triangle * 3) ?? 0)
      assert.ok(face.dot(own) > -1e-4, `${part} ${String(triangle)}: ${a.toArray().join()} ${b.toArray().join()} ${c.toArray().join()}`)
    })
  }
})

void test('the stub and the part that falls are together the whole case with its label', () => {
  const whole = build(1, { label: NAME, hasCard: true })
  for (let seed = 1; seed < 30; seed++) {
    const [stub, body] = (['stub', 'body'] as const).map((part) => build(seed, { label: NAME, hasCard: true, part })) as [BufferGeometry, BufferGeometry]
    for (const x of [-11.9, -7.7, -3.1, 0.4, 5.2, 9.3]) {
      const tear = tearAt(seed, x)
      // The hole stays in the stub.
      assert.ok(tear < -CASE.hole - 4 && tear > CASE_END / 2, String(seed))
      for (const y of [-2.9, -5.1, -60.3, -101]) {
        const part = y > tear ? stub : body
        const [wanted, is] = [depthAt(whole, x, y), depthAt(part, x, y)]
        assert.ok(wanted !== null && is !== null && Math.abs(wanted - is) < 0.31, `${String(seed)}: ${String(x)}, ${String(y)}: ${String(is)} for ${String(wanted)}`)
        assert.equal(depthAt(part === stub ? body : stub, x, y), null)
      }
    }
    assert.ok(BODY_MIDDLE < tearAt(seed, 0))
  }
})

void test('a case has few triangles, because ten of them hang in the room', () => {
  const count = trianglesOf(build(1, { label: NAME, hasCard: true })).length
  assert.ok(count < 900, String(count))
})

void test('the shadow of a torn case ends at the tear', () => {
  for (const seed of [1, 2, 3]) {
    const lowest = (geometry: BufferGeometry) => {
      const places = geometry.getAttribute('position')
      return Math.min(...Array.from({ length: places.count }, (_, index) => places.getY(index)))
    }
    assert.ok(Math.abs(lowest(buildCaseShadow(seed, 'whole')) - CASE_END) < 0.01)
    const edge = Array.from({ length: 201 }, (_, step) => tearAt(seed, (step / 200 - 0.5) * CASE.width))
    assert.ok(lowest(buildCaseShadow(seed, 'stub')) >= Math.min(...edge) - 0.5)
  }
})

void test('the soft shadow of a case and of its card is equally wide at all edges and around the corners', () => {
  for (const geometry of [buildCaseShade(), buildCardShade()]) {
    const [points, uv] = [pointsOf(geometry), geometry.getAttribute('uv')]
    const [inner, outer] = [points.filter((_, at) => uv.getY(at) > 0), points.filter((_, at) => uv.getY(at) === 0)]
    const ways = outer.map((point) => Math.min(...inner.map((other) => other.distanceTo(point))))
    assert.ok(Math.max(...ways) - Math.min(...ways) < 1e-4, `${Math.min(...ways).toFixed(2)} to ${Math.max(...ways).toFixed(2)} mm`)
    // All triangles look to the reader.
    for (const [a, b, c] of trianglesOf(geometry)) assert.ok(b.clone().sub(a).cross(c.clone().sub(a)).z > 0)
  }
})
