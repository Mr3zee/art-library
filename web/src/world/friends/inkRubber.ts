import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { restOfInk, rowsOfInk, strokeOf } from '../books/rubbing.ts'
import type { Engine } from '../Engine.ts'
import type { Point } from '../papers/cutOut.ts'

/** The paper whose ink the rubber takes away. */
export interface RubberPaper {
  engine: Engine
  /** CSS pixels for one millimeter of the book, so the rubber has one size on all papers. */
  unit: number
  /** The depth of the paper in the room. */
  z: number
  /** Another paper lies over this one, or a leaf turns. The ink changes when the reader has this paper again. */
  waits: boolean
  /** The words of the paper have a hole where the rubber is. `null`: it is away. */
  onPlace: (outline: readonly Point[] | null) => void
}

/** Without a paper, there is no 3D scene, and the ink changes at once. */
export const RubberPaperContext = createContext<RubberPaper | null>(null)

type Ink = HTMLElement | SVGElement

const clip = (ink: Ink, path: string) => {
  ink.style.clipPath = path
}

interface Job {
  paper: RubberPaper
  ink: Ink
  rows: number
  onDone: () => void
}

/** One rubber for all ink of the address book, the cards, and the letters. It takes one mark after the other. */
class RubberQueue {
  private readonly engine: Engine
  private jobs: Job[] = []
  private now: Job | null = null
  private last: Job | null = null
  private readonly listeners = new Set<() => void>()

  constructor(engine: Engine) {
    this.engine = engine
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** The rubber is on the paper, or it is on its way there. A rubber that goes away with its work done isn't busy. */
  readonly isBusy = () => this.now !== null || this.jobs.length > 0

  add(job: Job) {
    this.jobs.push(job)
    this.tell()
    // The marks of one press come together, and the first one is on the paper that is nearest to the reader.
    queueMicrotask(this.next)
  }

  /** @returns `false` when the rubber works on this mark already, or when it goes to it now. Then it ends its work, so each press shows its motion. */
  cancel(job: Job): boolean {
    if (this.now === job || this.now === null) return false
    this.jobs = this.jobs.filter((each) => each !== job)
    this.tell()
    return true
  }

  /** The paper of the mark is gone. */
  drop(job: Job) {
    this.jobs = this.jobs.filter((each) => each !== job)
    if (this.now === job) {
      this.now = null
      this.engine.rubber.withdraw()
      queueMicrotask(this.next)
    }
    this.tell()
  }

  private readonly next = () => {
    if (this.now) return
    const job = this.jobs.reduce<Job | null>((best, each) => (best && best.paper.z >= each.paper.z ? best : each), null)
    if (!job) return
    this.jobs = this.jobs.filter((each) => each !== job)
    this.now = job
    if (this.last && this.last.paper !== job.paper) this.last.paper.onPlace(null)
    this.last = job
    const { paper: { unit, z, onPlace }, ink, rows } = job
    const { left, top, width, height } = ink.getBoundingClientRect()
    this.engine.rubber.rub({
      strokes: Array.from({ length: rows }, (_, index) => strokeOf({ left, top, width, height }, rows, index)),
      unit, z, onPlace,
      rest: null,
      holdsPad: false,
      onRub: (rubbed) => {
        if (this.now !== job) return
        clip(ink, clipOf(restOfInk({ left: 0, top: 0, width, height }, rows, rubbed), width, height))
        if (rubbed < rows) return
        this.now = null
        job.onDone()
        this.tell()
        // The hand goes to the next mark from here.
        queueMicrotask(this.next)
      },
      onDone: () => undefined,
    })
  }

  private tell() {
    for (const listener of [...this.listeners]) listener()
  }
}

/** The ink can go a little over the edge of its box, so the part that is left has space around it. */
const AROUND = 12

function clipOf(rest: ReturnType<typeof restOfInk>, width: number, height: number): string {
  if (rest.length === 0) return 'inset(50%)'
  return `path('${rest.map((part) => {
    const [left, right] = [part.left <= 0 ? -AROUND : part.left, part.left + part.width >= width ? width + AROUND : part.left + part.width]
    const [top, bottom] = [part.top <= 0 ? -AROUND : part.top, part.top + part.height >= height - 0.01 ? height + AROUND : part.top + part.height]
    return `M${left.toFixed(1)} ${top.toFixed(1)}H${right.toFixed(1)}V${bottom.toFixed(1)}H${left.toFixed(1)}Z`
  }).join('')}')`
}

const queues = new WeakMap<Engine, RubberQueue>()

function queueOf(engine: Engine): RubberQueue {
  const known = queues.get(engine) ?? new RubberQueue(engine)
  queues.set(engine, known)
  return known
}

const never = () => () => undefined
const no = () => false

/** While the rubber works, its paper stays where it is. */
export function useIsRubbing(engine: Engine | null): boolean {
  const queue = engine && queueOf(engine)
  return useSyncExternalStore(queue?.subscribe ?? never, queue?.isBusy ?? no)
}

/**
 * Whether a mark is on the paper. A new mark is there in the next frame, so the pen can write it. An old mark stays until the rubber took it away.
 *
 * @param isOneLine the mark is as high as one stroke of the rubber
 */
export function useInk(isWanted: boolean, ink: RefObject<Ink | null>, isOneLine = false): boolean {
  const paper = useContext(RubberPaperContext)
  const [isThere, setIsThere] = useState(isWanted)
  const job = useRef<Job | null>(null)
  const waits = paper?.waits === true
  if (isThere !== isWanted && !waits && !paper) setIsThere(isWanted)
  useEffect(() => {
    const { current: element } = ink
    if (!paper || !element) return
    const queue = queueOf(paper.engine)
    if (isWanted) {
      // A mark that still waits for its turn stays. In the other case, the rubber ends its work, and the pen writes the mark again.
      if (job.current && queue.cancel(job.current)) job.current = null
      if (isThere || waits) return
      // The paper is empty for one frame, so the pen has a place to write, also directly after the rubber.
      const frame = requestAnimationFrame(() => { setIsThere(true) })
      return () => { cancelAnimationFrame(frame) }
    }
    if (!isThere || waits || job.current) return
    const next: Job = {
      paper, ink: element,
      rows: isOneLine ? 1 : rowsOfInk(element),
      onDone: () => {
        job.current = null
        setIsThere(false)
      },
    }
    job.current = next
    queue.add(next)
  }, [paper, ink, isWanted, isThere, waits, isOneLine])
  useLayoutEffect(() => {
    const { current: element } = ink
    if (!isThere && element) clip(element, '')
  }, [ink, isThere])
  const { engine } = paper ?? {}
  useEffect(() => () => {
    if (engine && job.current) queueOf(engine).drop(job.current)
    job.current = null
  }, [engine])
  return isThere
}
