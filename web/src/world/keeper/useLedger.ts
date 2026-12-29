import { createOpenInvitesViewModel, createPasswordLinkViewModel, createReadersViewModel, type OpenInvitesView, type OpenInvitesViewModel, type PasswordLinkView, type PasswordLinkViewModel, type ReadersView, type ReadersViewModel } from 'art-library-client'
import { useEffect, useRef, useState } from 'react'
import { gateway } from '../../gateway.ts'
import { useLatest } from '../../useLatest.ts'
import { useViewModel } from '../../useViewModel.ts'

const createReaders = () => createReadersViewModel(gateway)
const createInvites = () => createOpenInvitesViewModel(gateway)
const createLink = () => createPasswordLinkViewModel(gateway)

export interface LedgerState {
  readers: ReadersView
  model: ReadersViewModel
  invites: OpenInvitesView
  invitesModel: OpenInvitesViewModel
  /** The envelope with a new password link. The link is a secret: only `EnvelopeWords.tsx` shows it. */
  link: PasswordLinkView
  linkModel: PasswordLinkViewModel
  /** The ledger is in the hand, or on its way there. */
  isOpen: boolean
  /** The ledger isn't on its stand. */
  isThere: boolean
  /** The slip with the reason. The ledger stays on its stand. */
  hasSlip: boolean
  open: () => void
  /** @returns `false` when the ledger is closed already */
  close: () => boolean
  onHome: () => void
}

/**
 * Where the ledger is. It asks the server only when an administrator opens it at the keeper's side.
 *
 * @param isAtKeeper without it, an open ledger goes back to its stand
 * @param canOpen the script with the pages is there
 */
export function useLedger({ isAtKeeper, canOpen, hasScene, giveBack }: { isAtKeeper: boolean; canOpen: boolean; hasScene: boolean; giveBack: (item: string) => void }): LedgerState {
  const [readers, model] = useViewModel(createReaders)
  const [invites, invitesModel] = useViewModel(createInvites)
  const [link, linkModel] = useViewModel(createLink)
  const [isWanted, setIsWanted] = useState(false)
  const [phase, setPhase] = useState<'none' | 'open' | 'leaving'>('none')
  if (isWanted && !isAtKeeper) setIsWanted(false)
  // The first load can still be on its way. The ledger comes when its strips and slips are there. It also comes without the slips when they don't load.
  const hasInvites = invites.slips != null || (invites.problem != null && !invites.isLoading)
  if (isWanted && isAtKeeper && canOpen && hasInvites && readers.strips.length > 0 && phase !== 'open') setPhase('open')
  // Without the 3D scene, the ledger has no way back.
  if (!isWanted && phase === 'open') setPhase(hasScene ? 'leaving' : 'none')
  const latest = useLatest({ giveBack })
  const isHome = phase === 'none'
  /** The ledger was open, and the server doesn't know yet that this look is over. */
  const isLooking = useRef(false)
  useEffect(() => {
    if (!isHome) isLooking.current = true
    if (isWanted || !isHome) return
    // The marks of the new readers stay until the ledger is shut and nobody sees its pages.
    if (isLooking.current) model.markSeen()
    isLooking.current = false
    model.goBack()
    invitesModel.goBack()
    linkModel.goBack()
  }, [isWanted, isHome, model, invitesModel, linkModel])
  return {
    readers,
    model,
    invites,
    invitesModel,
    link,
    linkModel,
    isOpen: phase === 'open',
    isThere: phase !== 'none',
    hasSlip: isWanted && phase === 'none' && readers.strips.length === 0 && readers.problem != null,
    open: () => {
      setIsWanted(true)
      model.refresh()
      invitesModel.refresh()
    },
    close: () => {
      if (!isWanted) return false
      setIsWanted(false)
      latest.giveBack('keeper-ledger')
      return true
    },
    onHome: () => {
      setPhase('none')
    },
  }
}
