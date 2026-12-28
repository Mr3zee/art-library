import type { BlockView } from 'art-library-client'
import { t } from '../../texts/texts.ts'
import type { FriendsState } from './FriendsState.ts'

interface BlockedPageProps {
  blocks: readonly BlockView[]
  model: FriendsState['friendsModel']
  /** The first page of the list has its title. */
  isFirst: boolean
}

/** The list "Not welcome": the addresses and the servers that the reader blocked. */
export function BlockedPage({ blocks, model, isFirst }: BlockedPageProps) {
  return (
    <div className="book-list">
      {isFirst && <h2>{t('friends.blocked.title')}</h2>}
      {blocks.length === 0 && <p>{t('friends.blocked.nobody')}</p>}
      <ul>
        {blocks.map(({ id, address, domain }) => {
          const shown = address ?? t('friends.blocked.domain', { domain: domain ?? '' })
          return (
            <li key={id}>
              <span className="book-address">{shown}</span>
              <button type="button" className="paper-word" aria-label={t('friends.blocked.strike.spoken', { address: shown })} onClick={() => { model.unblock(id) }}>
                {t('friends.blocked.strike')}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
