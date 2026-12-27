import type { BookView, OpenSeriesViewModel, SeasonRowView } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type Ref } from 'react'
import { playSound } from '../../sound/player.ts'
import { formats, say, t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import { dateText } from '../books/text.ts'
import { useArrivedFonts } from '../useArrivedFonts.ts'
import { filmStatus } from './filmText.ts'
import { StripPicture } from './paintStrip.ts'
import type { StripPrint } from './stripPunch.ts'
import type { SeriesPlan } from './seriesPlan.ts'
import { DIAL, partsOfRow, planStrip, ringsOf, rowPlace, STRAP_END, STRIP_PLACE } from './stripPlan.ts'

interface SeriesStripProps {
  ref: Ref<HTMLDivElement>
  engine: Engine | null
  series: BookView
  print: StripPrint
  rows: readonly SeasonRowView[]
  plan: SeriesPlan
  current: number
  isReady: boolean
  isInert: boolean
  isClosing: boolean
  isBesideCard: boolean
  canTitle: string
  /** `null` for a series that nobody can change. */
  model: OpenSeriesViewModel | null
  onRow: (index: number) => void
  onOpenCan: () => void
  onHead: () => void
  onStrap: () => void
  /** The reader takes the offer after the last punch. The card of the season comes, and the reader writes there. */
  onFinish: (index: number) => void
  onClose: () => void
}

/** The buttons over the strip, the can, and the case. The strip of the 3D scene has the texts; without the scene, a picture of the strip is below them. */
export function SeriesStrip({ ref, engine, series, print, rows, plan, current, isReady, isInert, isClosing, isBesideCard, canTitle, model, onRow, onOpenCan, onHead, onStrap, onFinish, onClose }: SeriesStripProps) {
  const layer = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const { scale, strip: place, can } = plan
  const strip = planStrip(place.width / scale - STRIP_PLACE.sides, print.seasons.map(({ label }) => label))
  const table = engine?.pulled.series
  useLayoutEffect(() => {
    if (!table) return
    table.attach(layer.current)
    return () => { table.attach(null) }
  }, [table])
  useEffect(() => {
    const { current: element } = list
    if (!table || !element) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      table.run(event.deltaMode === 1 ? event.deltaY * 24 : event.deltaY)
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => { element.removeEventListener('wheel', onWheel) }
  }, [table])
  const { head: plainHead, body: plainBody } = usePlainPicture(!engine, print, strip.width, scale)
  useEffect(() => {
    if (!table) list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [table, current])
  const status = filmStatus(series)
  const statusWords = status ? t('film.card.on-leader.spoken', { status }) : t('film.card.no-status.spoken')
  /** The arrow keys go through the rows, and the strip follows them. */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    const row = event.target instanceof Element ? event.target.closest('li') : null
    if (!step || !row || event.target instanceof HTMLInputElement) return
    event.preventDefault()
    const next = step === 1 ? row.nextElementSibling : row.previousElementSibling
    next?.querySelector<HTMLElement>('.strip-row')?.focus({ preventScroll: true })
  }
  const canWords = canTitle ? t('series.can.open.spoken', { season: canTitle }) : t('series.card.open.spoken', { title: series.title })
  const px = (value: number) => value * scale
  const style = {
    left: place.left + px(STRIP_PLACE.left), top: plan.hinge.top + px(STRIP_PLACE.top), width: px(strip.width), height: px(strip.height),
  } satisfies CSSProperties
  return (
    <div
      ref={ref}
      className="page series-page"
      role="dialog"
      aria-label={t('series.case.spoken', { title: series.title, status: status || t('film.card.no-status.spoken') })}
      data-ready={isReady}
      data-plain={!engine}
    >
      <div ref={layer} className="strip" style={style} inert={isInert && !isBesideCard}>
        {!engine && <canvas ref={plainHead} className="strip-picture" aria-hidden />}
        <button type="button" className="strip-head" tabIndex={isInert ? -1 : 0} aria-label={t('series.card.open.spoken', { title: series.title })} style={{ height: px(strip.head) }} onClick={onHead} />
        <div className="strip-view" style={{ top: px(strip.head), height: px(strip.viewHeight) }}>
          <ol ref={list} className="strip-rows" aria-label={t('series.strip.spoken')} style={{ height: px(strip.rowsHeight) }} onKeyDown={onKeyDown}>
            {!engine && <canvas ref={plainBody} className="strip-picture" aria-hidden />}
            {rows.map((row, index) => {
              const at = rowPlace(strip, index)
              const parts = partsOfRow(at, strip)
              return (
                <li key={row.number} style={{ left: px(at.left), top: px(at.top), width: px(at.width), height: px(at.height) }} onFocus={() => { table?.reveal(index) }}>
                  <button type="button" className="strip-row" tabIndex={isInert ? -1 : 0} aria-current={index === current} aria-label={describeRow(row)} onClick={() => { onRow(index) }} />
                  <div role="group" aria-label={t('series.episodes.spoken', { season: say(row.title) })} className="strip-rings" style={{ left: px(parts.rings.left), top: px(parts.rings.top), width: px(parts.rings.width), height: px(parts.rings.height) }}>
                    {model && (row.rings.hasDial
                      ? <Dial row={row} model={model} scale={scale} height={parts.rings.height} isInert={isInert} />
                      : <Rings row={row} model={model} scale={scale} area={parts.rings} isSingle={strip.isSingle} isInert={isInert} />)}
                  </div>
                  {model && row.offersFinish && !row.hasLine && (
                    <button type="button" className="strip-offer" tabIndex={isInert ? -1 : 0} aria-label={t('series.finished-today.spoken', { season: say(row.title) })} style={{ left: px(parts.date.x) - 2, top: px(parts.date.y - 6), width: px(parts.date.width), height: px(12) }} onClick={() => { onFinish(index) }} />
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      </div>
      <button
        type="button"
        className="series-strap"
        aria-haspopup="dialog"
        inert={isInert}
        aria-label={statusWords}
        style={{ left: Math.max(0, place.left - px(STRAP_END.out)), top: plan.hinge.top + px(STRAP_END.top - STRAP_END.height), width: px(STRAP_END.out + STRIP_PLACE.left + 6), height: px(2 * STRAP_END.height) }}
        onClick={onStrap}
      />
      <button type="button" className="series-can" inert={isInert} aria-label={canWords} style={{ left: can.x - can.radius, top: can.y - can.radius, width: 2 * can.radius, height: 2 * can.radius }} onClick={onOpenCan}>
        {!engine && canWords}
      </button>
      <button type="button" className="page-back" inert={isClosing} onClick={onClose}>{t('page.put-back')}</button>
    </div>
  )
}

/** What a screen reader says about a row. */
function describeRow({ title, name, counter, latestDate, hasLine, state, rating, hasReview }: SeasonRowView): string {
  const last = state === 'IN_PROGRESS' ? t('film.status.in-progress') : hasLine ? (latestDate ? t('series.row.seen.spoken', { date: dateText(latestDate) }) : t('film.status.finished')) : t('film.status.not-started')
  return formats().list([name ? t('series.season.named.spoken', { season: say(title), name }) : say(title), say(counter) ?? '', last, rating ? t('film.rating.spoken', { rating: rating.text }) : '', hasReview ? t('series.row.review.spoken') : ''].filter(Boolean))
}

interface EpisodesProps { row: SeasonRowView; model: OpenSeriesViewModel; scale: number; isInert: boolean }

/** One button for each ring. The Tab key reaches the next one, and the arrow keys go to the other ones. */
export function Rings({ row: { number, rings: { count, seen } }, model, scale, area, isSingle, isInert }: EpisodesProps & { area: { width: number; height: number }; isSingle: boolean }) {
  const { pitch, rings } = ringsOf(area, Math.max(count ?? 0, count === null || count === undefined ? seen + 1 : 0), isSingle)
  const stop = Math.min(seen, rings.length - 1)
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = step === 1 ? event.currentTarget.nextElementSibling : event.currentTarget.previousElementSibling
    if (next instanceof HTMLElement) next.focus({ preventScroll: true })
  }
  return rings.map(({ x, y }, index) => {
    const episode = index + 1
    return (
      <button
        key={episode}
        type="button"
        className="strip-ring"
        tabIndex={index === stop && !isInert ? 0 : -1}
        aria-pressed={episode <= seen}
        aria-label={episode === seen ? t('series.episode.last.spoken', { number: formats().number(episode) }) : t('series.episode.spoken', { number: formats().number(episode) })}
        // An earlier hole does nothing, because the reader sees the episodes in their order.
        aria-disabled={episode < seen}
        style={{ left: (x - pitch / 2) * scale, top: (y - pitch / 2) * scale, width: pitch * scale, height: pitch * scale }}
        onKeyDown={onKeyDown}
        onClick={() => {
          if (episode < seen) return
          playSound(episode === seen ? 'paper' : 'punch')
          model.pressEpisode(number, episode)
        }}
      />
    )
  })
}

/** The dial of a long season. A press punches one episode, the arrow keys turn it, and the reader can type the number. */
export function Dial({ row: { number, title, counter, rings: { count, seen } }, model, scale, height, isInert }: EpisodesProps & { height: number }) {
  const [typed, setTyped] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const isTyping = typed !== null
  useEffect(() => { if (isTyping) field.current?.select() }, [isTyping])
  const turn = (episodes: number) => {
    const next = Math.max(0, count === null || count === undefined ? episodes : Math.min(count, episodes))
    if (next === seen) return
    playSound(next > seen ? 'punch' : 'paper')
    model.setEpisodes(number, next)
  }
  const save = () => {
    const value = Number(typed)
    if (typed?.trim() && Number.isInteger(value)) turn(value)
    setTyped(null)
  }
  const KEYS: Record<string, number> = { ArrowRight: seen + 1, ArrowLeft: seen - 1, PageUp: seen + 10, PageDown: seen - 10, Home: 0, ...(count ? { End: count } : {}) }
  const box = (left: number, width: number): CSSProperties => ({ left: left * scale, top: (height / 2 - DIAL.radius) * scale, width: width * scale, height: 2 * DIAL.radius * scale })
  return (
    <>
      <button
        type="button"
        role="slider"
        className="strip-dial"
        tabIndex={isInert ? -1 : 0}
        aria-label={t('series.dial.spoken', { season: say(title) })}
        aria-valuemin={0}
        aria-valuemax={count ?? undefined}
        aria-valuenow={seen}
        aria-valuetext={say(counter) ?? undefined}
        style={box(DIAL.middle - DIAL.radius, 2 * DIAL.radius)}
        onKeyDown={(event) => {
          const next = KEYS[event.key]
          if (next === undefined) return
          event.preventDefault()
          turn(next)
        }}
        onClick={() => { turn(seen + 1) }}
      />
      {typed === null ? (
        <button type="button" className="strip-counter" tabIndex={isInert ? -1 : 0} aria-label={t('series.counter.spoken', { season: say(title) })} style={box(DIAL.middle + DIAL.radius + 3, 44)} onClick={() => { setTyped(String(seen)) }} />
      ) : (
        <input
          ref={field}
          className="strip-number"
          inputMode="numeric"
          aria-label={t('series.counter.spoken', { season: say(title) })}
          value={typed}
          style={box(DIAL.middle + DIAL.radius + 3, 44)}
          onChange={({ target }) => { setTyped(target.value.replace(/\D/g, '').slice(0, 5)) }}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === 'Enter') save()
            else if (event.key === 'Escape') {
              event.stopPropagation()
              setTyped(null)
            }
          }}
        />
      )}
    </>
  )
}

/** The strip without the 3D scene shows the same picture. The part with the rows scrolls with its buttons. */
function usePlainPicture(isUsed: boolean, print: StripPrint, width: number, scale: number) {
  const head = useRef<HTMLCanvasElement>(null)
  const body = useRef<HTMLCanvasElement>(null)
  const arrivedFonts = useArrivedFonts()
  useLayoutEffect(() => {
    if (!isUsed) return
    const strip = planStrip(width, print.seasons.map(({ label }) => label))
    const picture = new StripPicture(strip, scale, Math.min(2, window.devicePixelRatio))
    picture.paint(print)
    const { canvas: from } = picture
    const cut = Math.round((from.height * strip.head) / (strip.head + strip.rowsHeight))
    for (const [target, top, height] of [[head.current, 0, cut], [body.current, cut, from.height - cut]] as const) {
      if (!target) continue
      target.width = from.width
      target.height = height
      target.getContext('2d')?.drawImage(from, 0, top, from.width, height, 0, 0, from.width, height)
    }
    picture.dispose()
  }, [isUsed, print, width, scale, arrivedFonts])
  return { head, body }
}
