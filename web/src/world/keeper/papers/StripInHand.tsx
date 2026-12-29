import type { PasswordLinkView, PasswordLinkViewModel, ReadersView, ReadersViewModel, ReaderStripView } from 'art-library-client'
import { useState, type Ref } from 'react'
import { PenStrokes } from '../../papers/PenStrokes.tsx'
import { InkBox } from '../../friends/InkBox.tsx'
import { LEDGER, PAGE } from '../ledgerPlan.ts'
import { cancelLinkConfirm, cancelLinkText, cancelLinkWord, cardSpoken, contactsText, contactsWord, dayOf, deleteConfirm, deleteText, deleteWord, envelopeWord, oldLinkText, openLinkText, putBackWord, speakAction, speakChange, stateWord, stepProblem, turnOffConfirm, turnOffText, turnOffWord, turnOnText, turnOnWord } from '../words.ts'
import { STRIP_TINT } from './ledgerFaces.ts'
import { READER_SHEET } from './stripForm.ts'
import { EnvelopeInHand, type EnvelopeHandle, type LinkAction } from './EnvelopeInHand.tsx'
import { placeInHand } from './stripPlace.ts'
import { StripSheet, type InHandProps } from './StripSheet.tsx'
import { useStripStage } from './useStripStage.ts'

const SIDES = { white: STRIP_TINT.WHITE, gray: STRIP_TINT.GRAY }

interface StripInHandProps extends InHandProps {
  model: ReadersViewModel
  step: ReadersView['step']
  /** The reader when the strip came out of its slits. */
  reader: ReaderStripView
  /** What the server says now, or `null` when the account is gone. */
  now: ReaderStripView | null
  link: PasswordLinkView
  linkModel: PasswordLinkViewModel
  /** The end of a link that ended while the ledger was open. */
  oldLink: number | null
  /** The envelope, while it is in the hand. */
  envelopeRef: Ref<EnvelopeHandle>
}

/**
 * The strip of a reader out of its slits. It lies on the opposite page, unfolds, and shows what the administrator can do. The strip follows the server: it
 * turns over after the account has another state, and it tears after the account is gone, also when another tab did that.
 */
export function StripInHand({ model, step, reader, now, link, linkModel, oldLink, envelopeRef, isListThere, isWanted, announce, onPutBack, onGone, ...place }: StripInHandProps) {
  const [shown, setShown] = useState(reader)
  /** What the envelope in the hand is for. */
  const [envelope, setEnvelope] = useState<LinkAction | null>(null)
  const [isAsking, setIsAsking] = useState(false)
  const isTurned = now !== null && now.state !== shown.state
  // The other facts can change without a motion of the paper.
  const strip = now && !isTurned ? now : shown
  const stages = useStripStage(place.engine, { isGone: now === null && isListThere, isTurned, isWanted: isWanted && isListThere, isBusy: step.running != null || envelope !== null })
  const { stage } = stages
  const asks = step.offered ?? step.running
  const [wasAsked, setWasAsked] = useState<string | null>(null)
  if (asks && asks.action !== wasAsked) setWasAsked(asks.action)
  // After the answer, the strip keeps its words until it is folded.
  const isTurningOff = isTurned && now.state === 'OFF' && wasAsked === 'TURN_OFF'
  const armed = stage === 'tearing' ? 'DELETE' : isTurningOff ? 'TURN_OFF' : asks?.action === 'TURN_OFF' || asks?.action === 'DELETE' ? asks.action : null

  const { userName, actions, hasOtherLibraries } = strip
  const isOld = oldLink !== null && strip.linkExpiresAtMillis == null && strip.state === 'ACTIVE'
  const state = stateWord(strip, isOld ? oldLink : undefined)
  const act = (action: string) => () => {
    linkModel.goBack()
    model.act(strip.id, action)
  }
  const takeEnvelope = (action: LinkAction) => () => {
    model.goBack()
    if (action === 'WRITE') linkModel.offerLink(strip.id)
    else linkModel.offerCancel(strip.id)
    setEnvelope(action)
  }
  const isFree = armed === null && envelope !== 'CANCEL'
  const isCanceling = envelope === 'CANCEL'
  const says = armed === 'TURN_OFF' ? turnOffText(userName) : armed === 'DELETE' ? deleteText(userName) : isCanceling ? cancelLinkText() : null
  const problem = step.problem ?? (envelope === null ? link.step.problem : null)
  const { plan, page, slot, screen, engine, side, overlap } = place
  const isLeftHand = plan.hasTwoPages && page % 2 === 0
  const first = placeInHand(plan, READER_SHEET, slot, isLeftHand, screen)
  const onWindow = { ...first, height: first.height * READER_SHEET.panels }
  // The strip lies on the page beside its slits, and the envelope goes past the edge at the fold.
  const wide = LEDGER.width * plan.unit
  const opposite = plan.hasTwoPages ? { left: isLeftHand ? plan.fold - wide : plan.fold, top: plan.top, width: wide, height: LEDGER.height * plan.unit } : null
  const toward = plan.hasTwoPages ? (isLeftHand ? 'left' : 'right') : onWindow.top > screen.height - onWindow.top - onWindow.height ? 'up' : 'down'
  return (
    <>
    <StripSheet
      {...place}
      {...{ stages }}
      id={reader.id}
      size={READER_SHEET}
      sides={SIDES}
      isGray={shown.state === 'OFF'}
      mark={{ isLifted: armed === 'TURN_OFF', isNotched: armed === 'DELETE' }}
      isUsable={stage === 'open' && step.running == null && link.step.running == null && (envelope === null || isAsking)}
      ways={envelope ?? armed}
      label={cardSpoken(userName)}
      onTurned={() => {
        if (now) {
          setShown(now)
          announce(speakChange(now.userName, now.state))
        }
        return (now ?? shown).state === 'OFF'
      }}
      onGone={(isTorn) => {
        if (isTorn) announce(speakChange(shown.userName, null))
        onGone(isTorn)
      }}
    >
      <div className="ledger-card-head">
        <span className="ledger-user">{userName}</span>
        <span className="ledger-since">{dayOf(strip.createdAtMillis)}</span>
        <span className="ledger-name" dir="auto">{strip.displayName}</span>
        {state !== null && <span className="ledger-state" data-struck={isOld ? 'dry' : undefined}>{state}{isOld && <PenStrokes />}</span>}
      </div>
      {says !== null ? <p role="alert">{says}</p> : (
        <>
          {problem && <p role="alert">{stepProblem(problem, userName)}</p>}
          {strip.linkExpiresAtMillis != null && <p>{openLinkText(strip.linkExpiresAtMillis)}</p>}
          {isOld && <p>{oldLinkText(userName)}</p>}
          {!problem && actions.includes('TURN_ON') && <p>{turnOnText(userName)}</p>}
          {hasOtherLibraries != null && (
            <>
              <InkBox box={{ name: 'contacts', label: contactsWord(), isOn: hasOtherLibraries, set: (isOn) => { model.act(strip.id, isOn ? 'ALLOW_OTHER_LIBRARIES' : 'PAUSE_OTHER_LIBRARIES') } }} />
              <p className="ledger-card-small">{contactsText(userName, hasOtherLibraries)}</p>
            </>
          )}
        </>
      )}
      <div className="ledger-card-ways" data-corner>
        {armed === 'TURN_OFF' && <button type="button" className="paper-word" data-second onClick={() => { model.confirm() }}>{turnOffConfirm(userName)}</button>}
        {armed === 'DELETE' && <button type="button" className="paper-word" data-second onClick={() => { model.confirm() }}>{deleteConfirm(userName)}</button>}
        {isCanceling && <button type="button" className="paper-word" data-second onClick={() => { linkModel.confirm() }}>{cancelLinkConfirm()}</button>}
        {isFree && strip.canGetLink && <button type="button" className="paper-word" onClick={takeEnvelope('WRITE')}>{envelopeWord()}</button>}
        {isFree && strip.linkExpiresAtMillis != null && <button type="button" className="paper-word" onClick={takeEnvelope('CANCEL')}>{cancelLinkWord()}</button>}
        {isFree && actions.includes('TURN_OFF') && <button type="button" className="paper-word" aria-label={speakAction(turnOffWord(), turnOffText(userName))} onClick={act('TURN_OFF')}>{turnOffWord()}</button>}
        {isFree && actions.includes('TURN_ON') && <button type="button" className="paper-word" aria-label={speakAction(turnOnWord(), turnOnText(userName))} onClick={act('TURN_ON')}>{turnOnWord()}</button>}
        {isFree && actions.includes('DELETE') && <button type="button" className="paper-word" aria-label={speakAction(deleteWord(), deleteText(userName))} onClick={act('DELETE')}>{deleteWord()}</button>}
        <button type="button" className="paper-word" data-quiet onClick={onPutBack}>{putBackWord()}</button>
      </div>
    </StripSheet>
    {envelope !== null && (
      <EnvelopeInHand
        ref={envelopeRef}
        {...{ engine, side, plan, screen, toward, link, overlap, announce, userName }}
        strip={onWindow}
        page={opposite}
        foot={plan.top + (LEDGER.height - PAGE.foot) * plan.unit}
        action={envelope}
        reader={now}
        model={linkModel}
        isWanted={isWanted && isListThere}
        onAsking={setIsAsking}
        onGone={() => {
          setEnvelope(null)
          setIsAsking(false)
        }}
      />
    )}
    </>
  )
}
