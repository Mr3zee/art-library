import type { BookView, LightTableView, LightTableViewModel, TablePictureView } from 'art-library-client'
import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref } from 'react'
import { t } from '../../texts/texts.ts'
import { PICTURE_TYPES } from '../papers/ownPicture.ts'
import { pinchWindow, pullWindow, stepWindow, stretchWindow, type LightWindow, type Point } from './lightWindow.ts'
import type { SeriesCardHandle } from './SeriesTable.tsx'
import { frontRatioOf } from './travelCaseForm.ts'
import { newsOf, useOwnPicture } from './useOwnPicture.ts'
import type { CardRef } from './WithLightTable.tsx'
import './lightTable.css'

interface LightTablePageProps {
  ref: CardRef
  item: BookView
  table: LightTableView | null | undefined
  model: LightTableViewModel
  /** The table is away: the reader kept the picture, or left it as it was. */
  onGone: () => void
}

/** Brings the table with the picture of the item, and stays until the table is away. */
export function LightTablePage({ ref, item, table, model, onGone }: LightTablePageProps) {
  // The case can get another front while the table is open, for example when another device adds a season. The table keeps the one of its start.
  const [start] = useState(() => ({ itemId: item.itemId, frontRatio: frontRatioOf(item) }))
  useEffect(() => { model.open(start.itemId, start.frontRatio) }, [model, start])
  const wasThere = useRef(false)
  useEffect(() => {
    if (wasThere.current && !table) onGone()
    wasThere.current = !!table
  }, [table, onGone])
  return table && <LightTable ref={ref} table={table} model={model} />
}

interface LightTableProps {
  ref: CardRef
  table: LightTableView
  model: LightTableViewModel
}

/** The light table as a plain page: the picture on the glass, the window over it, and the words that keep it. */
function LightTable({ ref, table, model }: LightTableProps) {
  const { picture, isSaving } = table
  const root = useRef<HTMLDivElement>(null)
  const own = useOwnPicture(table, model)
  useEffect(() => {
    const first = root.current?.querySelector<HTMLElement>('.light-window') ?? root.current?.querySelector<HTMLElement>('button')
    first?.focus({ preventScroll: true })
  }, [])
  const leave = () => {
    model.leave()
    return true
  }
  useImperativeHandle(ref as Ref<SeriesCardHandle>, () => ({ dismiss: leave, leave, paint: () => undefined }))

  /** The focus stays on the table. The card has its own listener on the window, so the key ends here. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Tab') return
    event.preventDefault()
    event.stopPropagation()
    const stops = [...(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled), .light-window') ?? [])]
    const current = stops.findIndex((stop) => stop === document.activeElement)
    const next = current < 0 ? 0 : current + (event.shiftKey ? -1 : 1)
    stops.at(next % stops.length)?.focus({ preventScroll: true })
  }
  return (
    <div
      ref={root}
      className="paper light-table"
      data-still
      role="dialog"
      aria-modal
      aria-label={t('film.table.spoken', { title: table.title })}
      onKeyDown={onKeyDown}
      onDragOver={(event) => { event.preventDefault() }}
      onDrop={(event) => {
        event.preventDefault()
        void own.add(event.dataTransfer.files[0])
      }}
    >
      <h2 dir="auto">{table.title}</h2>
      <TableSides table={table} model={model} />
      {picture ? (
        <Glass className="light-glass" picture={picture} style={{ ['--ratio' as string]: picture.width / picture.height }} isStill={isSaving} model={model} onHand={() => undefined}>
          <TableImage url={picture.url ?? own.ownUrl} />
        </Glass>
      ) : (
        <p className="light-empty">{t('film.table.empty')}</p>
      )}
      {picture && <p className="light-hint">{t('film.table.hint')}</p>}
      <p className="light-news" role="status">{newsOf(table, own.isReading)}</p>
      <TableWords table={table} model={model} own={own} />
    </div>
  )
}

const TableImage = ({ url }: { url: string | null }) => url && <img src={url} alt="" draggable={false} />

/** The switch of a series: which part the window moves. */
export function TableSides({ table, model }: { table: LightTableView; model: LightTableViewModel }) {
  return table.hasSides && (
    <div className="light-sides" role="group" aria-label={t('film.table.sides.spoken')}>
      {([['POSTER', t('film.table.poster')], ['FRONT', t('film.table.front')]] as const).map(([side, name]) => (
        <button key={side} type="button" className="paper-word" aria-pressed={table.side === side} disabled={table.isSaving} onClick={() => { model.turnTo(side) }}>{name}</button>
      ))}
    </div>
  )
}

/** The words that change the picture, and that end the work at the table. */
export function TableWords({ table, model, own: { isReading, add } }: { table: LightTableView; model: LightTableViewModel; own: ReturnType<typeof useOwnPicture> }) {
  const { picture, isSaving } = table
  const input = useRef<HTMLInputElement>(null)
  const pictureWord = picture ? t('film.table.another') : t('film.table.add')
  return (
    <>
      <div className="light-words">
        {picture && <button type="button" className="paper-word" disabled={isSaving || !picture.isChosen} onClick={() => { model.reset() }}>{t('film.table.as-it-was')}</button>}
        {table.canReplace && <button type="button" className="paper-word" disabled={isSaving || isReading} onClick={() => { input.current?.click() }}>{pictureWord}</button>}
        {table.canSendAgain && <button type="button" className="paper-word" disabled={isSaving} onClick={() => { model.sendAgain() }}>{t('film.table.again')}</button>}
        <button type="button" className="paper-word" disabled={isSaving} onClick={() => { model.leave() }}>{t('film.table.leave')}</button>
        <button type="button" className="paper-word" disabled={isSaving || isReading} onClick={() => { model.keep() }}>{t('film.table.keep')}</button>
      </div>
      {table.canReplace && (
        <input
          ref={input}
          type="file"
          hidden
          accept={PICTURE_TYPES.join(',')}
          onChange={(event) => {
            void add(event.target.files?.[0])
            // The same file can come again.
            event.target.value = ''
          }}
        />
      )}
    </>
  )
}

interface GlassProps {
  className: string
  picture: TablePictureView
  style: CSSProperties
  isStill: boolean
  model: LightTableViewModel
  /** The hand of the reader moves the window from now on. */
  onHand: () => void
  /** The picture, where the page shows it. */
  children?: ReactNode
}

/** What the fingers do since the last one came or went. */
interface Pull {
  start: LightWindow
  from: Map<number, Point>
  isCorner: boolean
}

const percent = (share: number) => Math.round(share * 100)
const isOne = (points: readonly Point[]): points is [Point] => points.length === 1
const isTwo = (points: readonly Point[]): points is [Point, Point] => points.length === 2

/** The place of the picture and the window over it, for the pointer, the fingers, and the keys. */
export function Glass({ className, picture, style, isStill, model, onHand, children }: GlassProps) {
  const glass = useRef<HTMLDivElement>(null)
  const fingers = useRef(new Map<number, Point>())
  const pull = useRef<Pull | null>(null)
  const { x, y, size, left, top, partWidth, partHeight } = picture
  const start = (isCorner: boolean) => {
    pull.current = fingers.current.size === 0 ? null : { start: { x, y, size }, from: new Map(fingers.current), isCorner }
  }
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (isStill || event.button !== 0 || fingers.current.size === 2) return
    event.currentTarget.setPointerCapture(event.pointerId)
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    start(event.target instanceof Element && event.target.matches('.light-corner'))
  }
  const onPointerMove = (event: PointerEvent) => {
    const now = pull.current
    const box = glass.current?.getBoundingClientRect()
    if (!now || !box || isStill || !fingers.current.has(event.pointerId)) return
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const from = [...now.from.values()]
    const to = [...fingers.current.values()]
    if (isTwo(from) && isTwo(to)) place(pinchWindow(now.start, from, to, box))
    else if (isOne(from) && isOne(to)) {
      const middle = { x: box.left + now.start.x * box.width, y: box.top + now.start.y * box.height }
      place(now.isCorner ? stretchWindow(now.start, middle, from[0], to[0]) : pullWindow(now.start, from[0], to[0], box))
    }
  }
  const onPointerEnd = (event: PointerEvent) => {
    if (fingers.current.delete(event.pointerId)) start(false)
  }
  const place = (to: LightWindow) => {
    onHand()
    model.place(to.x, to.y, to.size)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const next = stepWindow({ x, y, size }, event.key, event.shiftKey)
    if (next) place(next)
    else if (event.key === 'Home') model.reset()
    else if (event.key === 'Enter') model.keep()
    else return
    event.preventDefault()
  }
  const share = (value: number) => `${String(value * 100)}%`
  return (
    <div
      ref={glass}
      className={className}
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      {children}
      <div
        className="light-window"
        role="slider"
        tabIndex={0}
        aria-label={t('film.table.window.spoken')}
        aria-valuemin={percent(picture.least)}
        aria-valuemax={100}
        aria-valuenow={percent(size)}
        aria-valuetext={t('film.table.place.spoken', { x: percent(x), y: percent(y), size: percent(size) })}
        aria-disabled={isStill}
        style={{ left: share(left), top: share(top), width: share(partWidth), height: share(partHeight) }}
        onKeyDown={onKeyDown}
      >
        <span className="light-corner" />
      </div>
    </div>
  )
}
