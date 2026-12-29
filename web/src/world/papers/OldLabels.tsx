import type { KeptThingsView, KeptThingsViewModel } from 'art-library-client'
import { Group } from 'three'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { ShelfWords } from '../objects/shelfWords.ts'
import { labelPaper } from '../objects/labelForm.ts'
import { CARD } from '../objects/caseForm.ts'
import { planNearView } from '../objects/ringPlan.ts'
import { useArrivedFonts } from '../useArrivedFonts.ts'
import { useNight } from '../useNight.ts'
import { fitLabel } from './fitLabel.ts'
import { noticeText } from './noticeText.ts'
import { RIP_FROM } from './tearing.ts'
import './papers.css'

/** The words come out of the paper on this part of the way of the camera, in parts of their size from near. */
const APPEARS = { from: 0.55, to: 0.95 }

interface OldLabelsProps {
  /** `null` without the 3D scene. */
  engine: Engine | null
  words: ShelfWords
  isOpen: boolean
  view: KeptThingsView
  model: KeptThingsViewModel
  screen: { width: number; height: number }
  /** The label is in front of its case, and it goes to its shelf now. */
  onHangUp: (id: string) => void
  onClose: () => void
  onGone: () => void
  announce: (text: string) => void
}

/** The words on the ring of old labels while the reader is near it: each label can go back to the bookcase, or the user throws it away in two steps. */
export function OldLabels(props: OldLabelsProps) {
  const [isThere, setIsThere] = useState(props.isOpen)
  if (props.isOpen && !isThere) setIsThere(true)
  if (!isThere) return null
  return (
    <Ring
      {...props}
      onGone={() => {
        setIsThere(false)
        props.onGone()
      }}
    />
  )
}

interface Shown {
  id: string
  name: string
  bookCount: number
  isSaved: boolean
}

/** The sizes of the papers from near, in CSS pixels. */
function sizesOf(scale: number, letters: number): readonly (readonly [string, string])[] {
  const strip = labelPaper()
  return ([['strip-width', strip.width], ['strip-height', strip.height], ['tag-width', CARD.long], ['tag-height', 2 * CARD.wide], ['letters', letters]] as const).map(([name, size]) => [`--${name}`, `${(size * scale).toFixed(2)}px`])
}

/** How much smaller the print of a long name is. The words of the page lie on the print, so the line below a chosen name has its length. */
function fitOf(engine: Engine | null, name: string): number {
  if (!engine) return 1
  const { letters } = engine.description.look.label
  return fitLabel(name, labelPaper().width, letters) / letters
}

function Ring({ engine, words, isOpen, view, model, screen, onHangUp, onClose, onGone, announce }: OldLabelsProps) {
  const { things } = view
  const [chosenId, setChosenId] = useState<string | null>(null)
  const chosen = things.find(({ id }) => id === chosenId) ?? things.at(-1) ?? null
  const isLoose = chosen !== null && view.looseId === chosen.id
  /** The label comes out of its case, so nobody can do another step with it. */
  const [leavingId, setLeavingId] = useState<string | null>(null)
  /** The server has the label, and doesn't throw one away now. */
  const isReady = chosen !== null && chosen.isSaved && view.tearingId == null && leavingId === null
  const [known, setKnown] = useState<readonly Shown[]>(things)
  /** The card keeps its words about this label while it falls with the torn case. */
  const [lost, setLost] = useState<Shown | null>(null)
  /** The label that the card in the room is about. The next label gets the card when the last one doesn't need it anymore. */
  const [askedId, setAskedId] = useState<string | null>(null)
  const told = things.find(({ id }) => id === askedId) ?? (lost?.id === askedId ? lost : null) ?? chosen ?? lost
  const isLost = isLoose || chosen === null
  if (known.map(({ id }) => id).join() !== things.map(({ id }) => id).join()) {
    setKnown(things)
    setLost(known.find(({ id }) => id === view.lastTorn?.id) ?? lost)
  }
  const isNight = useNight(engine)
  // A long name has another size with the letters of its own font.
  useArrivedFonts()

  const root = useRef<HTMLDivElement>(null)
  const tag = useRef<HTMLDivElement>(null)
  const texts = useRef(new Map<string, HTMLElement>())
  const layer = useRef<HTMLDivElement>(null)
  /** The label with the focus. In a low window, the camera goes to it. Otherwise the reader looks at the question. */
  const [seenId, setSeenId] = useState<string | null>(null)
  const latest = useRef({ isOpen, onClose, onGone, count: things.length, seenId })
  useLayoutEffect(() => {
    latest.current = { isOpen, onClose, onGone, count: things.length, seenId }
  })

  const wantedId = isOpen && leavingId === null ? (chosen?.id ?? null) : null
  useLayoutEffect(() => {
    engine?.objects.oldLabels.choose(wantedId)
  }, [engine, wantedId])
  useLayoutEffect(() => () => {
    engine?.objects.oldLabels.choose(null)
  }, [engine])
  // The words lie on the papers of the ring. The camera and the cases move them.
  useLayoutEffect(() => {
    if (!engine) return
    const { oldLabels } = engine.objects
    let isClosing = false
    // The first look also starts the way back.
    let looked: string | null = null
    let wanted = 1
    let asked: string | null = null
    const place = () => {
      const { isOpen, onClose, onGone, count, seenId } = latest.current
      // The ring has another length after a label came or went.
      const at = oldLabels.middleOf(seenId)
      const look = isOpen ? [at.x, at.y, oldLabels.bottom].join(' ') : ''
      if (look !== looked) {
        looked = look
        wanted = planNearView(oldLabels.bottom, screen, tokens['size.near-margin']).scale
        for (const [name, value] of sizesOf(wanted, engine.description.look.label.letters)) layer.current?.style.setProperty(name, value)
        engine.lookAtRing(isOpen ? at : null)
      }
      const lay = (element: HTMLElement, id: string | null) => {
        const box = oldLabels.boxOf(id)
        if (!box) return null
        const [low, high] = [engine.project(...box.low.toArray()), engine.project(...box.high.toArray())]
        const size = low.scale / wanted
        // The left upper corner of a paper that leans.
        const tall = element.offsetHeight * size
        const [left, top] = [low.x - Math.sin(box.angle) * tall, low.y - Math.cos(box.angle) * tall]
        element.style.transform = `translate(${left.toFixed(2)}px, ${top.toFixed(2)}px) rotate(${(-box.angle).toFixed(4)}rad) scale(${size.toFixed(4)})`
        element.style.opacity = Math.max(0, Math.min(1, (size - APPEARS.from) / (APPEARS.to - APPEARS.from))).toFixed(3)
        return { left, top, size, width: Math.hypot(high.x - low.x, 0) }
      }
      for (const [id, element] of texts.current) lay(element, id)
      if (tag.current) {
        const { style } = tag.current
        // The front leaf of the card covers the words until it is open.
        const hidden = lay(tag.current, null) ? 1 - oldLabels.askedShare : 1
        const path = hidden > 0 ? `inset(0 0 ${(hidden * 100).toFixed(1)}% 0)` : 'none'
        if (style.clipPath !== path) style.clipPath = path
      }
      if (oldLabels.askedId !== asked) {
        asked = oldLabels.askedId
        const id = asked
        // The motor is in the middle of a frame.
        queueMicrotask(() => { setAskedId(id) })
      }
      if (isOpen && count === 0 && oldLabels.isGone && !isClosing) {
        isClosing = true
        queueMicrotask(onClose)
      }
      if (!isOpen && !engine.rig.isNear) {
        queueMicrotask(() => {
          engine.endNearLook()
          onGone()
        })
      }
    }
    const stopWatch = oldLabels.watch(place)
    const stop = engine.addExtra('old-labels', { group: new Group(), kind: 'thing', place, dispose: () => undefined })
    return () => {
      stopWatch()
      stop()
    }
  }, [engine, screen, isOpen, seenId])
  // Without the 3D scene, the words have no way.
  useEffect(() => {
    if (!engine && !isOpen) latest.current.onGone()
  }, [engine, isOpen])

  const { lastTorn } = view
  const [lastTear] = useState(lastTorn?.number ?? 0)
  const tearNumber = lastTorn?.number ?? 0
  const say = useRef({ announce, name: lost?.name })
  useLayoutEffect(() => {
    say.current = { announce, name: lost?.name }
  })
  useEffect(() => {
    if (tearNumber === lastTear) return
    playSound('tear', { delay: engine ? RIP_FROM : 0 })
    if (say.current.name !== undefined) say.current.announce(t('ring.throw.done', { name: say.current.name }))
  }, [engine, tearNumber, lastTear])
  // Without the 3D scene, no empty ring leaves.
  const isEmpty = things.length === 0
  useEffect(() => {
    if (isEmpty && !engine) latest.current.onClose()
  }, [isEmpty, engine])

  const focusChosen = () => {
    root.current?.querySelector<HTMLElement>('.old-label[aria-pressed="true"]')?.focus({ preventScroll: true })
  }
  const count = things.length
  useEffect(() => {
    if (isOpen && !root.current?.contains(document.activeElement)) focusChosen()
  }, [isOpen, count])
  const choose = (id: string) => {
    if (view.looseId && view.looseId !== id) model.fasten()
    setChosenId(id)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      if (view.looseId) {
        model.fasten()
        focusChosen()
      } else onClose()
    } else {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
      if (!step || !chosen) return
      const index = (things.findIndex(({ id }) => id === chosen.id) + step + things.length) % things.length
      const next = things[index]
      if (next) choose(next.id)
      root.current?.querySelectorAll<HTMLElement>('.old-label')[index]?.focus({ preventScroll: true })
    }
    event.preventDefault()
    event.stopPropagation()
  }
  const onFocus = (event: FocusEvent) => {
    const { target } = event
    setSeenId(target instanceof HTMLElement ? (target.dataset['label'] ?? null) : null)
  }
  const hangUp = (id: string) => {
    playSound('label')
    const go = () => {
      onClose()
      onHangUp(id)
    }
    if (!engine) {
      go()
      return
    }
    setLeavingId(id)
    engine.objects.oldLabels.takeOut(id, () => {
      queueMicrotask(go)
    })
  }
  const notice = noticeText(view.notice, 'ring')
  return (
    <div
      ref={layer}
      className="paper old-labels"
      data-layer
      data-plain={!engine}
      data-night={isNight}
      inert={!isOpen}
      onMouseDown={(event) => {
        // A press on a word doesn't take the focus from the page. Safari gives it to nothing.
        event.preventDefault()
      }}
    >
      <div ref={root} role="dialog" aria-label={t('ring.fan.spoken')} onKeyDown={onKeyDown} onFocus={onFocus}>
        {things.map(({ id, name, bookCount }) => (
          <button
            key={id}
            ref={(element) => {
              if (element) texts.current.set(id, element)
              else texts.current.delete(id)
            }}
            type="button"
            className="old-label"
            style={{ '--fit': fitOf(engine, name) } as CSSProperties}
            data-label={id}
            aria-pressed={id === chosen?.id}
            aria-label={words.label(name, bookCount)}
            title={name}
            onPointerEnter={() => {
              engine?.objects.oldLabels.touchTag(id)
            }}
            onClick={() => {
              choose(id)
              setSeenId(null)
            }}
          >
            <span dir="auto">{name}</span>
          </button>
        ))}
        {told && (
          <div ref={tag} className="label-tag" data-empty={isEmpty} inert={told.id !== chosen?.id || leavingId !== null}>
            <strong>{words.label(told.name, told.bookCount)}</strong>
            <p aria-live="polite" data-problem={isLost || notice !== null}>
              {notice ?? (isLost ? words.isLost : words.comesBack)(told.name, told.bookCount)}
            </p>
            <div>
              {isLost ? (
                <>
                  <button type="button" className="paper-word" onClick={() => { model.tearOff(told.id) }}>
                    {t('ring.throw.tear')}
                  </button>
                  <button type="button" className="paper-word" data-quiet onClick={() => { model.fasten() }}>
                    {t('ring.throw.keep')}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="paper-word" aria-disabled={!isReady} onClick={() => { if (isReady) hangUp(told.id) }}>
                    {t('ring.hang-up')}
                  </button>
                  <button
                    type="button"
                    className="paper-word"
                    data-quiet
                    aria-disabled={!isReady}
                    onClick={() => {
                      if (!isReady) return
                      playSound('paper')
                      model.loosen(chosen.id)
                    }}
                  >
                    {t('ring.throw')}
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
