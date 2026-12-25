import type { BookView } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type CSSProperties, type Ref } from 'react'
import { t } from '../../texts/texts.ts'
import { framePath, type PlatePlace } from '../books/plateShape.ts'
import type { pagesOf } from '../books/spread.ts'
import type { Engine } from '../Engine.ts'
import './bookplate.css'

export interface PlateHandle {
  paint: () => void
}

interface BookplateProps {
  ref?: Ref<PlateHandle>
  /** `null` without the 3D scene. */
  engine: Engine | null
  book: BookView
  pages: ReturnType<typeof pagesOf>
  /** See `usePlatePlace`. It is `null` before the title page has its layout. */
  place: PlatePlace | null
  /** CSS pixels for one millimeter of the book. */
  scale: number
  pixelRatio: number
  isNight: boolean
  isInert: boolean
  /** Something covers the pages, or the book goes back, so the 3D scene must have the print. */
  isCovered: boolean
  /** The part of the title page that the open private note leaves free. */
  clipPath?: string | undefined
  /** The reader turns the plate over. Without it, the plate only shows its side. */
  onTurn?: () => void
  onTurning?: (isTurning: boolean) => void
}

/** The first picture of a shut book. The page and the private note paint before it. */
const FIRST_PAINT_MS = 180

/**
 * The bookplate on the title page (P-110). One side says that friends see the book, and the other one that it is only for the reader. A press
 * turns it over, and the next press turns it back.
 */
export function Bookplate({ ref, engine, book, pages, place, scale, pixelRatio, isNight, isInert, isCovered, clipPath, onTurn, onTurning }: BookplateProps) {
  const { itemId, isHidden } = book
  const layer = useRef<HTMLDivElement>(null)
  const sides = useRef<[HTMLElement | null, HTMLElement | null]>([null, null])
  /** The 3D scene has the print with the mark of the focus or without it. It is `null` before the first picture. */
  const paintedFocus = useRef<boolean | null>(null)
  const hasFocus = () => layer.current?.querySelector(':focus-visible') != null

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
      <PlatePicture isHidden={isSide} />
      <span className="plate-print">{t(isSide ? 'bookplate.hidden' : 'bookplate.shown')}</span>
    </span>
  ))
  const style = { '--plate-left': sheet.left, '--plate-top': sheet.top, '--plate-width': sheet.width, '--plate-height': sheet.height } as CSSProperties
  const mm = (value: number) => `calc(var(--mm) * ${String(value)})`
  // The layer has the place of the title page, because the free part of the page counts from there.
  const titlePage = engine ? { left: mm(pages.width), top: 0, width: mm(pages.width), height: mm(pages.height), ...(clipPath ? { clipPath } : {}) } : undefined
  return (
    <div ref={layer} className="plate-layer" inert={isInert} style={titlePage}>
      {onTurn ? (
        <button
          type="button"
          className="bookplate"
          data-shape={shape}
          aria-label={t(isHidden ? 'bookplate.show.spoken' : 'bookplate.hide.spoken')}
          style={style}
          onClick={onTurn}
        >
          {prints}
        </button>
      ) : (
        <div className="bookplate" data-shape={shape} role="img" aria-label={t(isHidden ? 'bookplate.hidden.crated.spoken' : 'bookplate.shown.crated.spoken')} style={style}>
          {prints}
        </div>
      )}
    </div>
  )
}

const RAYS = Array.from({ length: 13 }, (_, index) => {
  const angle = (Math.PI * (index + 0.5)) / 13
  const [x, y] = [Math.cos(angle), Math.sin(angle)]
  const [near, far] = [index % 2 === 0 ? 9.4 : 10.4, index % 2 === 0 ? 15.4 : 13.4]
  return `M${(20 + x * near).toFixed(2)} ${(15.5 - y * near).toFixed(2)} L${(20 + x * far * 1.2).toFixed(2)} ${(15.5 - y * far).toFixed(2)}`
}).join(' ')
/** The dark behind the shut book. */
const HATCH = Array.from({ length: 12 }, (_, index) => {
  const y = 2 + index * 2
  const half = 17 * Math.sqrt(Math.max(0, 1 - ((y - 13) / 13.5) ** 2))
  const beside = y > 4 && y < 23.5 ? 9.2 : 0
  return beside ? `M${(20 - half).toFixed(2)} ${String(y)} H${String(20 - beside)} M${String(20 + beside)} ${String(y)} H${(20 + half).toFixed(2)}` : `M${(20 - half).toFixed(2)} ${String(y)} H${(20 + half).toFixed(2)}`
}).join(' ')

/** An open book in the light for friends, or a shut one with a clasp in the dark. The painter of the page knows circles and paths, see `inkPainter.ts`. */
function PlatePicture({ isHidden }: { isHidden: boolean }) {
  return (
    <svg className="plate-picture" viewBox="0 0 40 26">
      {isHidden ? (
        <>
          <path className="plate-fine" d={HATCH} />
          <path d="M14 5 H27.5 V19.5 H14 C11.6 19.5 11.6 22.6 14 22.6 H27.5 V19.5" />
          <path d="M14 5 C12.6 5 12.2 6 12.2 7 V21" />
          <path className="plate-fine" d="M16.4 5 V19.5 M14 21 H27.5" />
          <path d="M29 10 H23.4 V14.4 H29 Z" />
          <circle cx="25.4" cy="12.2" r="0.6" />
        </>
      ) : (
        <>
          <path className="plate-fine" d={RAYS} />
          <path d="M20 12.4 C17.4 9.8 13.4 9.4 9.6 10.4 V22.4 C13.4 21.4 17.4 21.8 20 24.4 C22.6 21.8 26.6 21.4 30.4 22.4 V10.4 C26.6 9.4 22.6 9.8 20 12.4 V24.4" />
          <path className="plate-fine" d="M12 13.2 C14.2 12.8 16.2 13.1 17.8 14.1 M12 16 C14.2 15.6 16.2 15.9 17.8 16.9 M12 18.8 C14.2 18.4 16.2 18.7 17.8 19.7" />
          <path className="plate-fine" d="M28 13.2 C25.8 12.8 23.8 13.1 22.2 14.1 M28 16 C25.8 15.6 23.8 15.9 22.2 16.9 M28 18.8 C25.8 18.4 23.8 18.7 22.2 19.7" />
        </>
      )}
    </svg>
  )
}
