import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CARTRIDGE, LANE_Z, placeX } from './friendsSetPlan.ts'
import { FriendsRow, nextLeaver, planArrival, planChange, planRoom, poseOf, type RowPart } from './rowChange.ts'
import { planLetterWay } from './slotWay.ts'
import { RowLoop } from './rowLoop.ts'
import type { CartridgeLook } from './rowLooks.ts'

const look = (id: string): CartridgeLook => ({ id, name: id, case: 'teal', isPencil: false, isGray: false })
const looks = (ids: string) => Array.from(ids).map(look)

/** No cartridge goes through another one. One that is carried is in front of the row, so its way there counts only up to its own depth. */
function expectApart(before: string, after: string, changed: string, isGone = false, isLetter = false) {
  const moves = planChange(Array.from(before), Array.from(after), changed, isGone, isLetter)
  const end = Math.max(0, ...[...moves.values()].map((move) => move.end))
  const still = Array.from(after).filter((id) => before.includes(id) && !moves.has(id)).map((id) => ({ id, x: placeX(after.indexOf(id) + 1), z: LANE_Z.open }))
  for (let seconds = 0; seconds <= end; seconds += 0.005) {
    const all = [...still, ...[...moves].map(([id, move]) => {
      const { x, z, carried, letter } = poseOf(move, seconds)
      if (letter) {
        const way = planLetterWay(letter.place)
        return { id, ...way.at(letter.share * way.length) }
      }
      return { id, x, z: z + (carried ?? 0) * 260 }
    })]
    for (const [at, one] of all.entries()) for (const other of all.slice(at + 1)) {
      const apart = Math.abs(one.x - other.x) >= CARTRIDGE.width - 0.01 || Math.abs(one.z - other.z) >= CARTRIDGE.depth - 0.01
      assert.ok(apart, `${one.id} is in ${other.id} after ${seconds.toFixed(3)} s`)
    }
  }
}

void test('a friend comes into a row with free places', () => { expectApart('abde', 'abcde', 'c') })
void test('a friend comes into a full row, and the last one goes back into the closed half', () => { expectApart('abdefghi', 'abcdefgh', 'c') })
void test('a friend goes, and the row closes the gap', () => { expectApart('abcde', 'abde', 'c') })
void test('a friend goes from a full row, and the next one comes out', () => { expectApart('abcdefgh', 'abdefghi', 'c') })
void test('at the right end of the row, the next one comes out at the left', () => { expectApart('bcdefghi', 'abdefghi', 'c') })
void test('the hand let a cartridge fall, so only the gap closes', () => { expectApart('abcdefgh', 'abdefghi', 'c', true) })

void test('a letter comes out of the slot into a row with free places', () => { expectApart('abc', 'labc', 'l', false, true) })
void test('a letter comes out of the slot into a full row', () => { expectApart('abcdefgh', 'labcdefg', 'l', false, true) })
void test('a letter behind the unopened ones comes out of the slot', () => { expectApart('kabcdefg', 'klabcdef', 'l', false, true) })
void test('a letter goes back into the slot, and the next friend comes out', () => { expectApart('labcdefg', 'abcdefgh', 'l', false, true) })

void test('a new name takes only its own cartridge out of the row', () => {
  assert.equal(nextLeaver(Array.from('abcd'), Array.from('bcda')), 'a')
  assert.equal(nextLeaver(Array.from('abcd'), Array.from('dabc')), 'd')
  assert.equal(nextLeaver(Array.from('abcd'), Array.from('abxcd')), null)
  assert.equal(nextLeaver(Array.from('abcd'), Array.from('acd')), 'b')
})

const finish = (row: FriendsRow, part: RowPart = 'friends') => {
  const seen: string[] = []
  for (let round = 0; row.isWaitingFor(part) && round < 100; round++) {
    row.begin(part)
    while (row.move(0.05));
    seen.push(row.looks.map(({ id }) => id).join(''))
  }
  return seen
}

void test('a list with several changes makes them one after the other', () => {
  const row = new FriendsRow(new RowLoop())
  row.set(looks('acd'), false)
  assert.equal(row.isWaitingFor('friends'), false, 'The first list is there at once.')
  row.set(looks('abde'), false)
  assert.deepEqual([...new Set(finish(row))], ['ad', 'abd', 'abde'])
})

void test('a cartridge that fell out of the hand leaves only its gap', () => {
  const row = new FriendsRow(new RowLoop())
  row.set(looks('abc'), false)
  row.drop('b')
  assert.ok(row.isGone('b'), 'Its place is empty before the next change starts.')
  row.begin()
  assert.equal(row.poseOf('c')?.x, placeX(3))
  assert.equal(row.leaver, null, 'It fell already.')
})

for (const [name, all, rest] of [['a full row', 'abcdefghij', 'abdefghij'], ['a row with free places', 'abcd', 'abd']] as const) {
  void test(`a blank goes through the first opening of ${name}, and nothing jumps`, () => {
    const row = new FriendsRow(new RowLoop())
    row.set(looks(all), false)
    row.makeRoom('c')
    while (row.move(0.01));
    assert.deepEqual(['a', 'b'].map((id) => row.poseOf(id)?.x), [placeX(2), placeX(3)], 'The first place is free, and the others wait.')
    row.set(looks(rest), false)
    row.drop('c')
    const placeOf = (id: string) => row.poseOf(id)?.x ?? placeX(row.open.findIndex((look) => look.id === id) + 1)
    const before = Array.from('abdefgh').filter((id) => all.includes(id)).map(placeOf)
    row.begin()
    assert.deepEqual(Array.from('abdefgh').filter((id) => all.includes(id)).map(placeOf), before)
    assert.deepEqual({ id: row.leaver?.id, name: row.leaver?.name, z: row.poseOf('c')?.z }, { id: 'c', name: '', z: LANE_Z.closed })
    while (row.move(0.01));
    assert.equal(row.ids.join(''), rest)
    assert.equal(row.poseOf('a'), null)
  })
}

void test('a cartridge that fell comes back when the server keeps its friend', () => {
  const row = new FriendsRow(new RowLoop())
  row.set(looks('abcd'), false)
  row.drop('b')
  row.set(looks('abcd'), false)
  assert.deepEqual(row.ids, ['a', 'c', 'd'], 'It is out of the row first.')
  row.begin()
  while (row.move(0.01));
  assert.equal(row.ids.join(''), 'acd')
  row.begin()
  assert.ok((row.poseOf('b')?.carried ?? 0) > 0.9, 'It comes from below, and it is not simply there.')
  while (row.move(0.01));
  assert.equal(row.ids.join(''), 'abcd')
})

void test('the blank makes room without a touch', () => {
  const moves = planRoom(Array.from('abcdefgh'), 'c')
  assert.deepEqual([...moves.keys()], ['a', 'b'])
  for (let seconds = 0; seconds <= 0.36; seconds += 0.01) {
    const [a, b2] = ['a', 'b'].map((id) => { const move = moves.get(id); return move ? poseOf(move, seconds).x : 0 }) as [number, number]
    assert.ok(b2 - a >= CARTRIDGE.width && placeX(4) - b2 >= CARTRIDGE.width)
  }
})

void test('a new state of a friend shows at once', () => {
  const row = new FriendsRow(new RowLoop())
  row.set(looks('abc'), false)
  row.set([look('a'), { ...look('b'), isGray: true }], false)
  assert.equal(row.looks[1]?.isGray, true)
  assert.equal(row.looks.length, 3)
})

void test('a late first list comes out of the closed half, one after the other', () => {
  const row = new FriendsRow(new RowLoop())
  row.arrive(looks('abcdefghij'))
  assert.deepEqual(row.ids, [], 'Nothing is there at once.')
  const seen = finish(row)
  assert.deepEqual(seen.slice(0, 3), ['h', 'gh', 'fgh'])
  assert.deepEqual(row.ids, Array.from('abcdefghij'))
  assert.equal(row.isArriving, false)
})

void test('a change during the arrival comes after it', () => {
  const row = new FriendsRow(new RowLoop())
  row.arrive(looks('abc'))
  row.begin()
  row.set(looks('acd'), false)
  while (row.move(0.05));
  assert.ok(finish(row).includes('abc'))
  assert.deepEqual(row.ids, Array.from('acd'))
})

void test('a cartridge comes through the first opening only when the one before left it', () => {
  const moves = planArrival(['b', 'c'], 'a')
  for (let seconds = 0; seconds <= 0.4; seconds += 0.005) {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => { const move = moves.get(id); return move ? poseOf(move, seconds) : { x: NaN, z: NaN } }) as [{ x: number; z: number }, { x: number; z: number }, { x: number; z: number }]
    assert.equal(a.x, placeX(1))
    assert.ok(b.x - a.x >= CARTRIDGE.width - 0.01 || b.z - a.z >= CARTRIDGE.depth - 0.01, String(seconds))
    assert.ok(c.x - b.x >= CARTRIDGE.width)
  }
})

const letter = (id: string): CartridgeLook => ({ ...look(id), case: 'letter', letter: { isRequest: true, isNew: true } })

void test('a letter stays in sight in front of a full row, also when it is in the first list after the friends', () => {
  const letter = (id: string): CartridgeLook => ({ ...look(id), letter: { isRequest: true, isNew: true } })
  const row = new FriendsRow(new RowLoop())
  row.set(looks('abcdefghij'), true)
  row.set([letter('1'), ...looks('abcdefghij')], true)
  assert.equal(row.open.map(({ id }) => id).join(''), '1abcdefg')
  row.set([letter('2'), letter('1'), ...looks('abcdefghij')], false)
  finish(row, 'letters')
  assert.equal(row.open.map(({ id }) => id).join(''), '21abcdef')
})

void test('each cartridge keeps its body when another one comes or goes', () => {
  const loop = new RowLoop()
  const row = new FriendsRow(loop)
  const bodyOf = () => new Map(loop.bodies().flatMap(({ friend, isAway }, body) => (isAway || friend === null ? [] : [[row.looks[friend]?.id, body] as const])))
  row.set(looks('abcdefghij'), true)
  for (const list of ['abcdeghij', 'abxcdeghij', 'bxcdeghij']) {
    const before = bodyOf()
    row.set(looks(list), false)
    finish(row)
    const after = bodyOf()
    assert.equal(new Set(after.values()).size, after.size)
    for (const [id, body] of after) if (before.has(id)) assert.equal(body, before.get(id), `${id} in ${list}`)
  }
})

void test('friends that come late go behind the letters', () => {
  const letter = (id: string): CartridgeLook => ({ ...look(id), letter: { isRequest: true, isNew: true } })
  const row = new FriendsRow(new RowLoop())
  row.set([letter('1'), letter('2')], true)
  row.arrive([letter('1'), letter('2'), ...looks('abcdefghij')])
  const seen = finish(row)
  assert.deepEqual(seen.slice(0, 2), ['12f', '12ef'])
  assert.equal(seen.at(-1), '12abcdefghij')
  assert.equal(row.open.map(({ id }) => id).join(''), '12abcdef')
})

void test('letters change only while nobody is near, and friends only in the near view', () => {
  const row = new FriendsRow(new RowLoop())
  row.set(looks('ab'), false)
  row.set([letter('1'), letter('2'), ...looks('abc')], false)
  assert.deepEqual(finish(row, 'friends').at(-1), 'abc')
  assert.ok(row.isWaitingFor('letters') && !row.isWaitingFor('friends'))
  assert.deepEqual([...new Set(finish(row, 'letters'))], ['1abc', '12abc'])
  assert.ok(!row.isWaitingFor('letters'))
  row.set([letter('2'), ...looks('abc')], false)
  row.begin('letters')
  assert.equal(row.leaver?.id, '1', 'It goes back into the slot.')
  assert.equal(row.poseOf('1')?.letter?.share, 1)
})

for (const [name, before, after, id] of [['behind the other letters', '12abc', '21abc', '1'], ['into a full row', '1abcdefghij', 'a1bcdefghij', '1'], ['into the closed half', '1abcdefghij', 'abcdefghi1j', '1']] as const) {
  void test(`the cartridge of the hand goes ${name}, and the row makes its place`, () => {
    const row = new FriendsRow(new RowLoop())
    row.set(looks(before), false)
    row.set(looks(after), false)
    assert.equal(row.isAtPlace(id), false)
    row.closePlace(id)
    while (row.move(0.01));
    assert.equal(row.ids.join(''), before.replace(id, ''))
    row.openPlace(look(id))
    assert.equal(row.poseOf(id), null, 'The hand brings it, and the row doesn\'t move it.')
    while (row.move(0.01));
    assert.equal(row.ids.join(''), after)
    assert.ok(row.isAtPlace(id))
  })
}
