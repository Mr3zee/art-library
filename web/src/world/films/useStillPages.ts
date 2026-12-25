import type { BookView } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import type { Engine } from '../Engine.ts'
import type { PlateHandle } from '../papers/Bookplate.tsx'
import type { NoteHandle, NoteState } from '../papers/PrivateNote.tsx'
import { useVisibleLine } from '../papers/useVisibleLine.ts'
import { useWholeLines } from '../papers/useWholeLines.ts'
import { foldedLines, linesOfCard } from '../papers/writing.ts'
import { useNight } from '../useNight.ts'
import { tabStops, type PageHandle } from '../usePages.ts'

const REPAINT_MS = 220

interface StillPagesOptions {
  ref: Ref<PageHandle>
  engine: Engine | null
  /** The item with the lines of the card. */
  item: BookView
  hasScene: boolean
  /** Another value of it is another place or size of the card. */
  place: string
  pixelRatio: number
}

/** The work of a card that nobody can change (P-124): the picture of its text, the circle of the Tab key, and what Escape closes first. */
export function useStillPages({ ref, engine, item, hasScene, place, pixelRatio }: StillPagesOptions) {
  const root = useRef<HTMLDivElement>(null)
  const ink = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLOListElement>(null)
  /** Only the card of a film has a label for friends. */
  const label = useRef<PlateHandle>(null)
  const note = useRef<NoteHandle>(null)
  const isNight = useNight(engine)
  const lines = linesOfCard(item, false)
  const [folded, setFolded] = useState(() => foldedLines(lines))
  const [openLine, setOpenLine] = useState<string | null>(null)
  const [isNoteOut, setIsNoteOut] = useState(false)
  const [noteState, setNoteState] = useState<NoteState>('in')
  const long = useWholeLines(list, `${item.itemId} ${openLine ?? ''} ${String(folded.size)}`)
  useVisibleLine(list, '.crossed[data-open="true"]', openLine ?? '')
  const toggle = (id: string) => { setOpenLine(openLine === id ? null : id) }
  const isCovered = hasScene && noteState === 'moving'

  const paint = () => {
    if (ink.current && engine) engine.pulled.paintInk(ink.current, pixelRatio)
  }
  const latestPaint = useRef(paint)
  useLayoutEffect(() => {
    latestPaint.current = paint
  })
  useImperativeHandle(ref, () => ({
    dismiss: () => {
      if (openLine !== null) setOpenLine(null)
      else if (isNoteOut) setIsNoteOut(false)
      else return false
      return true
    },
    paint: () => {
      paint()
      label.current?.paint()
      note.current?.paint()
    },
  }))
  useLayoutEffect(() => {
    const { current } = ink
    if (!current || !hasScene) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const repaint = () => {
      clearTimeout(timer)
      timer = setTimeout(() => { latestPaint.current() }, REPAINT_MS)
    }
    latestPaint.current()
    current.addEventListener('scroll', repaint, true)
    return () => {
      clearTimeout(timer)
      current.removeEventListener('scroll', repaint, true)
    }
  }, [item, hasScene, place, pixelRatio, isNight, long.isAbove, long.isBelow, noteState, openLine, folded])
  useLayoutEffect(() => {
    engine?.pulled.setLayer(root.current)
    return () => { engine?.pulled.setLayer(null) }
  }, [engine])
  useLayoutEffect(() => {
    if (isCovered) latestPaint.current()
    engine?.pulled.setCovered(isCovered, false)
  }, [engine, isCovered])
  useEffect(() => {
    card.current?.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const stops = tabStops().filter((stop) => getComputedStyle(stop).visibility !== 'hidden')
      const current = stops.findIndex((stop) => stop === document.activeElement)
      stops.at((current < 0 ? 0 : current + (event.shiftKey ? -1 : 1)) % stops.length)?.focus({ preventScroll: true })
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => { window.removeEventListener('keydown', onKeyDown) }
  }, [])
  return { refs: { root, ink, card, list, label, note }, isNight, lines, folded, setFolded, openLine, isNoteOut, setIsNoteOut, noteState, setNoteState, long, toggle, isCovered, paint }
}
