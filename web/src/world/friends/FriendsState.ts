import type { createFriendsViewModel, createInvitesViewModel, createSharingViewModel } from 'art-library-client'

type FriendsModel = ReturnType<typeof createFriendsViewModel>
type InvitesModel = ReturnType<typeof createInvitesViewModel>
type SharingModel = ReturnType<typeof createSharingViewModel>

/** The friends of the reader, and where the object for them is. All forms of the object have this same state. */
export interface FriendsState {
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
  /** The object tells that it is at its place again. */
  onHome: () => void
}
