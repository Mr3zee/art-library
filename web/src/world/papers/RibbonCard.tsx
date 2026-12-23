import { getStatusColors, type OpenBookView, type OpenBookViewModel, type StatusOptionView } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { PaperLayer, type PaperParts } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import { CardRibbons } from './Ribbons3D.ts'
import { createPaperSheet } from './Sheet3D.ts'
import { useKept } from './useKept.ts'
import { layOutRolls, layOutStrips, type Cell } from './swatches.ts'

const COLORS = getStatusColors()
const CARD_Z = 263
/** The parts of the card in millimeters of the book. */
const EDGE = 6
const HEAD = 15
const FOOT = 13
const ROW = 14.5
const STRIP = 19
const GAP = 6
/** Two columns have less space for the names. */
const SHORT_STRIP = 11
const SHORT_GAP = 4
const ROLL = 17
/** The rolls start below the field for the name. */
const ROLLS_TOP = 48

interface RibbonCardProps {
  engine: Engine | null
  isOpen: boolean
  view: OpenBookView
  model: OpenBookViewModel
  rect: Rect
  /** CSS pixels for one millimeter. */
  unit: number
  onClose: () => void
  onGone: () => void
}

/**
 * A sample card with a strip of each ribbon. The user picks the ribbon of the book, and winds a new ribbon or changes one
 * of the own ribbons on the same card.
 */
export function RibbonCard({ engine, isOpen, view, model, rect, unit, onClose, onGone }: RibbonCardProps) {
  const width = rect.width / unit
  const height = rect.height / unit
  const ribbons = useRef<CardRibbons | null>(null)
  const draw = useRef<(card: CardRibbons) => void>(() => undefined)
  const [build] = useState(() => (materials: Materials): PaperParts => {
    const sheet = createPaperSheet(materials, width, height, materials.indexCard)
    const own = new CardRibbons(materials)
    ribbons.current = own
    draw.current(own)
    return {
      parts: [...sheet.parts, own.group],
      dispose: () => {
        ribbons.current = null
        sheet.dispose()
        own.dispose()
      },
    }
  })
  const draft = useKept(view.statusDraft)
  const isWriting = !!view.statusDraft
  /** The own ribbon that the user cuts off while books have it. */
  const [cut, setCut] = useState<StatusOptionView | null>(null)
  if (cut && !isWriting) setCut(null)

  const { statuses, statusLimitReason } = view
  const area = { left: EDGE, top: HEAD, width: width - 2 * EDGE, height: height - HEAD - FOOT }
  const builtIn = statuses.filter(({ status }) => status)
  const shown = cut ? builtIn : statuses
  const cells = layOutStrips(shown.length, cut ? { ...area, top: ROLLS_TOP, height: height - ROLLS_TOP - FOOT } : area, ROW)
  const rolls = layOutRolls(COLORS.length, { left: EDGE, top: ROLLS_TOP, width: width - 2 * EDGE, height: height - ROLLS_TOP - FOOT - 2 }, ROLL)
  const isNarrow = (cells[0]?.width ?? 0) < area.width
  const strip = isNarrow ? SHORT_STRIP : STRIP
  const hasRolls = isWriting && !cut
  const color = view.statusDraft?.color

  useLayoutEffect(() => {
    const toCard = ({ left, top, height: tall }: Cell) => ({ x: left - width / 2, y: height / 2 - top - tall / 2 })
    draw.current = (current) => {
      current.setStrips(hasRolls ? [] : shown.map((option, index) => ({ ...toCard(cells[index] ?? area), length: strip, color: colorOf(option) })))
      current.setRolls(
      hasRolls
        ? COLORS.map((each, index) => {
            const { left, top, width: size } = rolls[index] ?? area
            // The chosen roll comes a little nearer.
            return { x: left + size / 2 - width / 2, y: height / 2 - top - size / 2, radius: size * (each === color ? 0.45 : 0.37), color: each }
          })
        : [],
      )
    }
    if (ribbons.current) draw.current(ribbons.current)
    engine?.changeShadows()
  })

  const root = useRef<HTMLDivElement>(null)
  // The focus goes to the first thing that the user does on each side of the card.
  const side = cut ? 'cut' : isWriting ? 'write' : 'pick'
  useEffect(() => {
    if (!isOpen) return
    const wanted = { pick: '[aria-pressed="true"], button', write: 'input', cut: '.ribbon-pick' }[side]
    const [selected = null] = [...(root.current?.querySelectorAll<HTMLElement>(wanted.split(', ')[0] ?? wanted) ?? [])]
    ;(selected ?? root.current?.querySelector<HTMLElement>(wanted))?.focus({ preventScroll: true })
  }, [isOpen, side])

  const pick = (option: StatusOptionView) => {
    if (cut) {
      playSound('strike')
      model.removeStatus(cut.statusId ?? '', option.status ?? 'UNREAD')
      return
    }
    if (option.statusId) model.setCustomStatus(option.statusId)
    else if (option.status) model.setStatus(option.status)
    onClose()
  }
  const remove = () => {
    const option = statuses.find(({ statusId }) => statusId && statusId === view.statusDraft?.statusId)
    if (!option) return
    if (option.bookCount > 0) setCut(option)
    else {
      playSound('strike')
      model.removeStatus(option.statusId ?? '', 'UNREAD')
    }
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step || event.target instanceof HTMLInputElement) return
    const all = [...(root.current?.querySelectorAll<HTMLElement>('.ribbon-pick') ?? [])]
    const current = all.findIndex((each) => each === document.activeElement)
    if (current >= 0) all[(current + step + all.length) % all.length]?.focus({ preventScroll: true })
    event.preventDefault()
  }
  const at = ({ left, top, width: wide, height: tall }: Cell): CSSProperties => ({ left: left * unit, top: top * unit, width: wide * unit, height: tall * unit })
  return (
    <PaperLayer
      engine={engine}
      className="ribbon-card"
      isOpen={isOpen}
      rect={rect}
      unit={unit}
      z={CARD_Z}
      home={(): ScreenPose => ({ x: rect.left + rect.width * 0.6, y: window.innerHeight + rect.height * 0.62, scale: 1, angle: 0.13, z: CARD_Z })}
      build={build}
      onGone={onGone}
      style={{ '--mm': `${String(unit)}px` } as CSSProperties}
    >
      <div ref={root} data-scale role="dialog" aria-label={isWriting ? 'Ribbon of your own' : 'Ribbons'} className="ribbon-card-text" style={{ '--mm': `${String(unit)}px` } as CSSProperties} onKeyDown={onKeyDown}>
        {!isWriting && <h3>Ribbons</h3>}
        {isWriting && draft && (
          <div className="ribbon-write">
            <input
              type="text"
              aria-label="Name of the ribbon"
              aria-invalid={!!draft.nameProblem}
              aria-describedby="ribbon-note"
              placeholder="Name"
              autoComplete="off"
              enterKeyHint="done"
              dir="auto"
              readOnly={draft.isSaving || !!cut}
              value={draft.name}
              onChange={(event) => {
                model.typeStatusName(event.target.value)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) model.saveStatus()
              }}
            />
            <p id="ribbon-note" aria-live="polite" data-problem={!!(draft.nameProblem ?? draft.colorProblem)}>
              {cut
                ? `${cut.bookCount === 1 ? '1 book has' : `${String(cut.bookCount)} books have`} this ribbon. Pick the ribbon that they get.`
                : (draft.nameProblem ?? draft.colorProblem ?? (draft.isSaving ? 'Winding the ribbon…' : 'Pick a roll for the color.'))}
            </p>
          </div>
        )}
        {!hasRolls &&
          shown.map((option, index) => (
            <div key={option.statusId ?? option.status} className="ribbon-row" style={at(cells[index] ?? area)}>
              <button
                type="button"
                className="ribbon-pick"
                aria-pressed={cut ? undefined : option.isSelected}
                title={option.name}
                style={{ paddingLeft: (strip + (isNarrow ? SHORT_GAP : GAP)) * unit }}
                onClick={() => {
                  pick(option)
                }}
              >
                {!engine && <i style={{ background: colorOf(option) }} />}
                <span dir="auto">{option.name}</span>
              </button>
              {option.statusId && !cut && (
                <button
                  type="button"
                  className="paper-word"
                  data-quiet
                  aria-label={`Change the ribbon ${option.name}`}
                  onClick={() => {
                    model.editStatus(option.statusId ?? '')
                  }}
                >
                  edit
                </button>
              )}
            </div>
          ))}
        {hasRolls &&
          COLORS.map((each, index) => (
            <button
              key={each}
              type="button"
              className="ribbon-roll"
              aria-label={`Color ${String(index + 1)} of ${String(COLORS.length)}`}
              aria-pressed={each === color}
              style={{ ...at(rolls[index] ?? area), ...(engine ? {} : { background: each }) }}
              onClick={() => {
                playSound('ribbon')
                model.chooseStatusColor(each)
              }}
            />
          ))}
        <footer>
          {isWriting ? (
            <>
              {!cut && (
                <button type="button" className="paper-word" onClick={() => { model.saveStatus() }}>
                  Save
                </button>
              )}
              <button type="button" className="paper-word" data-quiet onClick={() => { if (cut) setCut(null); else model.cancelStatus() }}>
                Cancel
              </button>
              {draft?.statusId && !cut && (
                <button type="button" className="paper-word" data-quiet onClick={remove}>
                  Cut it off
                </button>
              )}
            </>
          ) : statusLimitReason ? (
            <p>{statusLimitReason}</p>
          ) : (
            <button type="button" className="paper-word" onClick={() => { model.writeStatus() }}>
              New ribbon
            </button>
          )}
          {!isWriting && (
            <button type="button" className="paper-word" data-quiet onClick={onClose}>
              Close
            </button>
          )}
        </footer>
      </div>
    </PaperLayer>
  )
}

function colorOf({ status, color }: StatusOptionView): string {
  return color ?? tokens[`color.ribbon.${(status ?? 'UNREAD').toLowerCase()}` as 'color.ribbon.unread']
}
