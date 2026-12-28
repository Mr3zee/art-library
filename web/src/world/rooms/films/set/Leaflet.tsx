import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t } from '../../../../texts/texts.ts'
import type { Engine } from '../../../Engine.ts'
import { cutOut, outlineOf } from '../../../papers/cutOut.ts'
import type { Rect } from '../../../papers/rect.ts'
import { listRooms } from '../../../friends/addressPages.ts'
import { BlockedPage } from '../../../friends/BlockedPage.tsx'
import { CardInHand } from '../../../friends/CardInHand.tsx'
import type { FriendsState } from '../../../friends/FriendsState.ts'
import { HiddenPage } from '../../../friends/HiddenPage.tsx'
import { SharingCard } from '../../../friends/SharingCard.tsx'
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
  const { width, height } = place
  // The leaflet is behind its cartridge, and all words are over the whole 3D scene.
  useLayoutEffect(() => {
    const set = engine.objects.friendsSet
    if (!set) return
    const { left, top } = cartridge
    const front = outlineOf([{ x: left, y: top }, { x: left + cartridge.width, y: top }, { x: left, y: top + cartridge.height }, { x: left + cartridge.width, y: top + cartridge.height }])
    const stopFollow = set.follow({ onCover: ([paper]) => {
      const text = words.current?.parentElement
      if (!text || !paper) return
      const xs = paper.map(({ x }) => x)
      const [start, end] = [Math.min(...xs), Math.max(...xs)]
      // The outline ends where the paper is still in the cartridge, so only its width gives the scale.
      const scale = (end - start) / width
      text.style.clipPath = cutOut({ width, height }, { x: (start + end) / 2, y: Math.min(...paper.map(({ y }) => y)) + (height * scale) / 2, angle: 0, scaleX: scale, scaleY: scale }, [front])
    } })
    set.tellCover()
    return stopFollow
  }, [engine, cartridge, width, height])
  useEffect(() => {
    const sheet = words.current
    if (!sheet) return
    const observer = new ResizeObserver(() => { showMore(sheet) })
    for (const each of [sheet, ...sheet.children]) observer.observe(each)
    return () => { observer.disconnect() }
  }, [page, height])
  return (
    <CardInHand engine={engine} label={t('friends.set.leaflet.spoken')} place={place} slot={cartridge} isOpen={isOpen} isInCase focusKey={page} onGone={onGone}>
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
    </CardInHand>
  )
}
