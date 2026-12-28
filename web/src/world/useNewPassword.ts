import { createNewPasswordViewModel, type NewPasswordView, type NewPasswordViewModel } from 'art-library-client'
import { useState } from 'react'
import { gateway } from '../gateway.ts'
import { forgetPasswordLink, hasPasswordLink, readPasswordLink } from '../passwordLink.ts'
import { useViewModel } from '../useViewModel.ts'

/** The card "New password", which a link from the administrator brings to the desk. */
export interface NewPasswordState {
  /** The card is at the desk, also on its way out. */
  isHere: boolean
  /** The card doesn't come up any more. The card of the reader waits until it is away. */
  isLeaving: boolean
  /** The link set the password, and the reader doesn't sign in with it yet. */
  isSet: boolean
  view: NewPasswordView
  model: NewPasswordViewModel
  /** Puts the card away. The link in the message of the administrator still works when nobody used it. */
  leave: () => void
  /** The card is in the desk. */
  onGone: () => void
}

const create = () => createNewPasswordViewModel(gateway, readPasswordLink())

export function useNewPassword(): NewPasswordState {
  const [view, model] = useViewModel(create)
  const [isHere, setIsHere] = useState(hasPasswordLink)
  const [isPutAway, setIsPutAway] = useState(false)
  const isDone = view.step === 'DONE'
  return {
    isHere,
    isLeaving: isPutAway || isDone,
    isSet: isDone,
    view,
    model,
    leave: () => {
      // The answer of the server comes first.
      if (view.step !== 'SENDING') setIsPutAway(true)
    },
    onGone: () => {
      forgetPasswordLink()
      setIsHere(false)
    },
  }
}
