import type { InviteLinkView } from 'art-library-client'
import { useState } from 'react'
import { t } from '../../texts/texts.ts'
import { CALLING_CARD } from './bookFaces.ts'
import { dayOf, focusOfInvite } from './friendTexts.ts'
import type { AddressBookState } from './useAddressBook.ts'

interface PocketPageProps {
  friends: AddressBookState['friends']
  invites: AddressBookState['invites']
  /** The card of the list that is in the hand. */
  outId: string | null
  /** @param invite a card of the list, or `null` for a blank one */
  onTake: (invite: InviteLinkView | null) => void
}

/** The inner side of the cover: the own address, the calling cards that the reader gave away, and the pocket with the blank ones. */
export function PocketPage({ friends, invites, outId, onTake }: PocketPageProps) {
  const isAlone = !friends.otherInstancesAllowed
  // A torn card leaves its line empty until the next opening, as a card of a friend does. A new card comes above the other ones.
  const [first] = useState(() => new Set(invites.links.map(({ id }) => id)))
  const [lines, setLines] = useState<readonly string[]>([])
  const added = invites.links.filter(({ id }) => !lines.includes(id)).map(({ id }) => id)
  // A link that was made a moment ago is still on its card.
  const shownNow = added.filter((id) => id !== invites.newLinkId)
  if (shownNow.length > 0) setLines([...shownNow.reverse(), ...lines])
  return (
    <div className="book-cover">
      <p><small>{t('friends.book.own-address')}</small></p>
      <p className="book-address">{friends.ownAddress}</p>
      {isAlone && <p className="book-pencil">{t('friends.book.alone')}</p>}
      {lines.length > 0 && (
        <>
          <p><small>{t('friends.pocket.given')}</small></p>
          <ul className="stubs">
            {lines.map((id) => {
              const invite = invites.links.find((link) => link.id === id)
              return (
                <li key={id} data-new={!first.has(id)}>
                  {invite && <Stub invite={invite} isAway={id === outId} onTake={onTake} />}
                </li>
              )
            })}
          </ul>
        </>
      )}
      <div className="pocket">
        <h2>{t('friends.pocket.title')}</h2>
        <p>{t(isAlone ? 'friends.pocket.text.alone' : 'friends.pocket.text')}</p>
        {invites.limitReason === null ? (
          <button type="button" className="paper-word" data-card={CALLING_CARD} onClick={() => { onTake(null) }}>{t('friends.pocket.take')}</button>
        ) : (
          <p className="book-pencil">{t('friends.pocket.full')}</p>
        )}
      </div>
    </div>
  )
}

/** While its card is out, the line is empty, but it can have the focus: the card gives it back at the start of its way. */
function Stub({ invite, isAway, onTake }: { invite: InviteLinkView; isAway: boolean; onTake: PocketPageProps['onTake'] }) {
  const { id, hint, isUsed, expiresAtMillis } = invite
  const values = { end: hint ?? '', day: dayOf(expiresAtMillis) }
  return (
    <button
      type="button"
      className="stub"
      data-card={focusOfInvite(id)}
      data-away={isAway}
      aria-label={isUsed ? t('friends.pocket.stub.used.spoken', { end: values.end }) : t('friends.pocket.stub.spoken', values)}
      onClick={() => { onTake(invite) }}
    >
      {isUsed && <i className="stub-hole" aria-hidden />}
      {isUsed ? t('friends.pocket.stub.used', { end: values.end }) : t('friends.pocket.stub', values)}
    </button>
  )
}
