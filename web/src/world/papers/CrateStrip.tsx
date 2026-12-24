import { useEffect, useMemo, useRef, useState } from 'react'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { countOf, type CrateControls, type CratedBook } from '../useCrate.ts'
import { PaperLayer } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import { createPaperSheet } from './Sheet3D.ts'
import { SLIP_Z } from './slipRect.ts'
import { useKept } from './useKept.ts'

interface CrateStripProps {
  engine: Engine | null
  crate: CrateControls | null
  /** The space above the crate where the strip can lie. */
  rect: Rect
  /** The user closed the strip with one of its words. */
  onClose: () => void
}

/** What the strip is about: one book that stands higher, or all books above the open floor. */
interface StripNote {
  crated: CratedBook | null
  count: number
  isOpenFloor: boolean
}

const UNIT = tokens['size.slip-grain']
const WIDTH = tokens['size.slip-width']
const HEIGHT = tokens['size.slip-height'] * 1.25

/** A strip of paper with the words for the raised book, or for all books when the floor of the crate is open a little. */
export function CrateStrip({ engine, crate, rect, onClose }: CrateStripProps) {
  const gap = crate?.gap ?? null
  const raised = crate?.books.find(({ book }) => book.itemId === crate.raisedId) ?? null
  const isOpen = !gap?.isFinal && (raised !== null || gap?.isAll === true)
  const note = useMemo<StripNote | null>(() => (isOpen ? { crated: gap?.isAll ? null : raised, count: gap?.itemIds.length ?? 1, isOpenFloor: gap !== null } : null), [isOpen, gap, raised])
  const kept = useKept(note)
  const key = note && `${note.crated?.book.itemId ?? 'all'} ${String(note.isOpenFloor)}`
  const actions = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (key === null) return
    playSound('paper')
    // The keyboard opened the strip from the crate, or it was on the strip before the words changed.
    const active = document.activeElement
    if (active?.closest('[data-group="crate"], .crate-strip') || active === document.body) actions.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [key])
  // While the books fall, the strip leaves upward, so it doesn't hide them.
  const [isFalling, setIsFalling] = useState(false)
  if (gap?.isFinal && !isFalling) setIsFalling(true)
  if (isOpen && isFalling) setIsFalling(false)
  const home = (): ScreenPose => ({ x: rect.left + rect.width / 2, y: isFalling ? -rect.height : rect.top + rect.height + 40, scale: isFalling ? 1 : 0.3, angle: 0.08, z: SLIP_Z })
  const { crated, count, isOpenFloor } = kept ?? { crated: null, count: 0, isOpenFloor: false }
  const all = count === 1 ? 'It is gone for good.' : 'They are gone for good.'
  return (
    <PaperLayer engine={engine} className="crate-strip" isOpen={isOpen} rect={rect} unit={UNIT} z={SLIP_Z} home={home} build={build}>
      {kept && crate && (
        <div role="group" aria-label={crated ? `Strip in ${crated.book.title}` : 'Strip on the crate'} className="slip-text">
          <p dir="auto">{crated ? crated.book.title : `${countOf(count)} will fall.`}</p>
          <small>{crated ? (isOpenFloor ? `The book falls${crated.details ? `, and ${crated.details}` : ''}. It is gone for good.` : (crated.details ?? 'Nothing is written on its card.')) : all}</small>
          <div className="slip-actions strip-actions" ref={actions}>
            {!isOpenFloor && crated && (
              <button type="button" className="paper-word" onClick={() => { crate.takeBack(crated.book.itemId) }} disabled={crated.origin === null}>
                {crated.origin === null ? 'Its shelf is gone. Carry it to a shelf.' : `Put it back on ${crated.origin}`}
              </button>
            )}
            <button type="button" className="paper-word" data-quiet={!isOpenFloor} onClick={() => { if (crated) crate.letFall(crated.book.itemId); else crate.pull() }}>
              {isOpenFloor ? (crated ? 'Let it fall for good' : count === 1 ? 'Let it fall' : 'Let them fall') : 'Let it fall'}
            </button>
            {isOpenFloor && (
              <button type="button" className="paper-word" data-quiet onClick={onClose}>
                Close the floor
              </button>
            )}
          </div>
        </div>
      )}
    </PaperLayer>
  )
}

const build = (materials: Materials) => createPaperSheet(materials, WIDTH / UNIT, HEIGHT / UNIT, materials.nearSlip)

/**
 * The place of the strip: above the books, and always completely in the window.
 *
 * @param crate the crate with its raised book on the window
 */
export function stripRect(width: number, height: number, crate: Rect | null): Rect {
  const margin = tokens['size.near-margin']
  const middle = crate ? crate.left + crate.width / 2 : width - WIDTH / 2
  return {
    left: Math.max(margin, Math.min(width - WIDTH - margin, middle - WIDTH / 2)),
    top: Math.max(margin, Math.min(height - HEIGHT - margin, (crate?.top ?? height) - HEIGHT - 14)),
    width: WIDTH,
    height: HEIGHT,
  }
}
