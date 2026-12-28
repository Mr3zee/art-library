import { createLightTableViewModel, type BookView } from 'art-library-client'
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { shelfGatewayOf } from '../../gateway.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { useViewModel } from '../../useViewModel.ts'
import { useLateScript } from '../lateScript.ts'
import type { PageHandle } from '../usePages.ts'
import { lightScript } from './filmScript.ts'
import type { SeriesCardHandle } from './SeriesTable.tsx'

const createTable = (wing: string) => createLightTableViewModel(shelfGatewayOf(wing))

/** The table has the place of the card of a film or of a series, so it also gets its handle. */
export type CardRef = Ref<PageHandle> | Ref<SeriesCardHandle>

interface WithLightTableProps {
  ref: CardRef
  item: BookView
  hasScene: boolean
  /** @param tableWord the word on the card that brings the table, or `null` when the card has none */
  children: (tableWord: ReactNode) => ReactNode
}

/** The card of a film or of a series, and the light table in its place while the reader moves the picture. */
export function WithLightTable({ ref, item, hasScene, children }: WithLightTableProps) {
  const [{ table }, model] = useViewModel(createTable, 'VIDEO')
  const [isWanted, setIsWanted] = useState(false)
  const script = useLateScript(lightScript)
  const word = useRef<HTMLButtonElement>(null)
  const isOpen = !hasScene && isWanted && script.phase === 'ready'
  const wasOpen = useRef(false)
  useEffect(() => {
    if (wasOpen.current && !isOpen) word.current?.focus({ preventScroll: true })
    wasOpen.current = isOpen
  }, [isOpen])
  if (isOpen) return <script.module.LightTablePage ref={ref} item={item} table={table} model={model} onGone={() => { setIsWanted(false) }} />
  return children(!hasScene && (item.coverUrl || item.isManual) ? (
    <>
      <button
        ref={word}
        type="button"
        className="paper-word light-word"
        onClick={() => {
          playSound('paper')
          lightScript.load()
          setIsWanted(true)
        }}
      >
        {item.coverUrl ? t('film.table.open') : t('film.table.add')}
      </button>
      {script.phase === 'failed' && <span className="light-lost" role="status">{t('film.table.lost')}</span>}
    </>
  ) : null)
}
