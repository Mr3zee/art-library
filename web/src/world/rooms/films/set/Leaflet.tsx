import { useEffect, useRef, useState } from 'react'
import { t } from '../../../../texts/texts.ts'
import type { Engine } from '../../../Engine.ts'
import type { Rect } from '../../../papers/rect.ts'
import { listRooms } from '../../../friends/addressPages.ts'
import { BlockedPage } from '../../../friends/BlockedPage.tsx'
import type { FriendsState } from '../../../friends/FriendsState.ts'
import { HiddenPage } from '../../../friends/HiddenPage.tsx'
import { SharingCard } from '../../../friends/SharingCard.tsx'
import { CaseSheet } from './CaseSheet.tsx'
import { LEAFLET_PAGES, type LeafletPage } from './leafletPlan.ts'
import { SharingNote } from './SharingNote.tsx'

interface LeafletProps {
  engine: Engine
  book: FriendsState
  /** The cartridge on the window. The leaflet comes out of it. */
  cartridge: Rect
  /** Its place on the window when it is out. */
  place: Rect
  page: LeafletPage
  isOpen: boolean
  onPage: (page: LeafletPage) => void
  onPutBack: () => void
  onGone: () => void
  announce: (text: string) => void
}

/** The last lines fade while the page goes on below them. Without this, nobody sees that a question comes. */
function showMore(page: HTMLElement) {
  page.toggleAttribute('data-more', page.scrollHeight - page.clientHeight - page.scrollTop > 2)
}

/** The folded paper in the cartridge "You": what friends see, what is only for the reader, and who isn't welcome. */
export function Leaflet({ engine, book, cartridge, place, page, isOpen, onPage, onPutBack, onGone, announce }: LeafletProps) {
  const { friends, friendsModel, sharing, sharingModel } = book
  // A line stays after its press, so the reader can take the press back.
  const [hidden] = useState(() => listRooms(sharing.hidden))
  const parts = hidden.map((part) => (part.items === null ? (listRooms(sharing.hidden).find(({ wing }) => wing === part.wing) ?? part) : part))
  const words = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const sheet = words.current
    if (!sheet) return
    const observer = new ResizeObserver(() => { showMore(sheet) })
    for (const each of [sheet, ...sheet.children]) observer.observe(each)
    return () => { observer.disconnect() }
  }, [page, place.height])
  return (
    <CaseSheet engine={engine} label={t('friends.set.leaflet.spoken')} cartridge={cartridge} place={place} isOpen={isOpen} focusKey={page} onGone={onGone}>
      <SharingNote sharing={sharing} sharingModel={sharingModel} />
      <div ref={words} className="book-page leaflet-page" data-page={page} onScroll={({ currentTarget }) => { showMore(currentTarget) }}>
        {page === 'sharing' && <SharingCard sharing={sharing} model={sharingModel} part="all" hasFriends={friends.cards.some(({ condition }) => condition !== 'SENT')} announce={announce} />}
        {page === 'hidden' && <HiddenPage parts={parts} sharing={sharing} model={sharingModel} />}
        {page === 'blocked' && <BlockedPage blocks={friends.blocks} model={friendsModel} isFirst />}
      </div>
      <div className="friend-ways">
        {LEAFLET_PAGES.filter((other) => other !== page).map((other) => (
          <button key={other} type="button" className="paper-word" onClick={() => { onPage(other) }}>{t(`friends.set.leaflet.${other}`)}</button>
        ))}
        <button type="button" className="paper-word" data-quiet onClick={onPutBack}>{t('friends.card.put-back')}</button>
      </div>
    </CaseSheet>
  )
}
