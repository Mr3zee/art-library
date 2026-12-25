import assert from 'node:assert/strict'
import { test } from 'node:test'
import { framePath, platePlace, platePose } from './plateShape.ts'

void test('the plate is between the title and the format, and a long title sends it to the head of the page', () => {
  const pages = { width: 125, height: 198 }
  const { shape, sheet: between } = platePlace(pages, 70, 143)
  assert.equal(shape, 'tall')
  assert.ok(between.top > 72 && between.top + between.height < 143 - 14)
  assert.equal(between.left * 2 + between.width, pages.width)
  assert.equal(platePlace(pages, 100, 143).shape, 'flat')
  const { shape: small, sheet: above } = platePlace({ width: 112, height: 174 }, 99, 119)
  assert.equal(small, 'flat')
  assert.ok(above.top >= 1 && above.top + above.height < 24)
})

void test('no part of the turning plate goes into the page', () => {
  const { width } = platePlace({ width: 125, height: 200 }, 70, 143).sheet
  for (let value = 0; value <= 1; value += 0.01) {
    const { angle, lift } = platePose(value, width)
    assert.ok(lift - (width / 2) * Math.sin(angle) >= 0, String(value))
  }
  assert.ok(platePose(1, width).lift < 1e-9)
})

void test('the frame is inside of the plate', () => {
  const numbers = framePath({ width: 40, height: 30 }, 1.5, 2).match(/[\d.]+/g)?.map(Number) ?? []
  assert.ok(numbers.length > 20 && numbers.every((value) => value <= 38.5))
})
