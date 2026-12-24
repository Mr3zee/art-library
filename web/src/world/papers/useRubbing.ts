import { useLatest } from '../../useLatest.ts'
import { rowsOfInk, strokeOf } from '../books/rubbing.ts'
import type { Engine } from '../Engine.ts'
import type { RubbingJob } from './RubberTool.ts'

/** The ink of the first words after the first press. */
const FAINT = 0.4
/** The pictures of the ink for one stroke. The rubber covers the edge between two of them. */
const PICTURES = 12

/** The work of the rubber on a crossed-out line. */
export interface Rubbing {
  /** The first press: only the ink of the first words gets faint, and the rubber waits. */
  start: (first: HTMLElement) => void
  /** The second press: the complete text goes away. */
  finish: (ink: HTMLElement, onDone: () => void) => void
  leave: () => void
}

type Stroke = ReturnType<typeof strokeOf>

interface RubbingOptions extends Pick<RubbingJob, 'z' | 'onPlace'> {
  /** `null` without the 3D scene. The ink goes away at once then. */
  engine: Engine | null
  unit: number
  /** The place where the rubber waits after the first press. */
  rest: { x: number; y: number }
  holdsPad: boolean
  /** The picture of a text needs its new ink. */
  onRub: () => void
}

export const useRubbing = (options: RubbingOptions): Rubbing => useLatest({ ...createRubbing(options) })

function createRubbing({ engine, unit, rest, holdsPad, z, onPlace, onRub: show }: RubbingOptions): Rubbing {
  const rub = (strokes: Stroke[], waits: boolean, onRub: (rubbed: number) => void, onDone: () => void) => {
    if (!engine) {
      onRub(strokes.length)
      onDone()
      return
    }
    let last = 0
    engine.rubber.rub({
      strokes,
      unit,
      rest: waits ? rest : null,
      holdsPad,
      ...(z === undefined ? {} : { z }),
      ...(onPlace ? { onPlace } : {}),
      onRub: (rubbed) => {
        const step = Math.floor(rubbed * PICTURES)
        if (step === last) return
        last = step
        onRub(step / PICTURES)
        show()
      },
      onDone,
    })
  }
  return {
    start: (first) => {
      // Once to the right and once back.
      const stroke = strokeOf(first.getBoundingClientRect(), 1, 0)
      rub([stroke, { ...stroke, isBack: true }], true, (rubbed) => {
        first.style.opacity = String(1 - (1 - FAINT) * (rubbed / 2))
      }, () => undefined)
    },
    finish: (ink, onDone) => {
      const [box, count] = [ink.getBoundingClientRect(), rowsOfInk(ink)]
      rub(Array.from({ length: count }, (_, index) => strokeOf(box, count, index)), false, (rubbed) => {
        ink.dataset['rubbed'] = rubbed.toFixed(3)
      }, onDone)
    },
    leave: () => {
      engine?.rubber.withdraw()
    },
  }
}
