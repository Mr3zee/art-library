import { say, t } from '../../texts/texts.ts'
import type { HiddenLine, HiddenPart } from './addressPages.ts'
import { kindName, roomWord, untitled } from './roomWords.ts'
import type { AddressBookState } from './useAddressBook.ts'

/** The line below the title: the people, or else the name of the kind, and then the years. */
function factsOf({ kind, people, firstYear, lastYear }: HiddenLine): string {
  const names = people.length > 0 ? people : [kindName(kind)]
  if (firstYear == null) return names.join(', ')
  const first = String(firstYear)
  return [...names, lastYear == null ? first : t('friends.hidden.years', { first, last: String(lastYear) })].join(', ')
}

interface HiddenPageProps {
  parts: readonly HiddenPart[]
  sharing: AddressBookState['sharing']
  model: AddressBookState['sharingModel']
}

/** A page of the list "Only for you". A line stays after its press, so the reader can take the press back. */
export function HiddenPage({ parts, sharing, model }: HiddenPageProps) {
  const hidden = new Set(sharing.hidden.flatMap(({ items }) => items?.map(({ itemId }) => itemId) ?? []))
  const failures = new Map(sharing.hidden.map(({ wing, failure }) => [wing, failure]))
  const lineOf = (item: HiddenLine) => {
    const { itemId } = item
    const isHidden = hidden.has(itemId)
    const title = item.title ?? untitled(item.kind)
    return (
      <li key={itemId} data-struck={!isHidden}>
        <span dir="auto"><b>{title}</b><i>{factsOf(item)}</i></span>
        <button
          type="button"
          className="paper-word"
          aria-label={t(isHidden ? 'friends.hidden.show.spoken' : 'friends.hidden.hide.spoken', { title })}
          onClick={() => { model.setHidden(itemId, !isHidden) }}
        >
          {t(isHidden ? 'friends.hidden.show' : 'friends.hidden.hide')}
        </button>
      </li>
    )
  }
  const contentOf = ({ wing, items }: HiddenPart) => {
    if (items?.length === 0) return <p>{t('friends.hidden.none')}</p>
    if (items) return <ul>{items.map(lineOf)}</ul>
    const failure = say(failures.get(wing))
    return (
      <p className="book-pencil">
        {failure ?? t('friends.hidden.loading')}{' '}
        {failure && <button type="button" className="paper-word" onClick={() => { model.refresh() }}>{t('friends.sharing.again')}</button>}
      </p>
    )
  }
  return (
    <div className="book-list">
      <h2>{t('friends.hidden.title')}</h2>
      <p>{t('friends.hidden.text')}</p>
      {parts.map((part) => (
        <section key={part.wing} data-wing={part.wing}>
          <h3>{t('friends.hidden.room', { room: roomWord(part.wing) })}</h3>
          {contentOf(part)}
        </section>
      ))}
    </div>
  )
}
