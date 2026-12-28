import type { LabelDraftView, ShelvesView, ShelvesViewModel } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react'
import { CylinderGeometry, Group, MathUtils, Mesh } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { say, t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { ShelfWords } from '../objects/shelfWords.ts'
import type { Materials } from '../materials/materials.ts'
import { labelPaper, labelSize } from '../objects/labelForm.ts'
import { SheetCrop } from '../objects/paperSheet.ts'
import { at } from '../objects/parts.ts'
import { addKnot, STRING_MM } from '../objects/ringForm.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import type { LabelLook } from '../rooms/RoomDescription.ts'
import { SOLID } from '../solidMarks.ts'
import { describeMove } from '../useLabels.ts'
import { useArrivedFonts } from '../useArrivedFonts.ts'
import { fitLabel } from './fitLabel.ts'
import { PaperLayer, type PaperParts } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import { fromWall } from './route.ts'
import { createPaperSheet } from './Sheet3D.ts'
import { Targets } from './Targets.tsx'
import { LABEL_Z } from '../depths.ts'

const TAG = { gap: tokens['size.tag-gap'], height: tokens['size.tag-height'], short: tokens['size.tag-short'], inset: tokens['size.tag-inset'] }
const MARGIN = tokens['size.near-margin']

/** One label in front of the reader, until it is back on its shelf. */
interface Session {
  key: number
  /** `null` for a new shelf. */
  shelfId: string | null
  /** The shelves at the start, to find the new one. */
  known: ReadonlySet<string>
  isOpen: boolean
  draft: LabelDraftView
}

interface LabelEditorProps {
  engine: Engine | null
  words: ShelfWords
  shelves: ShelvesView
  model: ShelvesViewModel
  screen: { width: number; height: number }
  /** The reader is at the front desk, or left. The labels go back, and the text stays in the view model. */
  isAway: boolean
  /** The label is back, or its shelf is gone. */
  onClosed: (item: string) => void
  /** The number of the labels in front of the reader. */
  onCount: (count: number) => void
  announce: (text: string) => void
}

/** The labels that the user types on: a holder comes from its shelf to the reader and goes back with its new name. */
export function LabelEditor({ engine, words, shelves, model, screen, isAway, onClosed, onCount, announce }: LabelEditorProps) {
  const [sessions, setSessions] = useState<readonly Session[]>([])
  const [lastDraft, setLastDraft] = useState<LabelDraftView | null>(null)
  const all = shelves.draft ?? null
  // A text of the last session waits until its shelf is there again.
  const isKnown = all === null || all.shelfId == null || shelves.labels.some(({ shelfId }) => shelfId === all.shelfId)
  const draft = isAway || !isKnown ? null : all
  if (draft !== lastDraft) {
    setLastDraft(draft)
    setSessions((all) => follow(all, draft, shelves))
  }
  const away = sessions.flatMap((session) => shelfOf(session, shelves) ?? [])
  useLayoutEffect(() => {
    engine?.objects.labels.hide(away)
  })
  const { length } = sessions
  useLayoutEffect(() => {
    onCount(length)
  }, [length, onCount])
  // The words of a label leave the page at once, and the canvas would show the name on the wall only one frame later.
  const shown = useRef(0)
  useLayoutEffect(() => {
    if (length < shown.current) engine?.draw()
    shown.current = length
  }, [engine, length])
  return sessions.map((session) => (
    <Label
      key={session.key}
      engine={engine}
      words={words}
      session={session}
      shelves={shelves}
      model={model}
      screen={screen}
      onClosed={onClosed}
      announce={announce}
      onGone={() => {
        setSessions((all) => all.filter(({ key }) => key !== session.key))
      }}
    />
  ))
}

function follow(sessions: readonly Session[], draft: LabelDraftView | null, shelves: ShelvesView): readonly Session[] {
  const shelfId = draft?.shelfId ?? null
  const isSame = (session: Session) => session.isOpen && (session.shelfId === shelfId || (session.shelfId === null && shelfId !== null && !session.known.has(shelfId)))
  const next = sessions.map((session) => (draft && isSame(session) ? { ...session, draft } : session.isOpen ? { ...session, isOpen: false } : session))
  if (!draft || next.some(({ isOpen }) => isOpen)) return next
  const key = Math.max(0, ...sessions.map((session) => session.key)) + 1
  return [...next, { key, shelfId, known: new Set(shelves.labels.map((label) => label.shelfId)), isOpen: true, draft }]
}

/** The shelf of the label now, or `null` while a new one isn't there. */
function shelfOf({ shelfId, known }: Session, { labels }: ShelvesView): string | null {
  return shelfId ?? labels.find((label) => !known.has(label.shelfId))?.shelfId ?? null
}

interface LabelProps extends Omit<LabelEditorProps, 'isAway' | 'onCount'> {
  session: Session
  onGone: () => void
}

function Label({ engine, words, session, shelves, model, screen, onClosed, announce, onGone }: LabelProps) {
  const { isOpen, draft } = session
  const isNew = session.shelfId === null
  const shelfId = shelfOf(session, shelves)
  const index = shelves.labels.findIndex((each) => each.shelfId === shelfId)
  const label = shelves.labels[index]
  const [isChoosing, setIsChoosing] = useState(false)
  // The books are gone before the paper is, and its question must not change on the way.
  const [bookCount, setBookCount] = useState(label?.bookCount ?? 0)
  if (isOpen && label && label.bookCount !== bookCount) setBookCount(label.bookCount)
  const [showsReason, setShowsReason] = useState(false)
  /** The reader took the shelf away. The server can still refuse it. */
  const [isRemoved, setIsRemoved] = useState(false)
  const [hasCome, setHasCome] = useState(false)
  /** The label of a shelf with books goes to the ring. */
  const isForRing = !label && isRemoved && bookCount > 0
  const [isRingReady, setIsRingReady] = useState(false)
  // Its next home is another one than its shelf. In the middle of its way, the label would jump, so it comes to the reader first.
  const isHere = isOpen || (isRemoved && !hasCome) || (isForRing && !isRingReady && engine !== null)
  const isToRing = !isHere && isForRing

  const holder = labelSize()
  const paper = labelPaper()
  const width = Math.min(tokens['size.near-label'], screen.width - 2 * MARGIN)
  const unit = width / holder.width
  const holderPx = holder.height * unit
  const tag = isNew ? TAG.short : TAG.height
  const height = holderPx + TAG.gap + tag
  // The label comes to the reader near its shelf, and all of it is in the window.
  const [start] = useState(() => placeOf(engine, shelfId))
  const clamp = (value: number, size: number, all: number) => Math.max(MARGIN, Math.min(all - size - MARGIN, value))
  const rect: Rect = { left: clamp((start?.x ?? screen.width / 2) - width / 2, width, screen.width), top: clamp((start?.y ?? screen.height * 0.3) - holderPx, height, screen.height), width, height }
  const home = (scene: Engine): ScreenPose => {
    if (flight.isToRing) {
      const { place: ring } = scene.objects.oldLabels
      const place = scene.project(ring.x, ring.y, ring.z)
      const scale = place.scale / unit
      return { x: place.x, y: place.y + ((height - holderPx) / 2) * scale, scale, angle: 0, z: ring.z, over: flight.over }
    }
    // A label without a shelf goes back to the spare ones, or it falls to the floor.
    const [x, y, z] = isNew ? scene.objects.spareLabel.place.toArray() : [scene.room.width / 2, -scene.room.height * 0.3, 0]
    const place = placeOf(scene, shelfId) ?? (isHere ? start : null) ?? { ...scene.project(x, y, z), z }
    const scale = place.scale / unit
    // The home is the place of the middle of the rectangle, and the holder is at its upper end.
    return { x: place.x, y: place.y + ((height - holderPx) / 2) * scale, scale, angle: 0, z: place.z }
  }
  const [flight] = useState(() => new Flight())
  const look = engine?.description.look.label ?? null
  const [build] = useState(() => (materials: Materials) => {
    if (!look) throw new Error('There is no 3D scene.')
    return buildParts(materials, look, unit, height / unit, tag / unit, flight)
  })
  useLayoutEffect(() => {
    flight.goTo(isToRing, engine)
  }, [flight, isToRing, engine])
  useLayoutEffect(() => (isForRing ? engine?.objects.oldLabels.expect(() => { setIsRingReady(true) }) : undefined), [engine, isForRing])

  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    field.current?.focus({ preventScroll: true })
    field.current?.select()
  }, [])
  const hadFocus = useRef(false)
  const wasOpen = useRef(true)
  // Before the browser draws, so the shelf has the focus again when the next key comes.
  useLayoutEffect(() => {
    if (isOpen || !wasOpen.current) return
    wasOpen.current = false
    if (hadFocus.current || document.activeElement === document.body) {
      // A removed shelf has no label anymore.
      const isThere = shelves.labels.some((each) => each.shelfId === shelfId)
      onClosed(shelfId === null ? 'spare' : `label ${isThere ? shelfId : (shelves.labels[0]?.shelfId ?? '')}`)
    }
  }, [isOpen, shelfId, shelves, onClosed])
  useEffect(() => {
    if (!isHere) playSound('label', { delay: tokens['motion.paper'].duration * 0.8 })
  }, [isHere])

  const onBlur = ({ relatedTarget }: FocusEvent) => {
    if (root.current?.contains(relatedTarget)) return
    // The window lost the focus, and it can come back.
    if (!document.hasFocus()) return
    if (relatedTarget) hadFocus.current = false
    if (!isOpen) return
    if (isNew && draft.text.trim() === '') model.cancelLabel()
    else model.commitLabel()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      if (isChoosing) {
        setIsChoosing(false)
        field.current?.focus({ preventScroll: true })
      } else model.cancelLabel()
    } else if (event.key === 'Enter' && event.target === field.current) model.commitLabel()
    else return
    event.preventDefault()
  }
  /** The word stays active at the end of its way. A button that is disabled loses the focus, and the label would close. */
  const move = (step: number, canMove: boolean) => {
    if (!canMove) return
    playSound('label')
    if (!label) return
    const text = describeMove(shelves.labels, label.shelfId, index + step)
    model.moveShelf(label.shelfId, index + step)
    if (text !== null) announce(text)
  }
  const remove = (target: string | null) => {
    if (!label) return
    playSound('strike')
    setIsRemoved(true)
    if (label.bookCount > 0) announce(t('ring.gone-to', { name: label.name }))
    model.cancelLabel()
    model.removeShelf(label.shelfId, target)
  }
  useArrivedFonts()
  const size = fitLabel(draft.text, paper.width, look?.letters ?? paper.height / 2)
  const others = shelves.labels.filter((each) => each.shelfId !== shelfId)
  const reason = say(label?.keepReason) ?? (label?.needsRingSpace ? t('ring.full') : null)
  const note = say(draft.problem) ?? (showsReason ? reason : null)
  return (
    <PaperLayer engine={engine} className="label-editor" isOpen={isHere} rect={rect} unit={unit} z={LABEL_Z} home={home} build={build} onGone={onGone} onStill={(isStill) => { if (isStill) setHasCome(true) }}>
      <div
        ref={root}
        inert={!isOpen}
        role="group"
        aria-label={isNew ? 'New shelf' : `Shelf ${label?.name ?? ''}`}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        onFocus={() => {
          hadFocus.current = true
        }}
      >
        <input
          ref={field}
          type="text"
          aria-label="Name of the shelf"
          aria-invalid={!!draft.problem}
          aria-describedby="label-note"
          autoComplete="off"
          enterKeyHint="done"
          dir="auto"
          placeholder={isNew ? 'Name of the shelf' : ''}
          readOnly={draft.isSaving}
          value={draft.text}
          data-wet={draft.isSaving}
          style={{ left: ((holder.width - paper.width) / 2) * unit, top: ((holder.height - paper.height) / 2) * unit, width: paper.width * unit, height: paper.height * unit, fontSize: size * unit, ...(look?.tape ? { color: look.tape.ink, caretColor: look.tape.ink } : {}) }}
          onChange={(event) => {
            model.typeLabel(event.target.value)
          }}
        />
        <div className="label-tag" style={{ top: holderPx + TAG.gap, insetInline: TAG.inset, height: tag, '--tag-gap': `${String(TAG.gap)}px` } as CSSProperties}>
          <p id="label-note" aria-live="polite" data-problem={!!note}>
            {note ?? (isChoosing ? words.where(bookCount) : draft.isSaving ? 'The label goes back to its shelf…' : 'Enter puts the label on the shelf.')}
          </p>
          {!isNew && !isChoosing && (
            <>
              <div>
                <span>Move it</span>
                <button type="button" className="paper-word" data-quiet aria-label="Move the shelf one place earlier" aria-disabled={index <= 0} onClick={() => { move(-1, index > 0) }}>
                  Earlier
                </button>
                <button type="button" className="paper-word" data-quiet aria-label="Move the shelf one place later" aria-disabled={index >= shelves.labels.length - 1} onClick={() => { move(1, index < shelves.labels.length - 1) }}>
                  Later
                </button>
              </div>
              <button
                type="button"
                className="paper-word"
                onClick={() => {
                  if (reason !== null) setShowsReason(true)
                  else if (label?.needsTarget) setIsChoosing(true)
                  else remove(null)
                }}
              >
                Take the shelf away
              </button>
            </>
          )}
          {isChoosing && (
            <Targets
              label={words.whereSpoken()}
              leaveText="Keep the shelf"
              names={others.map((each) => ({ id: each.shelfId, name: each.name }))}
              onChoose={remove}
              onCancel={() => {
                setIsChoosing(false)
                field.current?.focus({ preventScroll: true })
              }}
            />
          )}
        </div>
      </div>
    </PaperLayer>
  )
}

/** The label of a shelf on the window. */
function placeOf(engine: Engine | null, shelfId: string | null) {
  const place = shelfId === null ? null : engine?.labelPlace(shelfId)
  return place && engine ? { ...engine.project(place.x, place.y, 1), z: 1 } : null
}

/** Where the label goes from the reader: to its shelf, or to the ring on the wall. */
class Flight {
  isToRing = false

  /** The way over the things in the crate, see `LabelRing.wayOver`. */
  over: (z: number) => number = () => 0

  goTo(isToRing: boolean, engine: Engine | null) {
    this.isToRing = isToRing
    if (isToRing && engine) this.over = engine.objects.oldLabels.wayOver()
  }
}

/** The holder at the upper end, and the paper tag on two threads below it. The unit is a millimeter of the label. */
function buildParts(materials: Materials, look: LabelLook, unit: number, height: number, tag: number, flight: Flight): PaperParts {
  const { width, height: holderHeight } = labelSize()
  const own = labelPaper()
  const middle = height / 2 - holderHeight / 2
  const brass = new Mesh(look.holder(), materials.holder)
  brass.position.y = middle
  brass.castShadow = brass.receiveShadow = true
  const paper = createPaperSheet(materials, own.width, own.height, materials.flyingLabel)
  const paperGroup = new Group()
  paperGroup.add(paper.parts[1] ?? new Group())
  paperGroup.position.set(0, middle, 0.8)
  const sheet = createPaperSheet(materials, width - (2 * TAG.inset) / unit, tag)
  const threads = new SolidBuilder()
  // From the hole, 3 mm below the edge of the tag, to 3 mm above the lower edge of the holder. Its end is behind the brass, which starts 1.4 mm above this edge.
  const thread = TAG.gap / unit + 6
  // Outside of the words.
  const hole = width / 2 - TAG.inset / unit - 3
  for (const side of [-1, 1]) {
    threads.add(new CylinderGeometry(STRING_MM, STRING_MM, thread, 10), at(side * hole, tag / 2 + thread / 2 - 3, 0.5))
    addKnot(threads, side * hole, tag / 2 - 3, 0)
  }
  const twine = new Mesh(threads.build(), materials.twine)
  twine.userData[SOLID] = true
  const hanging = new Group()
  hanging.add(...sheet.parts, twine)
  // The tag is behind the holder. The hand pulls it down from there, and on the way back it goes up again. Its words ride on it, see `papers.css`.
  const pull = new Group()
  pull.add(hanging)
  pull.position.set(0, height / 2 - holderHeight, -0.6)
  const down = tag / 2 + TAG.gap / unit
  const { shade } = sheet
  const crop = new SheetCrop(sheet.sheet.geometry)
  return {
    parts: [brass, paperGroup, pull],
    onWay: (value) => {
      materials.lightLabel(MathUtils.smoothstep(value, 0.02, 0.5))
      const open = Math.max(0, Math.min(1, (value - 0.35) / 0.65))
      const up = (1 - open) * (tag + TAG.gap / unit)
      hanging.position.y = up - down
      // The part behind the holder isn't there for the reader.
      crop.show(-Infinity, Math.max(-tag / 2, Math.min(tag / 2, down - up)))
      const out = Math.max(0.001, Math.min(1, (tag - up + TAG.gap / unit) / tag))
      shade.scale.y = out
      shade.position.y = (-tag / 2) * (1 - out)
      twine.visible = open > 0.9
      pull.visible = open > 0.01
      // The holder stays with the reader, and only the paper goes to the ring.
      brass.scale.setScalar(flight.isToRing ? Math.max(0.001, open) : 1)
    },
    route: (value) => (flight.isToRing ? fromWall(value) : { across: value, deep: value }),
    dispose: () => {
      brass.geometry.dispose()
      twine.geometry.dispose()
      paper.dispose()
      sheet.dispose()
    },
  }
}
