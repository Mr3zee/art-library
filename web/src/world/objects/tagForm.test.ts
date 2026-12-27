import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferGeometry } from 'three'
import { BODY_MIDDLE, buildCard, buildSlits, buildStripRest, buildTornBody, STRIP_BOTTOM, STRIP_FRONT, TAG, tearAt } from './tagForm.ts'

/** The paper of a shelf label. */
const strip = { width: 93, height: 14.4 }
const WORDS = [0, 0, 0.5, 0.5] as const
const BLANK = [0.5, 0.5, 0.5, 0.5] as const

const pointsOf = (geometry: BufferGeometry) => {
  const place = geometry.getAttribute('position')
  return Array.from({ length: place.count }, (_, index) => new Vector3().fromBufferAttribute(place, index))
}

/** The sum of the areas of all triangles that look to the reader, as the reader sees them. */
function areaOf(geometry: BufferGeometry): number {
  const [points, index] = [pointsOf(geometry), geometry.getIndex()]
  let sum = 0
  for (let corner = 0; corner < (index?.count ?? 0); corner += 3) {
    const [a, b, c] = [0, 1, 2].map((each) => points[index?.getX(corner + each) ?? 0] ?? new Vector3()) as [Vector3, Vector3, Vector3]
    sum += Math.max(0, ((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2)
  }
  return sum
}

void test('the strip lies on its tag, and only the slits are in front of it', () => {
  const { width, height } = strip
  assert.ok(width / 2 < TAG.width / 2 && STRIP_BOTTOM > TAG.eye - TAG.height && STRIP_BOTTOM + height < -TAG.eyelet)
  const slits = pointsOf(buildSlits(strip, BLANK, 1))
  assert.ok(slits.every(({ x, y }) => Math.abs(x) <= TAG.width / 2 && y >= TAG.eye - TAG.height))
  assert.ok(Math.max(...slits.map(({ z }) => z)) > STRIP_FRONT)
})

void test('the card has a hole for its string', () => {
  assert.ok(pointsOf(buildCard(TAG, BLANK, 1)).every(({ x, y }) => Math.hypot(x, y) > TAG.hole - 0.01))
  const whole = TAG.width * TAG.height - TAG.cut ** 2
  assert.ok(Math.abs(areaOf(buildCard(TAG, BLANK, 1)) - whole + Math.PI * TAG.hole ** 2) < 1)
})

void test('the stub and the large part of a torn tag are together the whole tag with its strip', () => {
  for (let seed = 0; seed < 97; seed++) {
    // The eyelet stays in the stub, and the tear goes through the strip.
    assert.ok(tearAt(seed, 0.5) < -TAG.eyelet - 2, String(seed))
    assert.ok(tearAt(seed, 0.95) < STRIP_BOTTOM + strip.height && tearAt(seed, 0.95) > STRIP_BOTTOM - 2, String(seed))
    const body = buildTornBody(strip, WORDS, BLANK, seed)
    const stub = buildCard(TAG, BLANK, seed, 'stub')
    const rest = buildStripRest(strip, WORDS, BLANK, seed)
    const slits = areaOf(buildSlits(strip, BLANK, seed))
    const all = areaOf(body) + areaOf(stub) + areaOf(rest)
    const wanted = TAG.width * TAG.height - TAG.cut ** 2 - Math.PI * TAG.hole ** 2 + strip.width * strip.height + slits
    // The fibers reach over the line at both sides.
    assert.ok(all > wanted - 8 && all < wanted + 190, `${String(seed)}: ${String(all)} for ${String(wanted)}`)
    assert.ok(pointsOf(body).every(({ y }) => y + BODY_MIDDLE < -TAG.eyelet + 5), String(seed))
  }
})
