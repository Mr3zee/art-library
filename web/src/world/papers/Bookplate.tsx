import type { BookView } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type CSSProperties, type Ref } from 'react'
import { framePath, type PlatePlace } from '../books/plateShape.ts'
import type { Engine } from '../Engine.ts'
import { isMovingWithKeyboard } from '../keyboard.ts'
import type { PlatePrint } from './platePrint.ts'
import './bookplate.css'

export interface PlateHandle {
  paint: () => void
}

interface BookplateProps {
  ref?: Ref<PlateHandle>
  /** `null` without the 3D scene. */
  engine: Engine | null
  item: BookView
  print: PlatePrint
  /** The size of the paper that the plate lies on. The layer of the open item starts one width of this paper left of it. */
  page: { width: number; height: number }
  /** The place on this paper. It is `null` before the title page has its layout, see `usePlatePlace`. */
  place: PlatePlace | null
  /** CSS pixels for one unit of the paper. */
  scale: number
  pixelRatio: number
  isNight: boolean
  isInert: boolean
  /** Something covers the papers, or the item goes back, so the 3D scene must have the print. */
  isCovered: boolean
  /** The part of the paper that the open private note leaves free. */
  clipPath?: string | undefined
  /** The reader turns the plate over. Without it, the plate only shows its side. */
  onTurn?: () => void
  onTurning?: (isTurning: boolean) => void
}

/** The first picture of a shut item. The page and the private note paint before it. */
const FIRST_PAINT_MS = 180

/**
 * The bookplate on the title page of a book (P-110), and the label on the card of a film. One side says that friends see the item, and the other
 * one that it is only for the reader. A press turns it over, and the next press turns it back.
 */
export function Bookplate({ ref, engine, item, print, page, place, scale, pixelRatio, isNight, isInert, isCovered, clipPath, onTurn, onTurning }: BookplateProps) {
  const { itemId, isHidden } = item
  const { Picture } = print
  const layer = useRef<HTMLDivElement>(null)
  const sides = useRef<[HTMLElement | null, HTMLElement | null]>([null, null])
  /** The 3D scene has the print with the mark of the focus or without it. It is `null` before the first picture. */
  const paintedFocus = useRef<boolean | null>(null)
  const hasFocus = () => isMovingWithKeyboard() && layer.current?.querySelector(':focus-visible') != null

  const paint = () => {
    const [shown, hidden] = sides.current
    const { current } = layer
    if (!engine || !current || !shown || !hidden) return
    // The picture of each side is there before the plate turns, because the motion shows both.
    current.dataset['painting'] = ''
    engine.pulled.plate?.paintInk([shown, hidden], pixelRatio)
    delete current.dataset['painting']
    paintedFocus.current = hasFocus()
  }
  const latest = useRef({ paint, onTurning })
  useLayoutEffect(() => {
    latest.current = { paint, onTurning }
  })
  useImperativeHandle(ref, () => ({ paint }))
  const isThere = place !== null
  useLayoutEffect(() => {
    if (!engine || !isThere) return
    engine.pulled.plate?.attach(layer.current, (isTurning) => { latest.current.onTurning?.(isTurning) })
    return () => {
      engine.pulled.plate?.attach(null)
    }
  }, [engine, isThere])

  /** The side that is up now, or that the plate turns to. */
  const side = useRef(isHidden)
  useLayoutEffect(() => {
    if (engine && place) engine.pulled.plate?.lay(itemId, place.sheet, side.current)
  }, [engine, itemId, place])
  useLayoutEffect(() => {
    if (!engine || !place) return
    if (!engine.pulled.isShut) {
      latest.current.paint()
      return
    }
    const timer = setTimeout(() => { latest.current.paint() }, FIRST_PAINT_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [engine, place, scale, pixelRatio, isNight])
  useLayoutEffect(() => {
    // The print doesn't change while something comes over the pages, so only the mark of the focus can be old.
    if (isCovered && paintedFocus.current !== hasFocus()) latest.current.paint()
  }, [isCovered])
  useEffect(() => {
    if (side.current === isHidden) return
    side.current = isHidden
    latest.current.paint()
    engine?.pulled.plate?.turn(isHidden)
  }, [engine, isHidden])

  if (!place) return null
  const { shape, sheet } = place
  const prints = ([false, true] as const).map((isSide) => (
    <span key={String(isSide)} ref={(element) => { sides.current[Number(isSide) as 0 | 1] = element }} className="plate-side" data-up={isSide === isHidden} aria-hidden>
      <svg className="plate-frame" viewBox={`0 0 ${String(sheet.width)} ${String(sheet.height)}`}>
        <path d={framePath(sheet, 1.7, 2.2)} />
        <path className="plate-fine" d={framePath(sheet, 2.6, 2.2)} />
      </svg>
      <Picture isHidden={isSide} />
      <span className="plate-print">{isSide ? print.hidden() : print.shown()}</span>
    </span>
  ))
  const style = { '--plate-left': sheet.left, '--plate-top': sheet.top, '--plate-width': sheet.width, '--plate-height': sheet.height } as CSSProperties
  const mm = (value: number) => `calc(var(--mm) * ${String(value)})`
  // The layer has the place of the paper, because its free part counts from there.
  const paper = engine ? { left: mm(page.width), top: 0, width: mm(page.width), height: mm(page.height), ...(clipPath ? { clipPath } : {}) } : undefined
  return (
    <div ref={layer} className="plate-layer" inert={isInert} style={paper}>
      {onTurn ? (
        <button
          type="button"
          className="bookplate"
          data-shape={shape}
          aria-label={isHidden ? print.show() : print.hide()}
          style={style}
          onClick={onTurn}
        >
          {prints}
        </button>
      ) : (
        <div className="bookplate" data-shape={shape} role="img" aria-label={isHidden ? print.hiddenInCrate() : print.shownInCrate()} style={style}>
          {prints}
        </div>
      )}
    </div>
  )
}
