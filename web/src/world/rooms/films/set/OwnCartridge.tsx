import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { playSound } from '../../../../sound/player.ts'
import { t } from '../../../../texts/texts.ts'
import type { Engine } from '../../../Engine.ts'
import type { FriendsState } from '../../../friends/FriendsState.ts'
import { HolderContext } from '../../../friends/holder.ts'
import type { Rect } from '../../../papers/rect.ts'
import { LEAFLET_PAGES, type LeafletPage } from './leafletPlan.ts'

interface OwnCartridgeProps {
  engine: Engine
  friends: FriendsState['friends']
  slot: Rect
  isOpen: boolean
  /** The page of the leaflet that is out. */
  page: LeafletPage | null
  onLeaflet: (page: LeafletPage) => void
  onPutBack: () => void
  onGone: () => void
  announce: (text: string) => void
}

/** The cartridge of the reader: the own address, and the words that pull its leaflet out. */
export function OwnCartridge({ engine, friends, slot, isOpen, page: shown, onLeaflet, onPutBack, onGone, announce }: OwnCartridgeProps) {
  const { Thing, place } = useContext(HolderContext)
  const [copy, setCopy] = useState<'none' | 'copied' | 'refused'>('none')
  const field = useRef<HTMLInputElement>(null)
  const address = friends.ownAddress ?? ''
  useLayoutEffect(() => {
    if (copy === 'refused') field.current?.select()
  }, [copy])
  // The leaflet had the focus. Its word gets it when the leaflet folds.
  const words = useRef<HTMLDivElement>(null)
  const last = useRef(shown)
  useEffect(() => {
    const { current } = last
    last.current = shown
    if (current && !shown && isOpen) words.current?.querySelectorAll('button')[LEAFLET_PAGES.indexOf(current)]?.focus({ preventScroll: true })
  }, [shown, isOpen])
  const onCopy = async () => {
    try {
      // Without HTTPS, a browser has no clipboard.
      await navigator.clipboard.writeText(address)
      playSound('stamp')
      setCopy('copied')
      announce(t('friends.set.you.copied'))
    } catch {
      setCopy('refused')
      announce(t('friends.set.you.select'))
    }
  }
  return (
    <Thing engine={engine} label={t('friends.set.you')} place={place(slot, slot)} slot={slot} isOpen={isOpen} focusKey="" onGone={onGone}>
      <p className="friend-name">{t('friends.set.you')}</p>
      {copy === 'refused' ? <input ref={field} className="friend-complete" readOnly value={address} aria-label={t('friends.book.own-address')} /> : <p className="friend-address">{address}</p>}
      <div className="friend-says">
        {!friends.otherInstancesAllowed && <p className="friend-note">{t('friends.book.alone')}</p>}
        {copy !== 'none' && <p className="friend-note" role="status">{t(copy === 'copied' ? 'friends.set.you.copied' : 'friends.set.you.select')}</p>}
        <div ref={words} className="leaflet-words">
          {LEAFLET_PAGES.map((page) => <button key={page} type="button" className="paper-word" onClick={() => { onLeaflet(page) }}>{t(`friends.set.leaflet.${page}`)}</button>)}
        </div>
      </div>
      <div className="friend-ways">
        <button type="button" className="paper-word" onClick={() => { void onCopy() }}>{t('friends.set.you.copy')}</button>
        <button type="button" className="paper-word" data-quiet onClick={onPutBack}>{t('friends.card.put-back')}</button>
      </div>
    </Thing>
  )
}
