import { useEffect, useState } from 'react'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { PaperLayer } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import { createPaperSheet } from './Sheet3D.ts'
import { useKept } from './useKept.ts'

/** What the slip says: the last removal, the last move of a shelf, the last new books, or a problem. */
export type SlipNote =
  | { kind: 'removal' | 'move' | 'added' | 'list'; key: string; text: string; restedAtMillis: number | null; windowMillis: number }
  | { kind: 'problem'; key: string; text: string }

interface UndoSlipProps {
  engine: Engine | null
  note: SlipNote | null
  rect: Rect
  onUndo: () => void
  /** Called when the slip comes to rest and the user can press it, and when it moves again. */
  onStill: (isStill: boolean) => void
  /** Ends the time to undo, or takes the problem away. */
  onLeave: () => void
}

const UNIT = tokens['size.slip-grain']
/** In front of the open book with its papers, and of the last lane where a hand moves a book. */
const SLIP_Z = 1180

/** One slip of paper for everything that the user can take back, and for the problems. */
export function UndoSlip({ engine, note, rect, onUndo, onStill, onLeave }: UndoSlipProps) {
  const kept = useKept(note)
  const { width, height } = rect
  const [build, setBuild] = useState(() => builder(width, height))
  const [size, setSize] = useState({ width, height })
  if (size.width !== width || size.height !== height) {
    setSize({ width, height })
    setBuild(() => builder(width, height))
  }
  const key = note?.key
  useEffect(() => {
    if (key !== undefined) playSound('paper')
  }, [key])
  return (
    <PaperLayer engine={engine} className="slip" isOpen={note !== null} rect={rect} unit={UNIT} z={SLIP_Z} home={belowWindow(rect)} build={build} onStill={onStill}>
      {kept && (
        <div role="group" aria-label={{ removal: 'Slip for the last removal', move: 'Slip for the last move', added: 'Slip for the new book', list: 'Slip for the list', problem: 'Note' }[kept.kind]} className="slip-text" key={kept.key}>
          <p dir="auto" data-problem={kept.kind === 'problem'}>{kept.text}</p>
          {kept.kind !== 'problem' && <InkLine restedAt={kept.restedAtMillis} window={kept.windowMillis} />}
          <div className="slip-actions">
            {kept.kind !== 'problem' && (
              <button type="button" className="paper-word" onClick={onUndo}>
                {kept.kind === 'list' ? 'Take the list back' : 'Take it back'}
              </button>
            )}
            <button type="button" className="paper-word" data-quiet={kept.kind !== 'problem'} onClick={onLeave}>
              {leaveText(kept.kind)}
            </button>
          </div>
        </div>
      )}
    </PaperLayer>
  )
}

/** What happens without an undo. */
function leaveText(kind: SlipNote['kind']): string {
  if (kind === 'problem') return 'Put away'
  return kind === 'removal' ? 'Remove it now' : kind === 'list' ? 'Keep them' : 'Keep it'
}

const builder = (width: number, height: number) => (materials: Materials) => createPaperSheet(materials, width / UNIT, height / UNIT, materials.nearSlip)

const belowWindow = (rect: Rect) => (): ScreenPose => ({ x: rect.left + rect.width * 0.7, y: window.innerHeight + rect.height, scale: 1, angle: 0.16, z: SLIP_Z })

/**
 * The line of ink dries up from its end while the user can still undo. It is wet until the slip lies still. It knows the time,
 * so it goes on after a reload of the slip.
 */
function InkLine({ restedAt, window: length }: { restedAt: number | null; window: number }) {
  const [elapsed] = useState(() => (restedAt === null ? 0 : Math.max(0, Date.now() - restedAt)))
  return (
    <svg className="slip-line" viewBox="0 0 200 8" preserveAspectRatio="none" aria-hidden style={{ animationDuration: `${String(length)}ms`, animationDelay: `${String(-elapsed)}ms`, animationPlayState: restedAt === null ? 'paused' : 'running' }}>
      <path d="M1 4.6 C 18 2.4, 30 6.2, 49 4.4 S 84 3, 101 4.8 S 139 5.8, 158 3.9 S 188 4.2, 199 4.4" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
