import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3 } from 'three'
import { DESK } from '../deskPlan.ts'
import { buildStand, STAND } from './ledgerForm.ts'
import { LEDGER } from './ledgerPlan.ts'
import { poseOnStand } from './ledgerWay.ts'

void test('the stand of the ledger stands on the desk top and not in it', () => {
  const stand = buildStand()
  stand.computeBoundingBox()
  const { min, max } = stand.boundingBox ?? new Box3()
  assert.ok(Math.abs(min.y) < 0.01, `The lowest point is at ${String(min.y)}.`)
  assert.ok(STAND.front + max.z < DESK.front && STAND.front + min.z > DESK.back, 'The stand goes over an edge of the desk.')
})

void test('the closed ledger is not higher than the other things that stand on the desk', () => {
  const { y } = poseOnStand({ x: 0, y: 0, z: 0 })
  const top = y + (LEDGER.height + LEDGER.over) * Math.sin(STAND.slope) + LEDGER.thickness * Math.cos(STAND.slope)
  assert.ok(top <= DESK.standing.height, `Its upper edge is at ${String(top)}.`)
})
