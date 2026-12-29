import type { WaitSign } from '../visit/waitSign.ts'
import type { createFriendsViewModel, createInvitesViewModel, createSharingViewModel } from 'art-library-client'

/** A visit that begins at the object for friends. */
export interface FriendsVisit {
  /** What the object shows of the visit, until the passage comes. */
  readonly sign: WaitSign | null
  /** From the wish to go to a friend until the own room is free again. */
  readonly isActive: boolean
  /** The room of the friend is there. */
  readonly isInside: boolean
  start: (friendId: string) => void
  /** The object goes to its place, and then the passage comes. */
  goOn: () => void
  cancel: () => void
  tryAgain: () => void
}

type FriendsModel = ReturnType<typeof createFriendsViewModel>
type InvitesModel = ReturnType<typeof createInvitesViewModel>
type SharingModel = ReturnType<typeof createSharingViewModel>

/** The friends of the reader, and where the object for them is. All forms of the object have this same state. */
export interface FriendsState {
  /** Leads a keeper from the letter about the key to the key cabinet at the front desk. */
  readonly showCabinet?: () => void
  readonly friends: ReturnType<FriendsModel['getSnapshot']>
  readonly friendsModel: FriendsModel
  readonly invites: ReturnType<InvitesModel['getSnapshot']>
  readonly invitesModel: InvitesModel
  readonly sharing: ReturnType<SharingModel['getSnapshot']>
  readonly sharingModel: SharingModel
  readonly isOpen: boolean
  /** The object is in front of the room, or on its way there or back. */
  readonly isThere: boolean
  /** The friends didn't load. */
  readonly isClasped: boolean
  /** The slip with the reason. An object without its papers goes back to its place first. */
  readonly hasSlip: boolean
  /** The slip has this word too. */
  tryAgain: () => void
  open: () => void
  /** The object opens at the card "What friends see". */
  readonly isAtSharing: boolean
  openSharing: () => void
  /** The new friend whose card comes from a letter. Its place stays empty until then. */
  readonly arriving: string | null
  openForCard: (friendId: string) => void
  cardArrived: () => void
  close: () => void
  /** One motion after the other: the object goes to its place, and then the door of the friend comes. */
  closeAndVisit: (friendId: string) => void
  readonly visit: FriendsVisit
  /** The object tells that it is at its place again. */
  onHome: () => void
}
