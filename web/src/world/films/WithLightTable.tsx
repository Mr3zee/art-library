import { createLightTableViewModel, type BookView } from 'art-library-client'
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import { shelfGatewayOf } from '../../gateway.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { useViewModel } from '../../useViewModel.ts'
import type { Engine } from '../Engine.ts'
import { createLateScript, useLateScript } from '../lateScript.ts'
import type { PageHandle } from '../usePages.ts'
import { lightScript } from './filmScript.ts'
import type { TableScript } from './roomTable.ts'
import type { SeriesCardHandle } from './SeriesTable.tsx'

const createTable = (wing: string) => createLightTableViewModel(shelfGatewayOf(wing))

/** The table has the place of the card of a film or of a series, so it also gets its handle. */
export type CardRef = Ref<PageHandle> | Ref<SeriesCardHandle>

/** What the card gets for the table. */
export interface CardOfTable {
  ref: RefObject<SeriesCardHandle | null>
  /** The word on the card that brings the table, or `null` when the card has none. */
  word: ReactNode
  /** Brings the table, for a press on the poster itself. `null` when the item can't have one. */
  open: (() => void) | null
  /** The table is out, so the card is in the can. */
  isAway: boolean
}

interface WithLightTableProps {
  ref: CardRef
  item: BookView
  /** `null` without the 3D scene. */
  engine: Engine | null
  /** The table of the room. */
  roomTable: TableScript | null
  isClosing: boolean
  children: (card: CardOfTable) => ReactNode
}

/** Without the 3D scene, the table is only a page. */
const noScript: TableScript = createLateScript(() => Promise.reject(new Error('There is no light table without the 3D scene.')))

/**
 * The card of a film or of a series, and the light table while the reader moves the picture. In the room, the card goes into the can and comes back after
 * the table. Without the 3D scene, the page of the table takes the place of the card.
 */
export function WithLightTable({ ref, item, engine, roomTable, isClosing, children }: WithLightTableProps) {
  const [{ table }, model] = useViewModel(createTable, 'VIDEO')
  const [isWanted, setIsWanted] = useState(false)
  const script = useLateScript(lightScript)
  const roomScript = engine ? roomTable ?? noScript : noScript
  const room = useLateScript(roomScript)
  const word = useRef<HTMLButtonElement>(null)
  const card = useRef<SeriesCardHandle>(null)
  const light = useRef<SeriesCardHandle>(null)
  const host = engine?.pulled.host
  const isOpen = isWanted && script.phase === 'ready' && (!engine || room.phase === 'ready')
  const wasOpen = useRef(false)
  useEffect(() => {
    if (wasOpen.current && !isOpen) word.current?.focus({ preventScroll: true })
    wasOpen.current = isOpen
  }, [isOpen])
  useEffect(() => {
    if (!isWanted) return
    // The innermost paper on the card goes back first, and the card has its last words on its way.
    card.current?.dismiss(false)
    card.current?.paint()
  }, [isWanted])
  useImperativeHandle(ref as Ref<SeriesCardHandle>, () => ({
    dismiss: (isKey) => (light.current ?? card.current)?.dismiss(isKey) ?? false,
    leave: () => {
      light.current?.leave()
      return card.current?.leave() ?? true
    },
    paint: () => { card.current?.paint() },
  }))
  const onGone = () => { setIsWanted(false) }
  if (isOpen && !engine) return <script.module.LightTablePage ref={light} item={item} table={table} model={model} onGone={onGone} />
  const open = !(item.coverUrl || item.isManual) || (engine && !host) ? null : () => {
    playSound('paper')
    lightScript.load()
    if (engine) roomScript.load()
    setIsWanted(true)
  }
  const hasFailed = script.phase === 'failed' || (engine !== null && room.phase === 'failed')
  return (
    <>
      {children({
        ref: card,
        open,
        isAway: isOpen,
        word: open && (
          <>
            <button ref={word} type="button" className="paper-word light-word" onClick={open}>{item.coverUrl ? t('film.table.open') : t('film.table.add')}</button>
            {hasFailed && <span className="light-lost" role="status">{t('film.table.lost')}</span>}
          </>
        ),
      })}
      {isOpen && engine && host && room.phase === 'ready' && (
        <script.module.RoomTablePage ref={light} engine={engine} host={host} item={item} table={table} model={model} bringTable={room.module.bringTable} isClosing={isClosing} onGone={onGone} />
      )}
    </>
  )
}
