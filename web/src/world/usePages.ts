import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { flushSync } from 'react-dom'
import type { Engine } from './Engine.ts'
import type { CardModel, CardState } from './papers/cardKind.ts'
import type { NoteHandle, NoteState } from './papers/PrivateNote.tsx'
import { NO_RUBBER } from './papers/RubberTool.ts'
import type { StampFoot } from './papers/StampTool.ts'
import { useRatingStamp } from './papers/useRatingStamp.ts'
import { useNight } from './useNight.ts'

/** The picture of the text waits until the reader stops to write. */
const REPAINT_MS = 220
/** A thing has its look a moment after the start of its animation. */
const STARTED_MS = 34
/** The first picture of a shut book. The cover needs at least 400 ms before it opens. */
const FIRST_PAINT_MS = 60

/** What the room can ask from the open item. */
export interface PageHandle {
  /**
   * Closes the innermost thing in the item: the ribbon card, the stamps, the crossed-out line, or the line or the private
   * note that the user writes.
   *
   * @param isKey the Escape key. A press beside it keeps the line for the next time.
   * @returns `false` when there was nothing to close
   */
  dismiss: (isKey: boolean) => boolean
  /** Draws the picture of the text now, before the item moves. */
  paint: () => void
}

/** What the Tab key reaches. */
const FOCUSABLE = ['[tabindex="0"]', 'a[href]', ...['button', 'input', 'select', 'textarea', '[contenteditable]'].map((each) => `${each}:not(:disabled, [tabindex="-1"])`)].join()

/** The elements that the Tab key goes through while an item is open: its pages, its papers, and the slip. */
export function tabStops(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('.page, .paper')]
    .flatMap((layer) => [...layer.querySelectorAll<HTMLElement>(FOCUSABLE)])
    .filter((stop) => !stop.closest('[inert], [hidden]'))
}

interface PagesOptions {
  ref: Ref<PageHandle>
  engine: Engine | null
  card: CardState
  model: CardModel
  /** The place of the pages on the window, or `null` when there is no 3D scene. */
  spread: { x: number; y: number; scale: number } | null
  pixelRatio: number
  isReading: boolean
  isClosing: boolean
  /** An own part of the kind moves over the pages, for example the bookplate or the label. The status card waits for it. */
  isPartMoving?: boolean
  /** The reader asked for the status before the pages were there, so the status card comes with them. */
  startsChoosing?: boolean
  /** Draws the picture of this part, when the room asks for the pictures of all pages. */
  paintPart?: () => void
}

/**
 * The work of the pages of an open item, for each kind: the picture of their text for the 3D scene, the stamp and the rubber on them, the circle
 * of the Tab key, and what Escape closes first.
 */
export function usePages({ ref, engine, card: view, model, spread, pixelRatio, isReading, isClosing, isPartMoving = false, startsChoosing = false, paintPart }: PagesOptions) {
  const ink = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const ribbon = useRef<HTMLButtonElement>(null)
  const note = useRef<NoteHandle>(null)
  const hasScene = spread !== null
  const isPainted = useRef(false)
  /** The title page comes one frame after the card: the first layout of both is too much for one frame of a slow computer. */
  const [isWhole, setIsWhole] = useState(() => !hasScene || !engine?.pulled.isShut)
  const isNight = useNight(engine)
  const [isChoosing, setIsChoosing] = useState(startsChoosing)
  const [isStamping, setIsStamping] = useState(false)
  const [isRefused, setIsRefused] = useState(false)
  /** The ribbon card or the stamp is over the pages, so the 3D scene must have the text. */
  const [isCardThere, setIsCardThere] = useState(false)
  const [isStampBusy, setIsStampBusy] = useState(false)
  const [rubber, setRubber] = useState(NO_RUBBER)
  /** The crossed-out line that shows its complete text. */
  const [openLine, setOpenLine] = useState<string | null>(null)
  const [noteState, setNoteState] = useState<NoteState>('in')
  // The status card comes when the note is back in its pocket, and all parts lie on their pages.
  const canChoose = isChoosing && (isReading || !hasScene) && noteState === 'in' && !isPartMoving
  if (canChoose && !isCardThere) setIsCardThere(true)
  const isCovered = hasScene && (isCardThere || isStampBusy || rubber.isBusy || noteState === 'moving')
  const isNoteCovered = hasScene && rubber.isBusy && !rubber.holdsPad
  const { entry, notesDraft, statusDraft } = view
  const isWriting = !!entry && !entry.isSaving
  const isWritingNote = !!notesDraft && !notesDraft.isSaving

  const paint = () => {
    if (!ink.current || !engine) return
    engine.pulled.paintInk(ink.current, pixelRatio)
    isPainted.current = true
  }
  const closeCard = () => {
    setIsChoosing(false)
  }
  const closeLine = () => {
    if (openLine === null) return
    setOpenLine(null)
    model.leaveLine()
  }
  // The book is active again only after the render that closes the card.
  const wasChoosing = useRef(false)
  useEffect(() => {
    if (wasChoosing.current && !isChoosing) ribbon.current?.focus({ preventScroll: true })
    wasChoosing.current = isChoosing
  }, [isChoosing])
  useImperativeHandle(ref, () => ({
    dismiss: (isKey) => {
      if (isChoosing) {
        if (statusDraft && isKey) model.cancelStatus()
        else closeCard()
      } else if (isStamping) setIsStamping(false)
      else if (isKey && view.rubbingId) model.leaveLine()
      else if (isKey && openLine !== null) closeLine()
      else if (isWritingNote && (!isKey || !isWriting || document.activeElement?.closest('.note-layer'))) note.current?.putBack()
      else if (isWriting && isKey) model.cancelEntry()
      else return false
      return true
    },
    paint: () => {
      paint()
      paintPart?.()
      note.current?.paint()
    },
  }))

  // An open book needs the first picture before the first frame. A shut one gets it from the effect below: the page itself is work enough for a frame.
  const scale = spread?.scale ?? 0
  const spreadX = spread?.x ?? 0
  const spreadY = spread?.y ?? 0
  const latestPaint = useRef(paint)
  const latestPrint = useRef<() => void>(() => undefined)
  useLayoutEffect(() => {
    latestPaint.current = paint
    if (hasScene && isWhole && !isPainted.current && !engine?.pulled.isShut) paint()
  })
  useEffect(() => {
    if (isWhole) return
    const request = requestAnimationFrame(() => {
      setIsWhole(true)
    })
    return () => {
      cancelAnimationFrame(request)
    }
  }, [isWhole])
  useEffect(() => {
    const { current } = ink
    if (!hasScene || !isWhole || !current) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const repaint = ({ type }: { type?: string } = {}) => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        latestPaint.current()
      }, !isCovered ? REPAINT_MS : type === 'animationstart' ? STARTED_MS : 0)
    }
    if (isPainted.current || !engine?.pulled.isShut) repaint()
    else timer = setTimeout(() => { latestPaint.current() }, FIRST_PAINT_MS)
    const observer = new MutationObserver(() => {
      repaint()
    })
    observer.observe(current, { subtree: true, childList: true, characterData: true, attributes: true })
    // A field changes its value without a change of the elements.
    for (const name of ['input', 'scroll', 'animationstart', 'animationend', 'transitionend']) current.addEventListener(name, repaint, true)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
      for (const name of ['input', 'scroll', 'animationstart', 'animationend', 'transitionend']) current.removeEventListener(name, repaint, true)
    }
  }, [engine, scale, spreadX, spreadY, pixelRatio, hasScene, isWhole, isCovered, isNight])

  useEffect(() => {
    const stamps = engine ? [engine.stamp, engine.wordStamp] : []
    for (const each of stamps) each.listen(() => { setIsStampBusy(stamps.some(({ isBusy }) => isBusy)) }, () => { latestPrint.current() })
    engine?.rubber.listen(setRubber)
    return () => {
      for (const each of stamps) each.listen(() => undefined, () => undefined)
      engine?.rubber.listen(() => undefined)
      engine?.rubber.withdraw()
    }
  }, [engine])
  useLayoutEffect(() => {
    engine?.pulled.setLayer(root.current)
    return () => {
      engine?.pulled.setLayer(null)
    }
  }, [engine])
  // The rubber goes away before the book moves.
  useLayoutEffect(() => {
    if (isClosing) engine?.rubber.withdraw()
  }, [engine, isClosing])
  // The engine changes from the elements to their picture in one frame, so the picture must be ready.
  useLayoutEffect(() => {
    if (isCovered) latestPaint.current()
    engine?.pulled.setCovered(isCovered, isNoteCovered)
  }, [engine, isCovered, isNoteCovered])

  useEffect(() => {
    card.current?.focus({ preventScroll: true })
    // The focus stays in the book. The listener is on the window, because a click can remove the focus.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const stops = tabStops()
      const current = stops.findIndex((stop) => stop === document.activeElement)
      const next = current < 0 ? 0 : current + (event.shiftKey ? -1 : 1)
      stops.at(next % stops.length)?.focus({ preventScroll: true })
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const stamp = (foot: StampFoot) => (element: HTMLElement) => {
    const { left, top, width, height } = element.getBoundingClientRect()
    const tool = foot === 'rating' ? engine?.stamp : engine?.wordStamp
    return tool?.press(left + width / 2, top + height / 2, scale) ?? false
  }
  const ratingStamp = useRatingStamp({
    engine: hasScene ? engine : null,
    model,
    entry: isWriting ? entry : null,
    onPress: (whole) => {
      const number = ink.current?.querySelectorAll<HTMLElement>('.entry .page-rating button')[whole - 1]
      return number ? stamp('rating')(number) : false
    },
  })
  useLayoutEffect(() => {
    // The print and its picture come in the frame in which the foot is on the paper. A timer comes too late on a slow computer.
    latestPrint.current = () => {
      flushSync(() => { ratingStamp.landed() })
      latestPaint.current()
    }
  })
  return {
    refs: { ink, root, card, ribbon, note },
    hasScene, isWhole, isNight, scale, paint,
    isWriting, isWritingNote,
    /** The status card is open, or it waits for the private note. */
    isChoosing, setIsChoosing, canChoose, closeCard, setIsCardThere,
    /** The other stamps of the item are open. */
    isStamping, setIsStamping,
    isRefused, setIsRefused,
    isStampBusy, rubber, isCovered,
    openLine, setOpenLine, closeLine,
    noteState, setNoteState,
    stamp, ratingStamp,
  }
}
