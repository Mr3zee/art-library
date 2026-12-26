import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { FACES, RatingStamp, StepCounter } from './RatingStamp.ts'

const WAIT = 400

function open(rating: number | null = null, isStill = false) {
  mock.timers.reset()
  mock.timers.enable({ apis: ['setTimeout'] })
  const log: string[] = []
  let written = rating
  const stamp = new RatingStamp({
    write: (value) => { written = value },
    press: (whole) => {
      log.push(`press ${String(whole)}`)
      return !isStill
    },
    turn: (face, steps) => { if (steps !== 0) log.push(`turn ${String(steps)} to ${FACES[face]}`) },
    refuse: () => log.push('refuse'),
    erase: () => log.push('erase'),
    isStill: () => isStill,
  })
  stamp.waitFor(WAIT)
  stamp.start('line', rating)
  log.length = 0
  return { stamp, log, rating: () => written, face: () => FACES[stamp.state.face], print: () => stamp.state.print }
}

void test('a whole rating is one press', () => {
  for (let whole = 1; whole <= 10; whole++) {
    const { stamp, log, rating } = open()
    stamp.press(whole)
    assert.equal(rating(), whole * 4)
    assert.deepEqual(log, [`press ${String(whole)}`])
  }
})

void test('the wheel before the press gives each of the 37 ratings', () => {
  const seen = new Set<number | null>()
  for (let whole = 1; whole <= 10; whole++) {
    for (let face = 0; face < 4; face++) {
      const { stamp, log, rating } = open()
      stamp.turn(face)
      assert.equal(rating(), null)
      assert.ok(!log.some((each) => each.startsWith('press')))
      stamp.press(whole)
      seen.add(rating())
    }
  }
  assert.deepEqual([...seen], Array.from({ length: 37 }, (_, index) => index + 4))
})

void test('a turn after the press changes the rating at once, and the stamp falls one time after the last turn', () => {
  const { stamp, log, rating, print } = open(32)
  stamp.turn(1)
  assert.equal(rating(), 33)
  mock.timers.tick(WAIT - 1)
  stamp.turn(1)
  stamp.turn(1)
  assert.equal(rating(), 35)
  mock.timers.tick(WAIT - 1)
  assert.equal(print().shown, 32)
  assert.ok(!log.includes('press 8'))
  mock.timers.tick(1)
  assert.deepEqual(log.filter((each) => each.startsWith('press')), ['press 8'])
  assert.deepEqual(print(), { shown: 35, old: 32, change: 'falls' })
  stamp.landed()
  assert.deepEqual(print(), { shown: 35, old: 32, change: 'lands' })
})

void test('a stamp in the air has printed nothing', () => {
  const { stamp, print } = open(32)
  stamp.press(9)
  // The next press comes before the stamp is on the paper, so the paper still has the first print.
  stamp.press(7)
  assert.deepEqual(print(), { shown: 28, old: 32, change: 'falls' })
  stamp.landed()
  stamp.press(6)
  assert.deepEqual(print(), { shown: 24, old: 28, change: 'falls' })
  stamp.landed()
  stamp.press(6)
  // The stamp for the format can come after it.
  stamp.landed()
  assert.deepEqual(print(), { shown: null, old: 24, change: 'fades' })
})

void test('the wheel goes round in both directions and never changes the number', () => {
  const { stamp, rating, face, log } = open(35)
  stamp.turn(1)
  assert.deepEqual([rating(), face()], [32, '.00'])
  stamp.turn(-1)
  assert.deepEqual([rating(), face()], [35, '.75'])
  // The print is right already.
  mock.timers.tick(WAIT)
  assert.ok(!log.some((each) => each.startsWith('press')))
})

void test('no rating is above 10', () => {
  const { stamp, rating, face, log } = open()
  stamp.turn(3)
  stamp.press(10)
  assert.deepEqual([rating(), face()], [40, '.00'])
  log.length = 0
  stamp.turn(1)
  stamp.turn(-1)
  assert.deepEqual([rating(), face(), log.join()], [40, '.00', 'refuse,refuse'])
})

void test('a second press removes the rating, and the next whole rating is one press again', () => {
  const { stamp, rating, face, print } = open(35)
  stamp.press(8)
  assert.deepEqual([rating(), face()], [null, '.00'])
  assert.deepEqual(print(), { shown: null, old: 35, change: 'fades' })
  stamp.press(9)
  assert.equal(rating(), 36)
  stamp.stampNumber(9)
  assert.equal(rating(), 36)
})

void test('another line has its own face, and a closed line gets no print', () => {
  const { stamp, face, log } = open(35)
  stamp.start('line', 32)
  assert.equal(face(), '.75')
  stamp.start('other', 33)
  assert.equal(face(), '.25')
  stamp.turn(1)
  stamp.close()
  mock.timers.tick(WAIT)
  assert.ok(!log.some((each) => each.startsWith('press')))
})

void test('without motion, the print changes at once', () => {
  const { stamp, print } = open(32, true)
  stamp.turn(1)
  assert.deepEqual(print(), { shown: 33, old: 32, change: 'lands' })
})

void test('a screen reader hears the complete rating', () => {
  const { stamp } = open()
  const heard = [() => { stamp.turn(1) }, () => { stamp.press(8) }, () => { stamp.turn(1) }, () => { stamp.turn(1) }, () => { stamp.press(8) }].map((act) => {
    act()
    return stamp.state.message
  })
  assert.deepEqual(heard, ['The wheel is on .25.', '8.25 of 10', '8.5 of 10', '8.75 of 10', 'No rating'])
})

void test('a long way of the mouse wheel is some steps, and a pause starts again', () => {
  const steps = new StepCounter(50)
  assert.deepEqual([steps.add(30, 0), steps.add(30, 10), steps.add(-20, 20), steps.add(-40, 30), steps.add(120, 40)], [0, 1, 0, -1, 2])
  assert.equal(steps.add(45, 50) + steps.add(45, 1000), 1)
})
