import type { BookView, LightTableView, LightTableViewModel } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import { PaperLayer, type PaperLayerProps } from '../papers/PaperLayer.tsx'
import { createPaperSheet } from '../papers/Sheet3D.ts'
import { fromHand, SLIP_Z } from '../papers/slipRect.ts'
import { useKept } from '../papers/useKept.ts'
import { tokens } from '../../design/design.ts'
import { GlassPicture } from './GlassPicture.ts'
import { Glass, TableSides, TableWords } from './LightTable.tsx'
import type { LightTableHost } from './lightTableHost.ts'
import type { RoomTable, TableScript } from './roomTable.ts'
import type { SeriesCardHandle } from './SeriesTable.tsx'
import { frontRatioOf } from './travelCaseForm.ts'
import { newsOf, useOwnPicture } from './useOwnPicture.ts'
import './lightTable.css'

interface RoomTablePageProps {
  ref: Ref<SeriesCardHandle>
  engine: Engine
  host: LightTableHost
  item: BookView
  table: LightTableView | null | undefined
  model: LightTableViewModel
  /** Builds the table of the room. */
  bringTable: (ReturnType<TableScript['read']> & { phase: 'ready' })['module']['bringTable']
  /** The item goes back to its board, so the table goes home first. */
  isClosing: boolean
  /** The table is below the floor again. */
  onGone: () => void
}

const UNIT = tokens['size.slip-grain']
/** The tag is behind the slip with a problem. It is so near to the reader that the floor doesn't cut it at the lower edge of a high window. */
const TAG_Z = SLIP_Z - 40

/**
 * The light table in the room: it comes through the lift, the reader moves its window, and it goes home. The table is a thing of the room, and this is the
 * invisible place of its picture for the pointer and the keys, and the paper tag with its words.
 */
export function RoomTablePage({ ref, engine, host, item, table, model, bringTable, isClosing, onGone }: RoomTablePageProps) {
  // The case can get another front while the table is open, for example when another device adds a season. The table keeps the one of its start.
  const [start] = useState(() => ({ itemId: item.itemId, frontRatio: frontRatioOf(item), url: item.coverUrl ?? null }))
  const [{ thing, glassPicture }, setThing] = useState<{ thing: RoomTable | null; glassPicture: GlassPicture | null }>({ thing: null, glassPicture: null })
  const [isReady, setIsReady] = useState(false)
  /** The table was near the reader, so its words can come. */
  const [wasNear, setWasNear] = useState(false)
  const own = useOwnPicture(table, model)
  const tag = useRef<HTMLDivElement>(null)
  const latest = useRef({ item, onGone })
  useLayoutEffect(() => { latest.current = { item, onGone } })

  useEffect(() => { model.open(start.itemId, start.frontRatio) }, [model, start])
  useEffect(() => {
    const thing = bringTable(engine, host, {
      onReady: (isReady) => {
        setIsReady(isReady)
        if (isReady) setWasNear(true)
      },
      onHome: () => { latest.current.onGone() },
    })
    setThing({ thing, glassPicture: new GlassPicture(host, thing, start.url) })
    thing.come()
    return () => { thing.dispose() }
  }, [engine, host, bringTable, start])

  const isOpen = !!table
  const wasOpen = useRef(false)
  const isByHand = useRef(false)
  const { ownUrl } = own
  useLayoutEffect(() => {
    if (!glassPicture || !table) return
    glassPicture.follow(table, ownUrl)
    const { picture } = table
    if (picture) {
      const window = { left: picture.left, top: picture.top, width: picture.partWidth, height: picture.partHeight }
      glassPicture.setParts({ poster: picture.poster ?? null, front: picture.front ?? null, window }, isByHand.current)
    }
    isByHand.current = false
  }, [glassPicture, table, ownUrl])
  // The reader kept the part, or left it as it was.
  useEffect(() => {
    if (thing && wasOpen.current && !isOpen) {
      const { item } = latest.current
      const frontRatio = frontRatioOf(item)
      glassPicture?.end(item.coverUrl ?? null, item.posterPart ?? null, frontRatio === null ? null : item.frontPart(frontRatio) ?? null)
      thing.goHome()
    }
    wasOpen.current = isOpen
  }, [thing, glassPicture, isOpen])
  useEffect(() => { if (isClosing) model.leave() }, [model, isClosing])

  const leave = () => {
    model.leave()
    return true
  }
  // A press beside the table keeps the part, and Escape leaves it as it was.
  useImperativeHandle(ref, () => ({
    dismiss: (isKey) => {
      if (isKey) model.leave()
      else if (wasNear) model.keep()
      return true
    },
    leave,
    paint: () => undefined,
  }))

  const { add } = own
  const latestAdd = useRef(add)
  useLayoutEffect(() => { latestAdd.current = add })
  // The reader can drop a file on each place of the window. Without this, the browser would open the file in place of the page.
  useEffect(() => {
    const onDragOver = (event: DragEvent) => { event.preventDefault() }
    const onDrop = (event: DragEvent) => {
      event.preventDefault()
      void latestAdd.current(event.dataTransfer?.files[0])
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  const areWordsOut = wasNear && isOpen && !isClosing
  const glass = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (areWordsOut) (glass.current?.querySelector<HTMLElement>('.light-window') ?? tag.current?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true })
  }, [areWordsOut])
  const kept = useKept(table)
  const place = host.planTable().tag
  return (
    <div role="dialog" aria-label={t('film.table.spoken', { title: item.title })}>
      <div ref={glass} data-layer className="paper light-room" inert={!areWordsOut}>
        {/* A press on the table isn't a press beside it. */}
        {thing && <div className="light-body" style={{ ...thing.bodyRect() }} />}
        {table?.picture && thing && (
          <Glass className="light-place" picture={table.picture} style={{ ...thing.pictureRect(table.picture.width / table.picture.height) }} isStill={!isReady || table.isSaving} model={model} onHand={() => { isByHand.current = true }} />
        )}
      </div>
      {kept && (
        <TagPaper engine={engine} isOpen={areWordsOut} rect={place}>
          <div ref={tag} className="light-tag-text">
            <TableSides table={kept} model={model} />
            <TagNews table={kept} isReading={own.isReading} />
            <TableWords table={kept} model={model} own={own} />
          </div>
        </TagPaper>
      )}
    </div>
  )
}

/** One place for the news and for the hint, so the tag stays small. */
function TagNews({ table, isReading }: { table: LightTableView; isReading: boolean }) {
  const news = newsOf(table, isReading)
  return (
    <>
      <p className="light-news" role="status">{news}</p>
      {!news && <p className="light-hint">{table.picture ? t('film.table.hint') : t('film.table.empty')}</p>}
    </>
  )
}

function TagPaper({ engine, isOpen, rect, children }: Pick<PaperLayerProps, 'isOpen' | 'rect' | 'children'> & { engine: Engine }) {
  const { width, height } = rect
  const [built, setBuilt] = useState(() => tagOf(width, height))
  if (built.width !== width || built.height !== height) setBuilt(tagOf(width, height))
  return (
    <PaperLayer engine={engine} className="light-tag" isOpen={isOpen} rect={rect} unit={UNIT} z={TAG_Z} home={fromHand(rect, () => TAG_Z)} build={built.build}>
      {children}
    </PaperLayer>
  )
}

const tagOf = (width: number, height: number): { width: number; height: number; build: PaperLayerProps['build'] } =>
  ({ width, height, build: (materials) => createPaperSheet(materials, width / UNIT, height / UNIT, materials.nearSlip) })
