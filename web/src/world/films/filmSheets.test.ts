import assert from 'node:assert/strict'
import { test } from 'node:test'
import { platePose } from '../books/plateShape.ts'
import { CARD, planCan } from './canPlan.ts'
import { FILM_FOOT, filmNote, LABEL_PLACE } from './filmSheets.ts'

const { sheet: label } = LABEL_PLACE

void test('the label is in the upper right corner of the card, about a quarter as wide, and far from the folded note and the ink pad', () => {
  assert.ok(Math.abs(label.width / CARD.width - 0.24) < 0.005)
  const right = CARD.width - label.left - label.width
  assert.ok(right > 1 && right < 4 && label.top > 1 && label.top < 4)
  const { folded } = filmNote(planCan(1150, 650))
  assert.ok(label.top + label.height < Math.min(folded.top, FILM_FOOT.top))
})

void test('the label turns above its card, and no part of it goes into the card', () => {
  for (let value = 0; value <= 1; value += 0.01) {
    const { angle, lift } = platePose(value, label.width)
    assert.ok(lift - (label.width / 2) * Math.sin(angle) >= 0, String(value))
  }
})
