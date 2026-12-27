import type { Page } from '@playwright/test'
import { hovered, inTurn, press, pressed } from '../drives.ts'
import type { Drive, WorldElement } from '../types.ts'

const DESK = { room: 'books', zone: 'Front desk', url: '/', items: [], papers: [], ground: 'air' } as const
const BOARD = ['extras.keeper.key.board'] as const
/** The desk, the card, and the key, for the motions that need them all. */
const ON_DESK = { parts: ['objects.desk', 'extras.keeper'], papers: ['.reader-card'] } as const

/** The account of the demo is an administrator. The room loads the objects of the keeper's side while it is at rest. */
const waitForKey: Drive = (page) => page.waitForFunction(() => window.room.engine.extras.has('keeper'))
const atDesk = inTurn(waitForKey, pressed('desk-call'))
const atKeeper = inTurn(atDesk, pressed('keeper-key'))
/** The demo has one account, and it is an administrator. The product tells the room in the same way that the role is gone. The lamp stays on. */
const loseRole: Drive = (page) => page.evaluate(() => {
  const keeper = window.room.engine.extras.get('keeper') as unknown as { onGone: () => void; update: (state: { isKeeper: boolean; isAtKeeper: boolean; tag: string }) => void }
  const update = keeper.update.bind(keeper)
  // The account of the demo keeps its role. So the page must not hear that the board is gone, or it makes a new one, and it must not give the role back.
  keeper.onGone = () => undefined
  keeper.update = () => { update({ isKeeper: false, isAtKeeper: false, tag: 'NOTHING' }) }
  keeper.update({ isKeeper: false, isAtKeeper: false, tag: 'NOTHING' })
})
/** `loseRole` keeps the hidden board as the guest of the desk. In the product it leaves then, and the weight draws the empty hook to its wheel. */
const letBoardLeave: Drive = (page) => page.evaluate(() => { window.room.engine.objects.desk.setGuest(null) })
/** The demo has no refused key and no wrong proxy, so the tag gets these words directly. The product prints them. */
const withTag = (tag: 'KEY_REFUSED' | 'PROXY_PROBLEM'): Drive => inTurn(atDesk, (page: Page) => page.evaluate((tag) => {
  ;(window.room.engine.extras.get('keeper') as unknown as { key: { tag: { setTag: (tag: string) => void } } }).key.tag.setTag(tag)
}, tag))

/** The keeper's side of the front desk. Only an administrator has it. */
export const KEEPER: readonly WorldElement[] = [
  {
    ...DESK, id: 'desk-key', name: 'Brass key on its hook and felt board', files: ['world/keeper/BrassKey.ts', 'world/keeper/KeyBoard.ts', 'world/keeper/keyForm.ts', 'world/keeper/boardForm.ts'], parts: ['objects.desk.furniture', ...BOARD], fit: BOARD, turn: [36, 22],
    context: 'The desk with the rail that the board runs on. Only an administrator has the board. The paper tag hangs beside the key and goes with it, and it is an element of its own.',
    states: [{ name: 'On the hook', go: atDesk }],
    motions: [
      { name: 'The key answers the pointer', how: 'Move the pointer to the key.', before: atDesk, play: hovered('keeper-key') },
      { name: 'Comes with the desk', how: 'Press the bell "Front desk".', before: waitForKey, play: (page) => press(page, 'desk-call'), ...ON_DESK, parts: [...ON_DESK.parts, 'objects.deskBell'] },
      { name: 'Goes out of the view', how: 'The account is no administrator any more.', before: atDesk, play: loseRole, ...ON_DESK },
    ],
  },
  {
    ...DESK, id: 'desk-rail', name: 'Rail of the desk with its cord, its pulley, and its catch', files: ['world/objects/RailRun.ts', 'world/objects/railForm.ts', 'world/objects/DeskWalk.ts'], parts: ['objects.desk.furniture', ...BOARD], turn: [30, 24],
    context: 'Each desk has the rail, the cord, and the catch. Only the desk of an administrator has the board that runs on the rail.',
    states: [
      { name: 'The catch holds the board beside the card', fit: ['objects.desk.rail.pieces.tooth', 'extras.keeper.key.board.group'], near: [0.12, 0.96], go: atDesk },
      { name: 'The cord goes over the wheel and down', fit: ['objects.desk.rail.pieces.wheel', 'extras.keeper.key.board.group'], near: [0.08, 0.93], go: atKeeper },
      { name: 'A desk without the board: the empty hook is at the wheel', fit: ['objects.desk.rail.pieces.wheel', 'objects.desk.rail.pieces.hook'], go: inTurn(atDesk, loseRole, letBoardLeave) },
    ],
    motions: [
      { name: 'The catch lets the board go', how: 'Press the brass key.', before: atDesk, play: (page) => press(page, 'keeper-key'), fit: ['extras.keeper.key.board.group'] },
      { name: 'The reader draws the board back into the catch', how: 'Press the brass key again.', before: atKeeper, play: (page) => press(page, 'keeper-key'), fit: ['extras.keeper.key.board.group'] },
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
    ...DESK, id: 'desk-keeper-side', name: "Keeper's side of the desk with the key board", files: ['world/keeper/KeeperSide.ts', 'world/keeper/keeperPlan.ts', 'world/objects/DeskWalk.ts'], parts: ['objects.desk.furniture', ...BOARD], turn: [26, 22], isWide: true,
    states: [{ name: 'In front of the reader', near: [0.826, 0.22], go: atKeeper }],
    motions: [
      { name: 'The walk along the desk', how: 'Press the brass key.', before: atDesk, play: (page) => press(page, 'keeper-key'), ...ON_DESK, atNight: true },
      { name: 'The walk back to the card', how: 'Press the brass key again.', before: atKeeper, play: (page) => press(page, 'keeper-key'), ...ON_DESK },
    ],
  },
]
