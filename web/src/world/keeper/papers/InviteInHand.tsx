import type { InviteSlipView, OpenInvitesView, OpenInvitesViewModel } from 'art-library-client'
import { inviteCardSpoken, inviteConfirm, inviteGone, inviteMaker, inviteText, inviteUntil, inviteWord, putBackWord, stepProblem } from '../words.ts'
import { STRIP_TINT } from './ledgerFaces.ts'
import { INVITE_SHEET } from './stripForm.ts'
import { StripSheet, type InHandProps } from './StripSheet.tsx'
import { useStripStage } from './useStripStage.ts'

const SIDES = { white: STRIP_TINT.SLIP, gray: STRIP_TINT.SLIP }

interface InviteInHandProps extends InHandProps {
  model: OpenInvitesViewModel
  step: OpenInvitesView['step']
  slip: InviteSlipView
  /** The server still has the invite. */
  isThere: boolean
}

/**
 * The slip of an open invite out of its slits (P-249). The pull is the first motion: the slip has a first tear and says what comes next. The second motion
 * tears it. It also tears when somebody used the invite, because the server doesn't have it any more.
 */
export function InviteInHand({ model, step, slip, isThere, isListThere, isWanted, announce, onPutBack, onGone, ...place }: InviteInHandProps) {
  const isBusy = step.running != null
  const stages = useStripStage(place.engine, { isGone: !isThere && isListThere, isWanted: isWanted && isListThere, isBusy })
  const maker = inviteMaker(slip)
  const isOffered = step.offered != null || isBusy || stages.stage === 'tearing'
  return (
    <StripSheet
      {...place}
      {...{ stages }}
      id={slip.id}
      size={INVITE_SHEET}
      sides={SIDES}
      isGray={false}
      mark={{ isLifted: false, isNotched: isOffered }}
      isUsable={stages.stage === 'open' && !isBusy}
      ways={isOffered ? 'CANCEL' : null}
      label={inviteCardSpoken()}
      onGone={(isTorn) => {
        if (isTorn) announce(inviteGone())
        onGone(isTorn)
      }}
    >
      <div className="ledger-card-head">
        <span className="ledger-user">{inviteWord()}</span>
        <span className="ledger-since">{inviteUntil(slip)}</span>
        {maker !== null && <span className="ledger-name">{maker}</span>}
      </div>
      {step.problem ? <p role="alert">{stepProblem(step.problem)}</p> : <p>{inviteText()}</p>}
      <div className="ledger-card-ways">
        {isOffered && <button type="button" className="paper-word" data-second onClick={() => { model.confirm() }}>{inviteConfirm()}</button>}
        <button type="button" className="paper-word" data-quiet onClick={onPutBack}>{putBackWord()}</button>
      </div>
    </StripSheet>
  )
}
