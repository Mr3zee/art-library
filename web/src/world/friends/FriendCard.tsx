import type { AddressCardView, NewLockView } from 'art-library-client'
import { useEffect, useRef, type RefObject } from 'react'
import { t } from '../../texts/texts.ts'
import { useLatest } from '../../useLatest.ts'
import type { Engine } from '../Engine.ts'
import { restOfInk, rowsOfInk } from '../books/rubbing.ts'
import { RUBBER } from '../papers/rubberForm.ts'
import type { Rect } from '../papers/rect.ts'
import { useRubbing } from '../papers/useRubbing.ts'
import { CardInHand, type CardHandle } from './CardInHand.tsx'
import { placeCard } from './cardPlace.ts'
import { POCKET_CARD_Z } from '../depths.ts'
import { canVisit, inGroups, nameOnCard, writtenState } from './friendTexts.ts'

/** The first press shows what happens. `rub`: the reader takes a sent request back. */
export type Farewell = 'remove' | 'block' | 'rub'

interface FriendCardProps {
  engine: Engine | null
  card: AddressCardView
  /** The place of the card in its slits on the window. */
  slot: Rect
  /** CSS pixels for one millimeter of the book. */
  unit: number
  isOpen: boolean
  asks: Farewell | null
  isTorn: boolean
  /** The rubber goes over the whole text, or the card is blank already. */
  isRubbed: boolean
  onAsk: (farewell: Farewell | null) => void
  onVisit: () => void
  /** The second press. */
  onEnd: () => void
  onConfirmLock: () => void
  onPutBack: () => void
  /** The card is blank, and the rubber is away. */
  onBlank: () => void
  onGone: () => void
}

/** The space at the foot of a pencil card where the rubber waits, in CSS pixels. */
const WORDS_FOOT = 40

function sizeOf(slot: Rect, card: AddressCardView, unit: number) {
  const width = Math.max(300, slot.width)
  const lines = Math.ceil(card.address.length / (width / 9))
  const least = card.newLock ? 340 : card.condition === 'SENT' ? 196 + RUBBER.width * 0.6 * unit : card.condition === 'NOT_AVAILABLE' ? 268 : 218
  return { width: 300, height: least + 17 * Math.max(0, lines - 1) }
}

/**
 * The card of a friend out of its slits. Two pulls end a friendship: the first one says what happens, and the second one tears the card (P-109). A sent
 * request is in pencil, so the rubber takes it back, also with two presses.
 */
export function FriendCard({ engine, card, slot, unit, isOpen, asks, isTorn, isRubbed, onAsk, onVisit, onEnd, onConfirmLock, onPutBack, onBlank, onGone }: FriendCardProps) {
  const place = placeCard(slot, sizeOf(slot, card, unit))
  const hand = useRef<CardHandle>(null)
  const ink = useRef<HTMLDivElement>(null)
  const rubbing = useRubbing({
    engine,
    unit,
    z: POCKET_CARD_Z,
    rest: { x: place.left + place.width - (RUBBER.width / 2 + 2) * unit, y: place.top + place.height - WORDS_FOOT - RUBBER.width * 0.3 * unit },
    holdsPad: false,
    onPlace: (outline) => {
      hand.current?.cover(outline)
    },
    onRub: () => {
      const { current } = ink
      const rubbed = Number(current?.dataset['rubbed'] ?? 0)
      if (!current || !rubbed) return
      const { width, height } = current.getBoundingClientRect()
      const rest = restOfInk({ left: 0, top: 0, width, height }, rowsOfInk(current), rubbed)
      current.style.clipPath = rest.length === 0 ? 'inset(50%)' : `path('${rest.map(({ left, top, width, height }) => `M${left.toFixed(1)} ${top.toFixed(1)}h${width.toFixed(1)}v${height.toFixed(1)}h${(-width).toFixed(1)}z`).join('')}')`
    },
  })
  const latest = useLatest({ onBlank })
  const isGoing = useRef(false)
  const isArmed = asks === 'rub' && !isRubbed && isOpen
  useEffect(() => {
    const first = ink.current?.querySelector<HTMLElement>('[data-first]')
    if (!isArmed || !first) return
    rubbing.start(first)
    return () => {
      // The second press goes on with the faint ink.
      if (isGoing.current) return
      rubbing.leave()
      first.style.opacity = ''
    }
  }, [isArmed, rubbing])
  useEffect(() => {
    if (!isRubbed || !ink.current) return
    rubbing.finish([ink.current], () => {
      latest.onBlank()
    })
  }, [isRubbed, rubbing, latest])
  useEffect(() => () => {
    rubbing.leave()
  }, [rubbing])
  const end = () => {
    isGoing.current = true
    onEnd()
  }
  return (
    <CardInHand
      ref={hand}
      {...{ engine, place, slot, isOpen, isTorn, onGone }}
      label={t('friends.card.spoken', { name: nameOnCard(card) ?? card.address })}
      isLifted={asks !== null && asks !== 'rub'}
      seed={card.id.length + (card.address.codePointAt(0) ?? 0)}
      focusKey={asks ?? ''}
    >
      {card.condition === 'SENT' ? (
        <PencilWords {...{ card, isRubbed, onAsk, onConfirmLock, onPutBack }} isArmed={asks === 'rub'} inkRef={ink} onRubOut={end} />
      ) : (
        <CardWords {...{ card, asks, onAsk, onVisit, onEnd, onConfirmLock, onPutBack }} />
      )}
    </CardInHand>
  )
}

interface PencilWordsProps extends Pick<FriendCardProps, 'card' | 'isRubbed' | 'onAsk' | 'onConfirmLock' | 'onPutBack'> {
  isArmed: boolean
  inkRef: RefObject<HTMLDivElement | null>
  onRubOut: () => void
}

/** A sent request has the same words for each fate of it (P-046). */
function PencilWords({ card, isRubbed, isArmed, inkRef, onAsk, onConfirmLock, onRubOut, onPutBack }: PencilWordsProps) {
  const { address, newLock } = card
  const name = address.replace(/@.*$/s, '')
  return (
    <>
      <div ref={inkRef} className="friend-pencil">
        <p className="friend-address" data-pencil>
          <span data-first>{name}</span>{address.slice(name.length)}
        </p>
        <p>{writtenState(card)}</p>
      </div>
      {!isRubbed && (
        <>
          {isArmed ? <p className="friend-says" role="alert">{t('friends.card.rub.text')}</p> : newLock && <LockWords name={address} lock={newLock} />}
          <div className="friend-ways">
            {newLock && !isArmed && <button type="button" className="paper-word" onClick={onConfirmLock}>{t('friends.card.lock.confirm')}</button>}
            <button type="button" className="paper-word" onClick={({ detail }) => {
              if (!isArmed) onAsk('rub')
              // The second click of a double click isn't the second press.
              else if (detail <= 1) onRubOut()
            }}>
              {t(isArmed ? 'friends.card.rub-all' : 'friends.card.rub-out')}
            </button>
            <button type="button" className="paper-word" data-quiet onClick={onPutBack}>{t(isArmed ? 'friends.card.rub.leave' : 'friends.card.put-back')}</button>
          </div>
        </>
      )}
    </>
  )
}

export function LockWords({ name, lock }: { name: string; lock: NewLockView }) {
  return (
    <div className="friend-says">
      <p>{t('friends.card.lock.text', { name })}</p>
      <p className="friend-key"><small>{t('friends.card.lock.known')}</small>{inGroups(lock.knownKeyId)}</p>
      <p className="friend-key"><small>{t('friends.card.lock.offered')}</small>{inGroups(lock.offeredKeyId)}</p>
    </div>
  )
}

type WordsProps = Pick<FriendCardProps, 'card' | 'asks' | 'onAsk' | 'onVisit' | 'onEnd' | 'onConfirmLock' | 'onPutBack'>

function CardWords({ card, asks, onAsk, onVisit, onEnd, onConfirmLock, onPutBack }: WordsProps) {
  const { address, condition, newLock } = card
  const shown = nameOnCard(card) ?? address
  const state = writtenState(card)
  return (
    <>
      <p className="friend-name" dir="auto">{shown}</p>
      <p className="friend-address">{address}</p>
      {asks ? (
        <p className="friend-says" role="alert">{t(asks === 'block' ? 'friends.card.block.text' : 'friends.card.remove.text', { name: shown })}</p>
      ) : newLock ? (
        <LockWords name={shown} lock={newLock} />
      ) : (
        state !== null && <p className="friend-says">{condition === 'NOT_AVAILABLE' ? t('friends.state.not-available.text') : state}</p>
      )}
      <div className="friend-ways">
        {asks ? (
          <button type="button" className="paper-word" onClick={onEnd}>{t('friends.card.tear')}</button>
        ) : (
          <>
            {newLock && <button type="button" className="paper-word" onClick={onConfirmLock}>{t('friends.card.lock.confirm')}</button>}
            {canVisit(card) && <button type="button" className="paper-word" onClick={onVisit}>{t('friends.card.visit')}</button>}
            <button type="button" className="paper-word" onClick={() => { onAsk('remove') }}>{t('friends.card.remove')}</button>
            <button type="button" className="paper-word" onClick={() => { onAsk('block') }}>{t('friends.card.block')}</button>
          </>
        )}
        <button type="button" className="paper-word" data-quiet onClick={onPutBack}>{t('friends.card.put-back')}</button>
      </div>
    </>
  )
}
