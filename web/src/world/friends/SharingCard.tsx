import { t } from '../../texts/texts.ts'
import type { AddressBookState } from './useAddressBook.ts'

type SharingProps = { sharing: AddressBookState['sharing']; model: AddressBookState['sharingModel'] }

/** Four boxes. A tick counts at once and for all friends. The empty card has them too, so the reader sees them before a request. */
export function SharingBoxes({ sharing, model }: SharingProps) {
  const boxes = [
    { label: t('friends.sharing.ratings'), isOn: sharing.showRatings, set: (isOn: boolean) => { model.showRatings(isOn) } },
    { label: t('friends.sharing.dates'), isOn: sharing.showDates, set: (isOn: boolean) => { model.showDates(isOn) } },
    { label: t('friends.sharing.reviews'), isOn: sharing.showReviews, set: (isOn: boolean) => { model.showReviews(isOn) } },
    { label: t('friends.sharing.wishlist'), isOn: sharing.showWishlist, set: (isOn: boolean) => { model.showWishlist(isOn) } },
  ]
  return boxes.map(({ label, isOn, set }) => (
    <button key={label} type="button" role="switch" aria-checked={isOn} className="ink-box" onClick={() => { set(!isOn) }}>
      <svg viewBox="0 0 20 20" aria-hidden>
        <rect x="2.5" y="3.5" width="14" height="14" />
        {isOn && <path d="M5 10.5 C 7 12, 8 14.5, 9 16 C 10.5 10, 14 5, 19 1.5" />}
      </svg>
      {label}
    </button>
  ))
}

/** The printed form with four boxes. The reader ticks a box with ink, and it is the same for all friends. */
export function SharingCard({ sharing, model }: SharingProps) {
  const { isLoaded, failure, isSaving, mustReview, reviewCount, problem } = sharing
  return (
    <section className="sharing" aria-busy={isSaving}>
      <h2>{t('friends.sharing.title')}</h2>
      {isLoaded ? (
        <>
          <SharingBoxes sharing={sharing} model={model} />
          {mustReview && (
            <p className="book-pencil">
              {t('friends.sharing.review', { count: reviewCount })}{' '}
              <button type="button" className="paper-word" onClick={() => { model.confirm() }}>{t('friends.sharing.confirm')}</button>
            </p>
          )}
          <p className="sharing-facts">{t('friends.sharing.facts')}</p>
        </>
      ) : (
        <p className="book-pencil">
          {failure ?? t('friends.sharing.loading')}{' '}
          {failure && <button type="button" className="paper-word" onClick={() => { model.refresh() }}>{t('friends.sharing.again')}</button>}
        </p>
      )}
      {problem && (
        <p className="book-pencil" role="alert">
          {problem.text} <button type="button" className="paper-word" onClick={() => { model.dismissProblem() }}>{t('friends.note.leave')}</button>
        </p>
      )}
    </section>
  )
}
