import type { InviteLinkView } from 'art-library-client'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { Rect } from '../papers/rect.ts'
import { dayOf } from './friendTexts.ts'
import { HolderContext, useCardMessages, useCardTexts } from './holder.ts'
import { progressOf, seenRooms } from './roomWords.ts'
import { SharingBoxes } from './SharingCard.tsx'
import type { FriendsState } from './FriendsState.ts'

interface CallingCardProps {
  engine: Engine | null
  book: FriendsState
  /** A card of the list, or `null` for a blank one out of the pocket. */
  invite: InviteLinkView | null
  /** The mouth of the pocket on the window. */
  slot: Rect
  isOpen: boolean
  /** The first pull: the card says what the second one does. */
  asks: boolean
  isTorn: boolean
  onAsk: () => void
  onTear: () => void
  onPutBack: () => void
  onGone: () => void
  announce: (text: string) => void
}

const SIZE = { width: 330, height: 236 }
/** The four boxes and their sentence need more space, and only the first card has them. A reader with films or games has a fifth box. */
const BOXES = 164
const FIFTH = 28

/** A calling card has an invite link for one person. The complete link is there only until the card goes away: no call returns it again. */
export function CallingCard({ engine, book, invite, slot, isOpen, asks, isTorn, onAsk, onTear, onPutBack, onGone, announce }: CallingCardProps) {
  const tell = useCardTexts()
  // The card keeps its size while it is out.
  const [height] = useState(SIZE.height + (invite === null && book.sharing.mustReview ? BOXES + (progressOf(book.sharing.wings) === null ? 0 : FIFTH) : 0))
  const { newLink } = book.invites
  const holder = useContext(HolderContext)
  return (
    <holder.Thing
      {...{ engine, slot, isOpen, isTorn, onGone }}
      label={tell('friends.calling.title')}
      place={holder.place(slot, { width: SIZE.width, height })}
      isLifted={asks}
      seed={invite?.id.length ?? 7}
      focusKey={`${String(asks)} ${String(newLink != null)}`}
    >
      {invite ? <Given {...{ invite, asks, onAsk, onTear, onPutBack }} /> : <Blank {...{ book, onPutBack, announce }} />}
    </holder.Thing>
  )
}

function Blank({ book, onPutBack, announce }: Pick<CallingCardProps, 'book' | 'onPutBack' | 'announce'>) {
  const tell = useCardTexts()
  const { friends, invites, invitesModel, sharing, sharingModel } = book
  const { newLink, newLinkExpiresAtMillis, isCreating, problem } = invites
  const [mustReview] = useState(sharing.mustReview)
  const says = useCardMessages()(problem?.message)
  useEffect(() => {
    if (says !== null) announce(says)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [says])
  if (newLink != null) return <Written link={newLink} until={dayOf(newLinkExpiresAtMillis ?? 0)} onPutBack={onPutBack} announce={announce} />
  const write = () => {
    if (isCreating) return
    playSound('pen')
    if (sharing.mustReview) sharingModel.confirm()
    invitesModel.create()
  }
  return (
    <>
      <p className="friend-name">{tell('friends.calling.title')}</p>
      <p className="friend-address">{friends.ownAddress}</p>
      <div className="friend-says">
        {says !== null && <p className="friend-note" data-problem>{says}</p>}
        <p>{tell(friends.otherInstancesAllowed ? 'friends.calling.blank' : 'friends.calling.blank.alone')}</p>
        {mustReview && <><p>{t('friends.calling.see', { rooms: seenRooms(sharing) })}</p><SharingBoxes sharing={sharing} model={sharingModel} /></>}
        {isCreating && <p className="friend-note">{t('friends.calling.writing')}</p>}
      </div>
      <div className="friend-ways">
        <button type="button" className="paper-word" aria-disabled={isCreating} onClick={write}>{t('friends.calling.write')}</button>
        <button type="button" className="paper-word" data-quiet onClick={onPutBack}>{t('friends.card.put-back')}</button>
      </div>
    </>
  )
}

/** The link in short: where it leads, and its last letters. The list has the same letters. */
const shorten = (link: string) => `${link.replace(/^https?:\/\//, '').replace(/[/?#].*$/s, '')}/…${link.slice(-4)}`

function Written({ link, until, onPutBack, announce }: { link: string; until: string; onPutBack: () => void; announce: (text: string) => void }) {
  const tell = useCardTexts()
  const [copy, setCopy] = useState<'none' | 'copied' | 'refused'>('none')
  const field = useRef<HTMLTextAreaElement>(null)
  // The link is a secret, so it isn't in the markup of the page.
  useLayoutEffect(() => {
    if (copy !== 'refused' || !field.current) return
    field.current.value = link
    field.current.focus({ preventScroll: true })
    field.current.select()
  }, [copy, link])
  const onCopy = async () => {
    try {
      // Without HTTPS, a browser has no clipboard.
      await navigator.clipboard.writeText(link)
      playSound('stamp')
      setCopy('copied')
      announce(t('friends.calling.copied'))
    } catch {
      setCopy('refused')
      announce(t('friends.calling.select'))
    }
  }
  return (
    <>
      <p className="friend-name">{tell('friends.calling.title')}</p>
      <p className="friend-address friend-link">{shorten(link)}</p>
      <div className="friend-says">
        <p>{t('friends.calling.until', { day: until })}</p>
        {copy === 'refused' ? (
          <>
            <p>{t('friends.calling.select')}</p>
            <textarea ref={field} className="friend-complete" readOnly rows={3} aria-label={t('friends.calling.link.spoken')} spellCheck={false} />
          </>
        ) : (
          <p className="friend-note">{tell('friends.calling.once')}</p>
        )}
        {copy === 'copied' && <p className="friend-print">{t('friends.calling.copied')}</p>}
      </div>
      <div className="friend-ways">
        <button type="button" className="paper-word" onClick={() => { void onCopy() }}>{t('friends.calling.copy')}</button>
        <button type="button" className="paper-word" data-quiet onClick={onPutBack}>{t('friends.calling.away')}</button>
      </div>
    </>
  )
}

function Given({ invite, asks, onAsk, onTear, onPutBack }: Pick<CallingCardProps, 'asks' | 'onAsk' | 'onTear' | 'onPutBack'> & { invite: InviteLinkView }) {
  const tell = useCardTexts()
  const { hint, isUsed, createdAtMillis, expiresAtMillis } = invite
  return (
    <>
      <p className="friend-name">{tell('friends.calling.title')}</p>
      <p className="friend-address friend-link">…{hint}</p>
      {isUsed && <i className="stub-hole" aria-hidden />}
      <p className="friend-says" role={asks ? 'alert' : undefined}>
        {asks ? t('friends.calling.tear.text') : isUsed ? tell('friends.calling.used') : t('friends.calling.made', { made: dayOf(createdAtMillis), day: dayOf(expiresAtMillis) })}
      </p>
      <div className="friend-ways">
        {!isUsed && <button type="button" className="paper-word" onClick={asks ? onTear : onAsk}>{tell(asks ? 'friends.calling.tear' : 'friends.calling.tear-up')}</button>}
        <button type="button" className="paper-word" data-quiet onClick={onPutBack}>{t('friends.card.put-back')}</button>
      </div>
    </>
  )
}
