import { createCutRibbonsViewModel, getStatusColors, type KeptThingView } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { tokens } from '../../design/design.ts'
import { shelfGatewayOf } from '../../gateway.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { useViewModel } from '../../useViewModel.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { PaperLayer, type PaperParts } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import type { CardModel, CardState, StatusOption } from './cardKind.ts'
import type { StatusWords } from './statusWords.ts'
import { CardRibbons, type Strip } from './Ribbons3D.ts'
import { createPaperSheet } from './Sheet3D.ts'
import { useKept } from './useKept.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { layOutRolls, layOutStrips, shareOfStrip, type Cell } from './swatches.ts'
import { RIBBON_CARD_Z } from '../depths.ts'

const COLORS = getStatusColors()
const createCutRibbons = (wing: string) => createCutRibbonsViewModel(shelfGatewayOf(wing))
/** The parts of the card in millimeters of the book. */
const EDGE = 6
const HEAD = 15
const FOOT = 13
/** The reason why there is no new ribbon takes two lines. */
const FOOT_WITH_REASON = 20
/** Three lines about the loss, and the two words below them. */
const FOOT_WITH_LOSS = 33
const ROW = 14.5
const STRIP = 15
const GAP = 5.5
/** A longer name is a little smaller, so two lines have space for it. */
const LONG_NAME = 16
/** The words under a list that scrolls. */
const MORE = 9
const ROLL = 17
/** The rolls start below the field for the name. */
const ROLLS_TOP = 48

interface RibbonCardProps {
  engine: Engine | null
  /** The library whose statuses are on the card. */
  wing: string
  words: StatusWords
  isOpen: boolean
  view: Pick<CardState, 'statuses' | 'statusLimitReason' | 'statusDraft'>
  model: CardModel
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
export function RibbonCard({ engine, wing, words, isOpen, view, model, rect, unit, onClose, onGone }: RibbonCardProps) {
  const width = rect.width / unit
  const height = rect.height / unit
  const ribbons = useRef<CardRibbons | null>(null)
  const draw = useRef<(card: CardRibbons) => void>(() => undefined)
  const [build] = useState(() => (materials: Materials): PaperParts => {
    const sheet = createPaperSheet(materials, width, height, materials.indexCard)
    if (!engine) throw new Error('There is no 3D scene.')
    const own = new CardRibbons(materials, engine.motor)
    own.onChange = () => {
      engine.changeShadows()
    }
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
  const [cut, setCut] = useState<StatusOption | null>(null)
  if (cut && !isWriting) setCut(null)

  const { statuses, statusLimitReason } = view
  const [kept, keptModel] = useViewModel(createCutRibbons, wing)
  /** The cut ribbons lie below the other ones, the newest one first. */
  const cuts: readonly KeptThingView[] = isWriting ? [] : [...kept.things].reverse()
  const [chosenCutId, setChosenCutId] = useState<string | null>(null)
  const chosenCut = cuts.find(({ id }) => id === chosenCutId) ?? null
  const isLoose = chosenCut !== null && kept.looseId === chosenCut.id
  /** The ribbon that the user sewed on last. Its stitches stay until the card is away. */
  const [sewnId, setSewnId] = useState<string | null>(null)
  const isSewn = sewnId !== null && statuses.some(({ statusId }) => statusId === sewnId)
  const [said, setSaid] = useState('')
  const reason = words.notice(kept.notice) ?? statusLimitReason
  const foot = isLoose ? FOOT_WITH_LOSS : reason && !isWriting ? FOOT_WITH_REASON : FOOT
  const area = { left: EDGE, top: HEAD, width: width - 2 * EDGE, height: height - HEAD - foot }
  const builtIn = statuses.filter(({ status }) => status)
  const shown = cut ? builtIn : statuses
  const count = shown.length + cuts.length
  const list = layOutStrips(count, cut ? { ...area, top: ROLLS_TOP, height: height - ROLLS_TOP - FOOT } : area, ROW, MORE)
  /** How far the list is scrolled, in millimeters. */
  const [scrolled, setScrolled] = useState(0)
  const scroll = list.isLong ? scrolled : 0
  const below = count - Math.round(scroll / list.row) - list.visible
  const rolls = layOutRolls(COLORS.length, { left: EDGE, top: ROLLS_TOP, width: width - 2 * EDGE, height: height - ROLLS_TOP - FOOT - 2 }, ROLL)
  const hasRolls = isWriting && !cut
  const color = view.statusDraft?.color

  const stripAt = (index: number, color: string): Strip => ({
    x: list.area.left - width / 2,
    y: height / 2 - list.area.top - (index + 0.5) * list.row + scroll,
    length: STRIP * shareOfStrip(list, index, scroll),
    color,
  })
  useLayoutEffect(() => {
    draw.current = (current) => {
      const strips = [
        ...shown.map((option, index) => ({ ...stripAt(index, colorOf(option)), isSewn: sewnId !== null && option.statusId === sewnId })),
        ...cuts.map((thing, index) => ({ ...stripAt(shown.length + index, thing.color ?? ''), isCut: true })),
      ]
      current.setStrips(hasRolls ? [] : strips.filter(({ length }) => length > 0))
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
  const rows = useRef<HTMLDivElement>(null)
  const scrollTo = (top: number, isSmooth = true) => {
    rows.current?.scrollTo({ top: top * list.row * unit, behavior: isSmooth && !prefersReducedMotion() ? 'smooth' : 'auto' })
  }
  /** The keyboard comes to a row that isn't in the visible part. */
  const reveal = (index: number) => {
    const first = Math.round(scroll / list.row)
    if (index < first) scrollTo(index, false)
    else if (index >= first + list.visible) scrollTo(index - list.visible + 1, false)
  }
  /** The ribbon that the user throws away now, with its last place on the card. */
  const leaving = useRef<{ id: string; name: string; strip: Strip } | null>(null)
  const sewnAt = statuses.findIndex(({ statusId }) => statusId && statusId === sewnId)
  const latest = useRef({ reveal, sewnAt, words })
  useLayoutEffect(() => {
    latest.current = { reveal, sewnAt, words }
  })
  useEffect(() => {
    if (!isSewn) return
    latest.current.reveal(latest.current.sewnAt)
    ribbons.current?.sew(latest.current.words.hasNeedle)
    playSound('ribbon')
  }, [isSewn])
  const tornNumber = kept.lastTorn?.number
  useEffect(() => {
    const gone = leaving.current
    if (tornNumber === undefined || !gone) return
    leaving.current = null
    ribbons.current?.drop({ ...gone.strip, isCut: true })
    playSound('strike')
    setSaid(latest.current.words.thrown(gone.name))
    root.current?.querySelector<HTMLElement>('.ribbon-pick')?.focus({ preventScroll: true })
  }, [tornNumber])
  /** The server has the ribbon, and doesn't throw one away now. */
  const isReady = ({ isSaved }: KeptThingView) => isSaved && kept.tearingId == null
  const sewOn = (thing: KeptThingView) => {
    if (!isReady(thing)) return
    const { id, name } = thing
    keptModel.bringBack(id)
    setSewnId(id)
    setChosenCutId(null)
    setSaid(words.joined(name))
    root.current?.querySelector<HTMLElement>('.ribbon-pick')?.focus({ preventScroll: true })
  }
  // The focus goes to the first thing that the user does on each side of the card.
  const side = cut ? 'cut' : isWriting ? 'write' : 'pick'
  useEffect(() => {
    if (!isOpen) return
    const wanted = { pick: '[aria-pressed="true"], button', write: 'input', cut: '.ribbon-pick' }[side]
    const [selected = null] = [...(root.current?.querySelectorAll<HTMLElement>(wanted.split(', ')[0] ?? wanted) ?? [])]
    ;(selected ?? root.current?.querySelector<HTMLElement>(wanted))?.focus({ preventScroll: true })
  }, [isOpen, side])

  const pick = (option: StatusOption) => {
    if (cut) {
      playSound('strike')
      model.removeStatus(cut.statusId ?? '', option.status ?? 'NOT_STARTED')
      return
    }
    if (option.statusId) model.setCustomStatus(option.statusId)
    else if (option.status) model.setStatus(option.status)
    onClose()
  }
  const remove = () => {
    const option = statuses.find(({ statusId }) => statusId && statusId === view.statusDraft?.statusId)
    if (!option) return
    if (option.count > 0) setCut(option)
    else {
      playSound('strike')
      model.removeStatus(option.statusId ?? '', 'NOT_STARTED')
    }
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && isLoose) {
      keptModel.fasten()
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (event.key === 'Escape' && cut) {
      // One step back. The card itself stays.
      setCut(null)
      event.preventDefault()
      event.stopPropagation()
      return
    }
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
      z={RIBBON_CARD_Z}
      // From the right side. From below, the card would go through the floor in a high window.
      home={(): ScreenPose => ({ x: window.innerWidth + rect.width * 0.62, y: rect.top + rect.height * 0.56, scale: 1, angle: 0.13, z: RIBBON_CARD_Z })}
      build={build}
      onGone={onGone}
      style={{ '--mm': `${String(unit)}px` } as CSSProperties}
    >
      <div ref={root} data-scale role="dialog" aria-label={isWriting ? words.own() : words.title()} className="ribbon-card-text" style={{ '--mm': `${String(unit)}px` } as CSSProperties} onKeyDown={onKeyDown}>
        {!isWriting && <h3>{words.title()}</h3>}
        {isWriting && draft && (
          <div className="ribbon-write">
            <input
              type="text"
              aria-label={words.name()}
              aria-invalid={!!draft.nameProblem}
              aria-describedby="ribbon-note"
              placeholder={t('status.name-hint')}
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
                ? words.used(cut.count)
                : (draft.nameProblem ?? draft.colorProblem ?? (draft.isSaving ? words.saving() : words.color()))}
            </p>
          </div>
        )}
        {!hasRolls && (
          <div
            ref={rows}
            className="ribbon-rows"
            data-long={list.isLong}
            style={at(list.area)}
            onScroll={(event) => {
              setScrolled(event.currentTarget.scrollTop / unit)
            }}
          >
            {shown.map((option, index) => (
              <div
                key={option.statusId ?? option.status}
                className="ribbon-row"
                style={{ height: list.row * unit }}
                onFocus={() => {
                  reveal(index)
                }}
              >
                <button
                  type="button"
                  className="ribbon-pick"
                  aria-pressed={cut ? undefined : option.isSelected}
                  title={option.name}
                  style={{ paddingLeft: (STRIP + GAP) * unit }}
                  onClick={() => {
                    pick(option)
                  }}
                >
                  {!engine && <i style={{ background: colorOf(option) }} />}
                  <span dir="auto" data-long={option.name.length > LONG_NAME}>{option.name}</span>
                </button>
                {option.statusId && !cut && (
                  <button
                    type="button"
                    className="paper-word"
                    data-quiet
                    aria-label={words.change(option.name)}
                    onClick={() => {
                      model.editStatus(option.statusId ?? '')
                    }}
                  >
                    {t('status.change')}
                  </button>
                )}
              </div>
            ))}
            {cuts.map((thing, index) => (
              <div
                key={thing.id}
                className="ribbon-row"
                data-cut
                style={{ height: list.row * unit }}
                onFocus={() => {
                  reveal(shown.length + index)
                }}
              >
                <button
                  type="button"
                  className="ribbon-pick"
                  aria-pressed={thing.id === chosenCut?.id}
                  aria-label={words.cut(thing.name, thing.bookCount)}
                  title={thing.name}
                  aria-disabled={!isReady(thing)}
                  style={{ paddingLeft: (STRIP + GAP) * unit }}
                  onClick={() => {
                    if (!isReady(thing)) return
                    keptModel.fasten()
                    setChosenCutId(thing.id === chosenCut?.id ? null : thing.id)
                  }}
                >
                  {!engine && <i style={{ background: thing.color ?? '' }} />}
                  <span dir="auto" data-long={thing.name.length > LONG_NAME}>{thing.name}</span>
                  <small>{words.cutItems(thing.bookCount)}</small>
                </button>
                <button type="button" className="paper-word" aria-label={words.joinSpoken(thing.name)} aria-disabled={!isReady(thing)} onClick={() => { sewOn(thing) }}>
                  {words.join()}
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="visually-hidden" aria-live="polite">{said}</p>
        {!hasRolls && list.isLong && (
          <button
            type="button"
            className="paper-word ribbon-more"
            data-quiet
            style={{ top: (list.area.top + list.area.height) * unit, height: MORE * unit }}
            onClick={() => {
              scrollTo(below > 0 ? Math.round(scroll / list.row) + list.visible : 0)
            }}
          >
            {below > 0 ? t('status.more-below', { count: below }) : t('status.back-up')}
          </button>
        )}
        {hasRolls &&
          COLORS.map((each, index) => (
            <button
              key={each}
              type="button"
              className="ribbon-roll"
              aria-label={t('status.color.spoken', { number: index + 1, count: COLORS.length })}
              aria-pressed={each === color}
              style={{ ...at(rolls[index] ?? area), ...(engine ? {} : { background: each }) }}
              onClick={() => {
                playSound('ribbon')
                model.chooseStatusColor(each)
              }}
            />
          ))}
        <footer data-loose={isLoose}>
          {chosenCut ? (
            <>
              {isLoose && <p data-problem>{words.lost(chosenCut.name)}</p>}
              <button
                type="button"
                className="paper-word"
                aria-disabled={!isReady(chosenCut)}
                onClick={() => {
                  if (!isReady(chosenCut)) return
                  if (!isLoose) {
                    keptModel.loosen(chosenCut.id)
                    return
                  }
                  leaving.current = { id: chosenCut.id, name: chosenCut.name, strip: stripAt(shown.length + cuts.indexOf(chosenCut), chosenCut.color ?? '') }
                  keptModel.tearOff(chosenCut.id)
                }}
              >
                {isLoose ? t('ribbon.cut.throw.really') : t('ribbon.cut.throw')}
              </button>
              {isLoose && (
                <button type="button" className="paper-word" data-quiet onClick={() => { keptModel.fasten() }}>
                  {t('ribbon.cut.keep')}
                </button>
              )}
            </>
          ) : isWriting ? (
            <>
              {!cut && (
                <button type="button" className="paper-word" aria-label={words.save()} onClick={() => { model.saveStatus() }}>
                  {t('card.form.save')}
                </button>
              )}
              <button type="button" className="paper-word" data-quiet aria-label={cut ? words.keep() : t('card.form.leave.spoken')} onClick={() => { if (cut) setCut(null); else model.cancelStatus() }}>
                {cut ? t('status.keep') : t('card.form.leave')}
              </button>
              {draft?.statusId && !cut && (
                <button type="button" className="paper-word" data-quiet onClick={remove}>
                  {words.cutOff()}
                </button>
              )}
            </>
          ) : reason ? (
            <p>{reason}</p>
          ) : (
            <button type="button" className="paper-word" onClick={() => { model.writeStatus() }}>
              {words.create()}
            </button>
          )}
          {!isWriting && !isLoose && (
            <button type="button" className="paper-word" data-quiet aria-label={words.putAway()} onClick={onClose}>
              {t('status.put-away')}
            </button>
          )}
        </footer>
      </div>
    </PaperLayer>
  )
}

function colorOf({ status, color }: StatusOption): string {
  return color ?? tokens[`color.ribbon.${(status ?? 'NOT_STARTED').toLowerCase()}` as 'color.ribbon.not_started']
}
