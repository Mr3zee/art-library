import { useEffect, useRef } from 'react'
import { say, t } from '../../texts/texts.ts'
import { alwaysSeen, datesOf, progressOf, roomWord } from './roomWords.ts'
import { useInk } from './inkRubber.ts'
import { tickOf } from './tick.ts'
import type { AddressBookState } from './useAddressBook.ts'

type SharingProps = { sharing: AddressBookState['sharing']; model: AddressBookState['sharingModel'] }

interface Box {
  /** The same for each paper with this box. */
  name: string
  label: string
  isOn: boolean
  set: (isOn: boolean) => void
}

/** The boxes for the facts. All papers get them from here, so they say the same. */
function boxesOf({ sharing, model }: SharingProps): Box[] {
  const { wings, showRatings, showDates, showReviews, showWishlist, showProgress } = sharing
  const progress = progressOf(wings)
  return [
    { name: 'ratings', label: t('friends.sharing.ratings'), isOn: showRatings, set: (isOn) => { model.showRatings(isOn) } },
    { name: 'dates', label: t('friends.sharing.dates', { rooms: datesOf(wings) }), isOn: showDates, set: (isOn) => { model.showDates(isOn) } },
    { name: 'reviews', label: t('friends.sharing.reviews'), isOn: showReviews, set: (isOn) => { model.showReviews(isOn) } },
    { name: 'wishlist', label: t('friends.sharing.wishlist'), isOn: showWishlist, set: (isOn) => { model.showWishlist(isOn) } },
    ...(progress === null ? [] : [{ name: 'progress', label: t('friends.sharing.progress', { facts: progress }), isOn: showProgress, set: (isOn: boolean) => { model.showProgress(isOn) } }]),
  ]
}

/** The pen writes a tick, and the rubber takes it away, also when the server refuses a change. */
function InkBox({ box: { name, label, isOn, set } }: { box: Box }) {
  const tick = useRef<SVGSVGElement>(null)
  const isWritten = useInk(isOn, tick)
  const { line, width } = tickOf(name)
  return (
    <button type="button" role="switch" aria-checked={isOn} className="ink-box" data-box={name} onClick={() => { set(!isOn) }}>
      <span className="ink-square" aria-hidden>
        <svg viewBox="0 0 20 20"><rect x="2.5" y="3.5" width="14" height="14" /></svg>
        <svg ref={tick} viewBox="0 0 20 20" data-written={isWritten}><path pathLength={1} d={line} strokeWidth={width} /></svg>
      </span>
      {label}
    </button>
  )
}

/** A tick counts at once and for all friends. The empty card, the calling card, and a friend request have these boxes too. */
export function SharingBoxes({ sharing, model }: SharingProps) {
  return (
    <>
      {boxesOf({ sharing, model }).map((box) => <InkBox key={box.name} box={box} />)}
    </>
  )
}

/** On a small page, the rooms and the small print have a page of their own. */
export type SharingPart = 'all' | 'facts' | 'rooms'

interface SharingCardProps extends SharingProps {
  part: SharingPart
  /** Somebody is a friend already, and not only asked. */
  hasFriends: boolean
  announce: (text: string) => void
}

/** The printed form: the boxes for the facts, and one box for each room. It is the same for all friends. */
export function SharingCard({ sharing, model, part, hasFriends, announce }: SharingCardProps) {
  const { isLoaded, failure, isSaving, wings } = sharing
  const boxes = useRef<HTMLDivElement>(null)
  const count = wings.length
  const [hasFacts, hasRooms] = [part !== 'rooms', part !== 'facts']
  return (
    <section className="sharing" data-part={part} aria-busy={isSaving}>
      {hasFacts && <h2>{t('friends.sharing.title')}</h2>}
      {isLoaded && (
        <>
          {hasFacts && <div ref={boxes}><SharingBoxes sharing={sharing} model={model} /></div>}
          {hasRooms && <p className="sharing-facts">{t('friends.sharing.facts', { rooms: alwaysSeen(wings) })}</p>}
          {hasRooms && count > 0 && (
            <>
              <h2 className="sharing-rooms">{t('friends.sharing.rooms', { count })}</h2>
              {wings.map(({ wing, isShared }) => (
                <InkBox key={wing} box={{ name: wing, label: t('friends.sharing.room', { room: roomWord(wing) }), isOn: isShared, set: (isOn) => { model.shareWing(wing, isOn) } }} />
              ))}
              <p className="sharing-facts">{t('friends.sharing.rooms.text', { count })}</p>
            </>
          )}
          {hasFacts && (
            <Question
              sharing={sharing}
              model={model}
              hasFriends={hasFriends}
              onEnd={(hadFocus) => {
                announce(t('friends.sharing.confirmed.spoken'))
                if (hadFocus) boxes.current?.querySelector('button')?.focus({ preventScroll: true })
              }}
            />
          )}
        </>
      )}
      {!isLoaded && hasFacts && (
        <p className="book-pencil">
          {say(failure) ?? t('friends.sharing.loading')}{' '}
          {failure && <button type="button" className="paper-word" onClick={() => { model.refresh() }}>{t('friends.sharing.again')}</button>}
        </p>
      )}
    </section>
  )
}

/** Before the reader confirms the card one time, the server shows nothing to any friend (P-170). It is the last thing on the card, so its end moves no other word. */
function Question({ sharing, model, hasFriends, onEnd }: SharingProps & { hasFriends: boolean; onEnd: (hadFocus: boolean) => void }) {
  const { mustReview, reviewCount, wings } = sharing
  const root = useRef<HTMLDivElement>(null)
  const isThere = useInk(mustReview, root)
  const isAnswered = !mustReview
  /** The question was on the card, so its answer is news. */
  const isAsked = useRef(false)
  const latestEnd = useRef(onEnd)
  useEffect(() => {
    latestEnd.current = onEnd
  })
  useEffect(() => {
    if (!isAsked.current || !isAnswered) {
      isAsked.current = !isAnswered
      return
    }
    isAsked.current = false
    // The words can't have the focus any more, and some engines take it away before this moment.
    const { activeElement } = document
    latestEnd.current(activeElement === null || activeElement === document.body || root.current?.contains(activeElement) === true)
  }, [isAnswered])
  if (!isThere) return null
  return (
    <div ref={root} className="book-pencil sharing-question" inert={isAnswered}>
      <p>{t('friends.sharing.before', { friends: !hasFriends ? 'other' : wings.length > 1 ? 'rooms' : 'room', boxes: boxesOf({ sharing, model }).length })}</p>
      <p>
        {t('friends.sharing.review', { count: reviewCount })}{' '}
        <button type="button" className="paper-word" onClick={() => { model.confirm() }}>{t('friends.sharing.confirm')}</button>
      </p>
    </div>
  )
}
