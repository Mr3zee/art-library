import type { KeptThingsView, KeptThingsViewModel } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { RING } from '../objects/ringForm.ts'
import { labelPaper } from '../objects/labelForm.ts'
import { fitLabel } from './fitLabel.ts'
import { planFan } from './fan.ts'
import { LabelFan3D, type LabelPose } from './LabelFan3D.ts'
import { noticeText } from './noticeText.ts'
import { PaperLayer, type PaperParts } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import { cutOut, type Point } from './cutOut.ts'
import { fromWall } from './route.ts'
import { halfOf, polygonOf, seedOf, tearLine } from './tearLine.ts'

const LABEL_Z = 150
const MARGIN = tokens['size.near-margin']

interface OldLabelsProps {
  /** `null` without the 3D scene. */
  engine: Engine | null
  isOpen: boolean
  view: KeptThingsView
  model: KeptThingsViewModel
  screen: { width: number; height: number }
  /** The shelf comes back after the ring is on the wall again. */
  onHangUp: (id: string) => void
  onClose: () => void
  onGone: () => void
  announce: (text: string) => void
}

/** The ring of old labels in front of the reader: each label can go back to the bookcase, or the user throws it away in two steps. */
export function OldLabels(props: OldLabelsProps) {
  const [isThere, setIsThere] = useState(props.isOpen)
  if (props.isOpen && !isThere) setIsThere(true)
  if (!isThere) return null
  return (
    <Fan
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

function Fan({ engine, isOpen, view, model, screen, onHangUp, onClose, onGone, announce }: OldLabelsProps) {
  // The newest label is in front.
  const things: readonly Shown[] = [...view.things].reverse()
  const [most, setMost] = useState(things.length)
  if (things.length > most) setMost(things.length)
  const [chosenId, setChosenId] = useState<string | null>(null)
  const chosen = things.find(({ id }) => id === chosenId) ?? things[0] ?? null
  const isLoose = chosen !== null && view.looseId === chosen.id
  /** The server has the label, and doesn't throw one away now. */
  const isReady = chosen !== null && chosen.isSaved && view.tearingId == null
  /** The labels that fall now. */
  const [torn, setTorn] = useState<readonly Shown[]>([])
  const [known, setKnown] = useState(things)
  /** The tag keeps its words about this label while the halves fall. */
  const [lost, setLost] = useState<Shown | null>(null)
  const told = chosen ?? lost
  const isLost = isLoose || chosen === null
  const [lastTear, setLastTear] = useState(view.lastTorn?.number ?? 0)
  if (known.map(({ id }) => id).join() !== things.map(({ id }) => id).join()) {
    setKnown(things)
    if (view.lastTorn && view.lastTorn.number !== lastTear) {
      setLastTear(view.lastTorn.number)
      const gone = known.find(({ id }) => id === view.lastTorn?.id)
      if (gone && engine) setTorn([...torn, gone])
      setLost(gone ?? null)
    }
  }

  const middle = engine ? engine.project(...engine.objects.oldLabels.place.toArray()).x : screen.width / 2
  const plan = planFan(most, screen, tokens['size.near-label'], MARGIN, middle)
  const unit = plan.label.width / labelPaper().width
  const fan = useRef<LabelFan3D | null>(null)
  const texts = useRef(new Map<string, HTMLElement>())
  // An empty ring goes away after the last label is on the floor.
  const isEmpty = things.length === 0 && torn.length === 0
  const wayHome = (scene: Engine): ScreenPose => {
    // The wall has a ring only while a label hangs on it. The empty one leaves as it came into the room: up, and as large as it is.
    if (isEmpty) return { x: plan.rect.left + plan.rect.width / 2, y: -plan.rect.height / 2 - MARGIN, scale: 1, angle: 0, z: LABEL_Z }
    const { place } = scene.objects.oldLabels
    const hook = scene.project(place.x, place.y - RING.label, place.z)
    const scale = hook.scale / unit
    return { x: hook.x, y: hook.y + (plan.rect.height / 2) * scale, scale, angle: 0, z: place.z }
  }
  const tag = useRef<HTMLDivElement>(null)
  /** The halves fall in front of the tag, so its words have holes there. */
  const cutTag = (poses: readonly LabelPose[]) => {
    if (!tag.current) return
    const { left, top, width, height } = plan.tag
    const holes = poses.flatMap((pose) => (pose.half ? [outlineOfHalf(pose, pose.half, plan.label)] : []))
    const path = cutOut({ width, height }, { x: left + width / 2, y: top + height / 2, angle: 0, scaleX: 1, scaleY: 1 }, holes)
    if (tag.current.style.clipPath !== path) tag.current.style.clipPath = path
  }
  const gone = useRef<(id: string) => void>(() => undefined)
  const move = (poses: readonly LabelPose[]) => {
    cutTag(poses)
    for (const pose of poses) {
      const element = texts.current.get(`${pose.id} ${pose.half ?? ''}`)
      if (!element) continue
      element.style.transform = `translate(${pose.left.toFixed(2)}px, ${pose.top.toFixed(2)}px) rotate(${pose.angle.toFixed(4)}rad) scale(${pose.scale.toFixed(4)}) ${onBend(pose, plan.label.width)}`
      element.style.setProperty('--open', pose.open.toFixed(3))
      // The newest label covers the other ones on the wall.
      element.style.opacity = pose.half ? inkOf(pose.flat) : pose.isFront ? '1' : String(Math.max(0, (pose.open - 0.6) * 2.5))
    }
  }
  const key = `${String(most)} ${String(plan.rect.width)} ${String(plan.rect.height)}`
  const builder = () => (materials: Materials): PaperParts => {
    if (!engine) throw new Error('There is no 3D scene.')
    const own = new LabelFan3D(materials, engine.motor, plan, unit)
    own.onPose = move
    own.onChange = () => {
      engine.changeShadows()
    }
    own.onTornGone = (id) => {
      gone.current(id)
    }
    own.setLabels(things.map(({ id }) => id), chosen?.id ?? null, view.looseId ?? null)
    fan.current = own
    return {
      parts: [own.group],
      onWay: (value) => {
        own.setWay(value)
      },
      route: fromWall,
      dispose: () => {
        if (fan.current === own) fan.current = null
        own.dispose()
      },
    }
  }
  const [build, setBuild] = useState(() => ({ key, run: builder() }))
  if (build.key !== key) setBuild({ key, run: builder() })

  useLayoutEffect(() => {
    gone.current = (id) => {
      setTorn((all) => all.filter((each) => each.id !== id))
    }
    // A torn label isn't one of the labels anymore.
    for (const { id } of torn) fan.current?.tear(id)
    fan.current?.setEmpty(isEmpty)
    fan.current?.setLabels(things.map(({ id }) => id), chosen?.id ?? null, view.looseId ?? null)
  })
  const tears = torn.length
  const last = torn.at(-1)
  useEffect(() => {
    if (tears > 0) playSound('tear')
  }, [tears])
  const { tornName } = { tornName: last?.name }
  const say = useRef(announce)
  useLayoutEffect(() => {
    say.current = announce
  })
  useEffect(() => {
    if (tornName !== undefined) say.current(t('ring.throw.done', { name: tornName }))
  }, [tornName, lastTear])
  const close = useRef(onClose)
  useLayoutEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (isEmpty) close.current()
  }, [isEmpty])

  const root = useRef<HTMLDivElement>(null)
  const focusChosen = () => {
    root.current?.querySelector<HTMLElement>('.old-label[aria-pressed="true"]')?.focus({ preventScroll: true })
  }
  const count = things.length
  useEffect(() => {
    if (isOpen && !root.current?.contains(document.activeElement)) focusChosen()
  }, [isOpen, count])
  /** The shelf comes back when the ring is at its place, so the label leaves it there. */
  const [leaving, setLeaving] = useState<string | null>(null)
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
      const index = things.findIndex(({ id }) => id === chosen.id)
      const next = things[(index + step + things.length) % things.length]
      if (next) choose(next.id)
      root.current?.querySelectorAll<HTMLElement>('.old-label')[(index + step + things.length) % things.length]?.focus({ preventScroll: true })
    }
    event.preventDefault()
    event.stopPropagation()
  }
  const { width, height } = plan.label
  /** Without the 3D scene, the labels are plain sheets at their places. */
  const styleOf = (index: number): CSSProperties => {
    const cell = plan.cells[index]
    return { width, height, ...(engine ? {} : { transform: `translate(${String(cell?.left ?? 0)}px, ${String(cell?.top ?? 0)}px)` }) }
  }
  const keep = (id: string) => (element: HTMLElement | null) => {
    if (element) texts.current.set(id, element)
    else texts.current.delete(id)
  }
  const notice = noticeText(view.notice, 'ring')
  return (
    <PaperLayer
      engine={engine}
      className="old-labels"
      isOpen={isOpen}
      rect={plan.rect}
      unit={unit}
      z={LABEL_Z}
      home={wayHome}
      build={build.run}
      onGone={() => {
        onGone()
        if (leaving !== null) onHangUp(leaving)
      }}
    >
      <div ref={root} role="dialog" aria-label={t('ring.fan.spoken')} onKeyDown={onKeyDown}>
        {things.map(({ id, name, bookCount }, index) => (
          <button
            key={id}
            ref={keep(`${id} `)}
            type="button"
            className="old-label"
            aria-pressed={id === chosen?.id}
            aria-label={t('ring.label.spoken', { name, count: bookCount })}
            title={name}
            style={styleOf(index)}
            onClick={() => {
              choose(id)
            }}
          >
            <LabelText name={name} count={bookCount} height={height} width={width} />
          </button>
        ))}
        {torn.flatMap(({ id, name, bookCount }) =>
          (['left', 'right'] as const).map((half) => (
            <div key={`${id} ${half}`} ref={keep(`${id} ${half}`)} className="old-label" data-half={half} aria-hidden style={{ ...styleOf(0), clipPath: polygonOf(halfOf(tearLine(seedOf(id)), half)) }}>
              <LabelText name={name} count={bookCount} height={height} width={width} />
            </div>
          )),
        )}
        {told && (
          <div ref={tag} className="label-tag" data-empty={isEmpty} inert={chosen === null} style={{ left: plan.tag.left, top: plan.tag.top, width: plan.tag.width, height: plan.tag.height }}>
            <p aria-live="polite" data-problem={isLost || notice !== null}>
              {notice ?? t(isLost ? 'ring.throw.lost' : 'ring.hang-up.note', { name: told.name })}
            </p>
            {isLost ? (
              <Words>
                <button type="button" className="paper-word" onClick={() => { model.tearOff(told.id) }}>
                  {t('ring.throw.tear')}
                </button>
                <button type="button" className="paper-word" data-quiet onClick={() => { model.fasten() }}>
                  {t('ring.throw.keep')}
                </button>
              </Words>
            ) : (
              <Words>
                <button
                  type="button"
                  className="paper-word"
                  aria-disabled={!isReady}
                  onClick={() => {
                    if (!isReady) return
                    playSound('label')
                    setLeaving(told.id)
                    onClose()
                  }}
                >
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
              </Words>
            )}
          </div>
        )}
      </div>
    </PaperLayer>
  )
}

/** The middle of the words on a half, in parts of the way from the middle of the half to its end: the name at the left, and the number at the right. */
const WORDS_AT = 0.48

/** The words are flat, so they lie along the paper where they are on a bent half. */
function onBend({ half, flat, curve }: LabelPose, width: number): string {
  const slope = half ? (2 * WORDS_AT * curve) / (width / 4) : 0
  return `matrix(1, ${slope.toFixed(4)}, 0, ${flat.toFixed(4)}, 0, ${(-curve * WORDS_AT ** 2).toFixed(2)})`
}

/** Nobody sees the ink on a paper that looks almost to the side, and its back is blank. @param flat the height of the half on the window, in parts of its height */
const inkOf = (flat: number) => String(Math.min(1, Math.max(0, (flat - 0.25) * 5)))

/** In parts of the width of a label. */
const LONGEST_PART = 0.05

/** Where a falling half is, from the corner of the layer. Its CSS has the same middle of the turn. */
function outlineOfHalf({ id, left, top, angle, scale, flat, curve }: LabelPose, half: 'left' | 'right', { width, height }: { width: number; height: number }): Point[] {
  const [middleX, middleY] = [width * (half === 'left' ? 0.25 : 0.75), height / 2]
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const corners = halfOf(tearLine(seedOf(id)), half)
  // The long edges are bent, so they need points between their corners.
  const points = corners.flatMap((from, index) => {
    const to = corners[(index + 1) % corners.length] ?? from
    const parts = Math.max(1, Math.ceil(Math.abs(to.x - from.x) / LONGEST_PART))
    return Array.from({ length: parts }, (_, part) => ({ x: from.x + ((to.x - from.x) * part) / parts, y: from.y + ((to.y - from.y) * part) / parts }))
  })
  const outline = points.map(({ x, y }) => {
    const [dx, dy] = [(x * width - middleX) * scale, ((y * height - middleY) * flat + curve * ((x * width - middleX) / (width / 4)) ** 2) * scale]
    return { x: left + middleX + dx * cos - dy * sin, y: top + middleY + dx * sin + dy * cos }
  })
  // `cutOut` needs the outline clockwise, also when the back of the half looks to the reader.
  return flat < 0 ? outline.reverse() : outline
}

const Words = ({ children }: { children: ReactNode }) => <div>{children}</div>

/** The space for the number of the books at the right end, in parts of the width. */
const COUNT_SHARE = 0.27

function LabelText({ name, count, width, height }: { name: string; count: number; width: number; height: number }) {
  const space = width * (1 - COUNT_SHARE)
  const size = fitLabel(name, space, Math.min(tokens['size.label-text'] * 1.12 * (width / labelPaper().width), height * 0.72))
  return (
    <>
      <span dir="auto" style={{ width: space, fontSize: size, '--aside': `${String((width - space) / 2)}px` } as CSSProperties}>{name}</span>
      <small>{t('ring.label.books', { count })}</small>
    </>
  )
}
