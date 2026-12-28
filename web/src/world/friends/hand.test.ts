import type { AddressCardView, InviteLinkView } from 'art-library-client'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { askFriend, askInvite, end, isAnswered, layDown, putBack, takeEmpty, takeFriend, takeInvite, type Hand } from './hand.ts'

const ada = { id: 'ada', address: 'ada@b.example' } as unknown as AddressCardView
const link = { id: 'link-1' } as unknown as InviteLinkView

/** The two view models only write down what they were told. */
function models() {
  const calls: string[] = []
  const note = (name: string) => (value: string) => { calls.push(`${name} ${value}`) }
  return {
    calls,
    friendsModel: { cancelRequest: note('cancel'), blockAddress: note('block'), removeFriend: note('remove') },
    invitesModel: { revoke: note('revoke') },
  } as unknown as Parameters<typeof end>[1] & { calls: string[] }
}

void test('one press ends nothing', () => {
  const told = models()
  for (const hand of [takeFriend(ada), takeEmpty(), takeInvite(link), takeInvite(null)]) assert.equal(end(hand, told), hand)
  assert.deepEqual(told.calls, [])
})

void test('the second press tells the server what the first one asked', () => {
  const told = models()
  const ended = [
    end(askFriend(takeFriend(ada), 'remove'), told),
    end(askFriend(takeFriend(ada), 'block'), told),
    end(askFriend(takeFriend(ada), 'rub'), told),
    end(askInvite(takeInvite(link)), told),
  ]
  assert.deepEqual(told.calls, ['remove ada', 'block ada@b.example', 'cancel ada', 'revoke link-1'])
  assert.ok(ended.every(isAnswered))
})

void test('a third press tells nothing', () => {
  const told = models()
  const ended = end(askFriend(takeFriend(ada), 'remove'), told)
  assert.equal(end(ended, told), ended)
  assert.equal(told.calls.length, 1)
})

void test('the reader steps back from a question', () => {
  const told = models()
  end(askFriend(askFriend(takeFriend(ada), 'block'), null), told)
  end(putBack(askFriend(takeFriend(ada), 'block')), told)
  end(putBack(askInvite(takeInvite(link))), told)
  assert.deepEqual(told.calls, [])
})

void test('a blank invite has nothing to end', () => {
  const blank = takeInvite(null)
  assert.equal(askInvite(blank), blank)
})

void test('a thing goes to its place, but not after the second press', () => {
  for (const hand of [takeFriend(ada), takeEmpty(), takeInvite(link)] satisfies Hand[]) assert.equal(putBack(hand).isOpen, false)
  const torn = end(askFriend(takeFriend(ada), 'remove'), models())
  assert.equal(putBack(torn), torn)
  assert.equal(askFriend(torn, 'block'), torn)
  const tornInvite = end(askInvite(takeInvite(link)), models())
  assert.equal(askInvite(tornInvite), tornInvite)
})

void test('a blank card goes to its place after the rubber', () => {
  const rubbed = end(askFriend(takeFriend(ada), 'rub'), models())
  assert.equal(putBack(rubbed), rubbed)
  assert.equal(layDown(rubbed).isOpen, false)
})

void test('the words of a removed friend stay in the hand', () => {
  const torn = end(askFriend(takeFriend(ada), 'remove'), models())
  assert.equal(torn.kind === 'friend' && torn.card, ada)
})
