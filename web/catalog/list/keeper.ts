import type { Page } from '@playwright/test'
import { hovered, inTurn, press, pressed } from '../drives.ts'
import type { Drive, WorldElement } from '../types.ts'

const DESK = { room: 'books', zone: 'Front desk', url: '/', items: [], papers: [], ground: 'air' } as const
const BOARD = ['extras.keeper.key.atCard', 'extras.keeper.key.metal', 'extras.keeper.key.tag.group'] as const
const KEY = ['extras.keeper.key.metal', 'extras.keeper.key.tag.group'] as const
/** The desk, the card, and the key, for the motions that need them all. */
const ON_DESK = { parts: ['objects.desk', 'extras.keeper'], papers: ['.reader-card'] } as const

/** The account of the demo is an administrator. The room loads the objects of the keeper's side while it is at rest. */
const waitForKey: Drive = (page) => page.waitForFunction(() => window.room.engine.extras.has('keeper'))
const atDesk = inTurn(waitForKey, pressed('desk-call'))
const atKeeper = inTurn(atDesk, pressed('keeper-key'))
const endSession: Drive = (page) => page.evaluate(() => {
  window.desk.endSession()
  document.dispatchEvent(new Event('visibilitychange'))
})
/** The demo has no refused key and no wrong proxy, so the tag gets these words directly. The product prints them. */
const withTag = (tag: 'KEY_REFUSED' | 'PROXY_PROBLEM'): Drive => inTurn(atDesk, (page: Page) => page.evaluate((tag) => {
  ;(window.room.engine.extras.get('keeper') as unknown as { key: { tag: { setTag: (tag: string) => void } } }).key.tag.setTag(tag)
}, tag))

/** The keeper's side of the front desk. Only an administrator has it. */
export const KEEPER: readonly WorldElement[] = [
  {
    ...DESK, id: 'desk-key', name: 'Brass key on its hook and felt board', files: ['world/keeper/BrassKey.ts', 'world/keeper/KeyBoard.ts', 'world/keeper/keyForm.ts', 'world/keeper/boardForm.ts', 'world/keeper/holdKey.ts'], parts: BOARD, turn: [36, 22],
    context: 'Only an administrator has it. The paper tag hangs beside it and goes with it, and it is an element of its own.',
    states: [{ name: 'On the hook', go: atDesk }, { name: 'Under the pointer', go: atDesk, pointer: hovered('keeper-key') }],
    motions: [
      { name: 'The key answers the pointer', how: 'Move the pointer to the key.', before: atDesk, play: hovered('keeper-key'), parts: BOARD },
      { name: 'The hand takes the key from the hook and hangs it on the other one', how: 'Press the brass key.', before: atDesk, play: (page) => press(page, 'keeper-key'), parts: ['objects.desk.furniture', 'extras.keeper.key.atCard', 'extras.keeper.key.atKeeper', ...KEY], fit: KEY },
      { name: 'Comes with the desk', how: 'Press the bell "Front desk".', before: waitForKey, play: (page) => press(page, 'desk-call'), ...ON_DESK, parts: [...ON_DESK.parts, 'objects.deskBell'] },
      { name: 'Goes into the card slot', how: 'The session ends.', before: atDesk, play: endSession, ...ON_DESK },
    ],
  },
  {
    ...DESK, id: 'desk-key-tag', name: 'Paper tag of the brass key', files: ['world/keeper/KeyTagPaper.ts', 'world/keeper/refusedStamp.ts', 'world/keeper/words.ts', 'world/keeper/boardForm.ts'], parts: ['extras.keeper.key.tag'], turn: [36, 22],
    states: [
      { name: "The way to the keeper's side", go: atDesk }, { name: 'No copy of the key', url: '/?domain=1', go: atDesk },
      { name: 'The key is refused', go: withTag('KEY_REFUSED') }, { name: 'A problem with the proxy', go: withTag('PROXY_PROBLEM') },
    ],
    motions: [],
  },
  {
    ...DESK, id: 'desk-keeper-side', name: "Keeper's side of the desk with the second key board", files: ['world/keeper/KeeperSide.ts', 'world/keeper/keeperPlan.ts', 'world/objects/DeskWalk.ts'], parts: ['objects.desk.furniture', 'extras.keeper.key.atKeeper', ...KEY], turn: [26, 22], isWide: true,
    states: [{ name: 'In front of the reader', near: [0.826, 0.22], go: atKeeper }],
    motions: [
      { name: 'The walk along the desk', how: 'Press the brass key.', before: atDesk, play: (page) => press(page, 'keeper-key'), ...ON_DESK, atNight: true },
      { name: 'The walk back to the card', how: 'Press the brass key again.', before: atKeeper, play: (page) => press(page, 'keeper-key'), ...ON_DESK },
    ],
  },
]
