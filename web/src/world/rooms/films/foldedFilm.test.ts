import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { FILM_THICK, FilmPrint, foldedFilm, FRAME_MM, placeOnFilm, slotHeight, type FilmWay } from './foldedFilm.ts'

const WAY: FilmWay = { left: 5, width: 14, z: 7.65, turn: 150, bar: 2.8, side: 1, axis: { y: 14, radius: 7.25 }, end: -16 }
const pointAt = (way: FilmWay, x: number, y: number) => new Vector3(...placeOnFilm(way, x, y).slice(0, 3) as [number, number, number])

void test('the film keeps its length and its width on each part of its way', () => {
  for (const way of [WAY, { ...WAY, side: -1 as const, z: -7 }]) {
    for (let y = 6; y < 185; y += 0.5) {
      for (const x of [0, 5, 14]) {
        assert.ok(Math.abs(pointAt(way, x, y).distanceTo(pointAt(way, x, y + 0.05)) - 0.05) < 0.001, `along at ${String(y)}`)
      }
      // A cylinder bends the sheet and doesn't stretch it, so the edge is never farther than the width.
      assert.ok(pointAt(way, 0, y).distanceTo(pointAt(way, 14, y)) < 14.001, `across at ${String(y)}`)
    }
  }
})

void test('the film goes up, turns around the bar, and leaves to the left at the height of its slot', () => {
  const [one, two] = [pointAt(WAY, 7, 180), pointAt(WAY, 7, 185)]
  assert.ok(Math.abs(one.x - two.x - 5) < 0.001)
  assert.ok(Math.abs(two.y - slotHeight(WAY)) < 0.001)
  assert.ok(Math.abs(two.z - (WAY.z - 2 * WAY.bar)) < 0.001)
})

void test('the strip has a thickness, and it ends at its slot', () => {
  const position = foldedFilm(WAY).getAttribute('position')
  const xs = Array.from({ length: position.count }, (_, index) => position.getX(index))
  assert.ok(Math.abs(Math.min(...xs) - WAY.end) < 0.01, String(Math.min(...xs)))
  const flat = Array.from({ length: position.count }, (_, index) => index).filter((index) => position.getY(index) > 13.99 && position.getY(index) < 143.5).map((index) => position.getZ(index))
  assert.ok(Math.abs(Math.max(...flat) - Math.min(...flat) - FILM_THICK) < 0.001)
})

void test('a strip without a way around the sprocket goes down to its axis, on a lever of each length', () => {
  for (const turn of [90, 150, 400]) {
    const position = foldedFilm({ ...WAY, turn, side: -1, z: -7.5, axis: { y: 14, radius: 0 } }).getAttribute('position')
    const ys = Array.from({ length: position.count }, (_, index) => position.getY(index))
    assert.equal(Math.min(...ys), 14)
  }
})

void test('the frames follow the film, the holes keep their distance, and the print fills the strip up to the slot', () => {
  const print = new FilmPrint([WAY])
  const places = () => Array.from(print.geometry.getAttribute('position').array)
  // The film between two holes has the tone of the strip, and each picture has a darker one.
  const isBridge = Array.from(print.geometry.getAttribute('tint').array).map((tint) => tint === 1)
  assert.ok(isBridge.filter(Boolean).length > 100)
  const first = places()
  print.move([2])
  assert.ok(places().some((value, index) => Math.abs(value - (first[index] ?? 0)) > 1.9))
  const moved = places()
  print.move([2 + FRAME_MM * 3])
  places().forEach((value, index) => { if (isBridge[Math.floor(index / 3)]) assert.ok(Math.abs(value - (moved[index] ?? 0)) < 0.001) })
  const position = print.geometry.getAttribute('position')
  const xs = Array.from({ length: position.count }, (_, index) => position.getX(index))
  assert.ok(Math.min(...xs) < WAY.end + FRAME_MM, String(Math.min(...xs)))
  for (let index = 0; index < position.count; index++) assert.ok(position.getX(index) > WAY.end - 0.5, 'a frame stands out of the slot')
})

void test('the strip is in one piece with its print, and it stays still while the print moves', () => {
  const strip = foldedFilm(WAY)
  const { geometry, corners } = new FilmPrint([WAY], [strip])
  const [position, own] = [geometry.getAttribute('position'), strip.getAttribute('position')]
  assert.equal((geometry.index?.count ?? 0) - corners, strip.index?.count)
  const print = new FilmPrint([WAY], [strip])
  print.move([2])
  const moved = print.geometry.getAttribute('position')
  assert.deepEqual(Array.from(moved.array).slice(-own.array.length), Array.from(own.array))
  assert.notDeepEqual(Array.from(moved.array), Array.from(position.array))
})
