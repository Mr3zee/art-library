import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AT_HOME, cardArrived, close, closeFor, comeHome, open, settle, type Flow, type FlowFacts } from './flow.ts'

const FACTS: FlowFacts = { isAway: false, isItemOut: false, isRead: true, isScriptLost: false }
const opened = (at?: Parameters<typeof open>[1]): Flow => settle(open(AT_HOME, at), FACTS)

void test('the object waits for the friends before it opens', () => {
  const waiting = settle(open(AT_HOME), { ...FACTS, isRead: false })
  assert.equal(waiting.phase, 'none')
  assert.equal(settle(waiting, FACTS).phase, 'open')
})

void test('the object doesn\'t come over an open item, also when the reader wanted it before the item', () => {
  const waiting = settle(open(AT_HOME, { arriving: 'ada' }), { ...FACTS, isRead: false })
  const covered = settle(waiting, { ...FACTS, isItemOut: true })
  assert.deepEqual(covered, AT_HOME)
  assert.equal(settle(covered, FACTS).phase, 'none')
})

void test('an open object stays open while the friends load again', () => {
  assert.equal(settle(opened(), { ...FACTS, isRead: false }).phase, 'open')
})

void test('a closed object is on its way until it is at home', () => {
  const leaving = settle(close(opened()), FACTS)
  assert.equal(leaving.phase, 'leaving')
  assert.deepEqual(comeHome(leaving, false), { flow: AT_HOME, visit: null })
})

void test('the reader takes the object again while it is on its way back', () => {
  assert.equal(settle(open(settle(close(opened()), FACTS)), FACTS).phase, 'open')
})

void test('the door of a friend comes after the object is at home, one time', () => {
  const leaving = settle(closeFor(opened(), 'ada'), FACTS)
  assert.equal(leaving.phase, 'leaving')
  const home = comeHome(leaving, false)
  assert.equal(home.visit, 'ada')
  assert.equal(comeHome(home.flow, false).visit, null)
})

void test('no door comes after the session ended', () => {
  assert.equal(comeHome(settle(closeFor(opened(), 'ada'), FACTS), true).visit, null)
})

void test('a reader who takes the object again doesn\'t go to the friend', () => {
  const again = settle(open(settle(closeFor(opened(), 'ada'), FACTS)), FACTS)
  assert.equal(comeHome(settle(close(again), FACTS), false).visit, null)
})

void test('the object goes back when its papers don\'t load, and it stays wanted for the slip', () => {
  const lost = settle(opened(), { ...FACTS, isScriptLost: true })
  assert.deepEqual([lost.phase, lost.isWanted], ['leaving', true])
  assert.equal(settle(comeHome(lost, false).flow, { ...FACTS, isScriptLost: true }).phase, 'none')
  assert.equal(settle(comeHome(lost, false).flow, FACTS).phase, 'open')
})

void test('the end of the session closes the object and forgets the card on its way', () => {
  const away = settle(opened({ arriving: 'ada' }), { ...FACTS, isAway: true })
  assert.deepEqual([away.phase, away.isWanted, away.arriving], ['leaving', false, null])
})

void test('the object opens at the card "What friends see", or for the card of a new friend', () => {
  assert.equal(opened({ isAtSharing: true }).isAtSharing, true)
  const forCard = opened({ arriving: 'ada' })
  assert.deepEqual([forCard.isAtSharing, forCard.arriving], [false, 'ada'])
  assert.equal(cardArrived(forCard).arriving, null)
  assert.equal(open(opened({ isAtSharing: true })).isAtSharing, false)
})

void test('the card of a new friend stays on its way when the reader closes the object and takes it again', () => {
  const again = settle(open(settle(close(opened({ arriving: 'ada' })), FACTS)), FACTS)
  assert.equal(again.arriving, 'ada')
})

void test('nothing to do gives the same flow, so React doesn\'t render again', () => {
  const now = opened()
  assert.equal(settle(now, FACTS), now)
  assert.equal(settle(AT_HOME, { ...FACTS, isAway: true }), AT_HOME)
})
