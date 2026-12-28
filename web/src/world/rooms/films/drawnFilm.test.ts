import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { ACROSS, FILM_LENGTH, planFilm } from './drawnFilm.ts'

/** So many pieces that the tight bend has no visible corner. */
const COUNT = 800
const film = (length: number, space: number) => {
  const points = Array.from({ length: COUNT + 1 }, () => new Vector3())
  planFilm(length, space, points)
  return points
}

for (const [name, space] of [['beside the cartridge', 60], ['in a narrow window', 2]] as const) {
  void test(`the film doesn't stretch ${name}`, () => {
    const points = film(FILM_LENGTH, space)
    for (const [index, point] of points.slice(1).entries()) {
      const before = points[index] ?? point
      const step = point.clone().sub(before)
      assert.ok(Math.abs(step.length() - FILM_LENGTH / COUNT) < 0.001, 'Each piece keeps its length.')
      assert.ok(Math.abs(step.dot(ACROSS)) < 1e-6, 'It bends only around its lines across.')
    }
  })
}

void test('in a narrow window, the film goes beside the words and turns below them', () => {
  const points = film(FILM_LENGTH, 2)
  assert.ok(Math.min(...points.map(({ x }) => x)) > -14)
  for (const { x, y } of points) assert.ok(x <= 0 || y < -48, 'The part over the cartridge is below its words.')
})

void test('the first pull shows the same way as the second one', () => {
  const [short, long] = [film(FILM_LENGTH / 4, 60), film(FILM_LENGTH, 60)]
  assert.ok((short.at(-1) ?? new Vector3()).distanceTo(long[COUNT / 4] ?? new Vector3()) < 0.3)
})
