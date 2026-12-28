import type { ComponentType, Ref } from 'react'
import type { Engine } from '../Engine.ts'
import type { LateScript } from '../lateScript.ts'
import type { FriendsForm } from '../objects/FriendsForm.ts'
import type { FriendsBodies, ObjectsOf } from '../objects/roles.ts'
import type { Rect } from '../papers/rect.ts'
import type { FriendsState } from './FriendsState.ts'
import type { LettersState } from './useLetters.ts'

export interface FriendsHandle {
  /** Puts the thing back that is in the hand. @returns `false` when the hand is empty */
  dismiss: () => boolean
  /** @returns `true` when the key did something */
  press: (key: string) => boolean
}

export interface FriendsPapersProps {
  ref: Ref<FriendsHandle>
  /** `null` in a browser without WebGL. */
  engine: Engine | null
  book: FriendsState
  /** A form that has the letters among its friends shows them. The rack has its own papers for them. */
  letters: LettersState
  /** The name of the reader, for the line of the signature. */
  signature: string
  screen: { width: number; height: number }
  announce: (text: string) => void
  /** The place on the window for the card of `book.arriving`, when it is free. */
  onSlot?: (slot: Rect) => void
}

/** How a room shows the friends of the reader. The logic behind it is the same in all rooms, see `useFriends.ts`. */
export interface FriendsDescription {
  /** They come after the other things of the room in the order of the Tab key, and before the ways to the other rooms. */
  readonly objects: ObjectsOf<FriendsBodies>
  readonly formOf: (bodies: FriendsBodies) => FriendsForm
  /** What is in front of the reader while the object is open. It is there on the way back too. */
  readonly Papers: ComponentType<FriendsPapersProps>
  /** The script of the papers. The object doesn't open without it. */
  readonly papers: LateScript<unknown>
}
