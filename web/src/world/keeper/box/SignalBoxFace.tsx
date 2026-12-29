import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import type { Engine } from '../../Engine.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { onlyOnce } from '../papers/onlyOnce.ts'
import { CRANK, FACE, knobAt, LAMPS, LETTER, LEVER_MODES, modeBeside, onFace, PAPERS, SLOT, SLOTS, unitFromNear, WHEEL, type BoxPaperName, type LeverMode } from './boxPlan.ts'
import { BoxKnown } from './BoxKnown.tsx'
import { BoxRules } from './BoxRules.tsx'
import { BoxSlip } from './BoxSlip.tsx'
import { BoxStrip } from './BoxStrip.tsx'
import { askingText, boxLabel, lampsLabel, lampSpoken, leverLabel, leverSpoken, modeName, readStripWord, testStatus, testWord } from './boxWords.ts'
import { knownLabel, rulesLabel, stepsStatus, stepsTitle } from './listWords.ts'
import type { SignalBoxControls } from './useSignalBox.ts'
import './box.css'

/** The parts of the face that the reader uses, in millimeters. */
const LEVER_AREA = { left: FACE.left, right: LAMPS.first - LAMPS.step / 2 - 1, low: knobAt(0) - 11, high: knobAt(2) + 11 }
const CRANK_AREA = { left: CRANK.x - CRANK.disc - 3, right: FACE.right, low: CRANK.word - LETTER, high: WHEEL.y + WHEEL.radius + 2 }
const areaOf = (name: BoxPaperName) => ({ left: SLOTS[name].x - SLOTS[name].width / 2, right: SLOTS[name].x + SLOTS[name].width / 2, low: SLOT.y - 24, high: SLOT.y + 3 })

/** What the reader does with the signal box from near. The 3D scene draws the box, and these areas lie over its parts. Without the scene, they are a plain page. */
export function SignalBoxFace({ engine, side, box, isStill, screen, announce }: { engine: Engine | null; side: KeeperSide | null; box: SignalBoxControls; isStill: boolean; screen: { width: number; height: number }; announce: (text: string) => void }) {
  const { view, mode, offered, isNear, isCovered } = box
  const { test } = view
  const status = test.hasReport ? testStatus(test.lamps) : test.isRunning ? askingText() : ''
  const latest = useRef<string | null>(null)
  const spoken = leverSpoken(mode, offered)
  useEffect(() => {
    // The first words are the ones of the lever that gets the focus.
    if (latest.current !== null && latest.current !== spoken && isNear) announce(spoken)
    latest.current = isNear ? spoken : null
  }, [spoken, isNear, announce])
  const lever = useRef<HTMLDivElement>(null)
  const tongues = useRef<Partial<Record<BoxPaperName, HTMLButtonElement | null>>>({})
  const { paper, hasSlip } = box
  const wasOpen = useRef({ paper, hasSlip })
  useEffect(() => {
    // The paper that goes had the focus, so the part of the box that brought it gets it back.
    if (wasOpen.current.paper !== null && paper === null) (tongues.current[wasOpen.current.paper] ?? lever.current)?.focus({ preventScroll: true })
    else if (wasOpen.current.hasSlip && !hasSlip && !document.activeElement?.closest('.signal-box')) lever.current?.focus({ preventScroll: true })
    wasOpen.current = { paper, hasSlip }
  }, [paper, hasSlip])
  const isUsable = isNear && !isCovered
  useEffect(() => {
    if (isUsable) lever.current?.focus({ preventScroll: true })
  }, [isUsable])
  if (!isNear) return null
  const place = (area: Parameters<typeof onFace>[0]): CSSProperties | undefined => (engine ? onFace(area, screen) : undefined)
  const hasPaper = (name: BoxPaperName) => (name === 'STRIP' ? box.hasStrip : view.domain != null)
  const nameOf = (name: BoxPaperName) => (name === 'RULES' ? rulesLabel() : name === 'KNOWN' ? knownLabel() : test.hasReport || !box.steps ? readStripWord() : `${stepsTitle()}: ${stepsStatus(box.steps)}`)
  const now = mode === null ? 0 : LEVER_MODES.indexOf(mode)
  const onKey = (event: KeyboardEvent) => {
    onlyOnce(event)
    if (event.repeat) return
    const step = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1 : null
    if (event.key === 'Enter' && offered !== null) box.confirm()
    else if (step !== null) {
      const next = modeBeside(offered ?? mode ?? 'OFF', step)
      // One step back from the first motion is the way back of the lever.
      if (next !== null && next === mode) box.close()
      else if (next !== null) box.offer(next)
    } else return
    event.preventDefault()
    event.stopPropagation()
  }
  return (
    <>
    <div className="signal-box" data-layer data-plain={!engine} data-still={isStill} role="group" aria-label={boxLabel()} style={{ '--mm': `${String(unitFromNear(screen))}px` } as CSSProperties}>
      {!engine && <h2>{boxLabel()}</h2>}
      {isUsable && <>
      <div className="signal-box-lever" style={place(LEVER_AREA)} role="slider" tabIndex={0} aria-label={leverLabel()} aria-orientation="vertical" aria-valuemin={0} aria-valuemax={LEVER_MODES.length - 1} aria-valuenow={now} aria-valuetext={spoken} aria-disabled={box.isMoving} ref={lever} onKeyDown={onKey} {...pullOf(box, screen)}>
        {!engine && LEVER_MODES.map((each) => <button key={each} type="button" tabIndex={-1} className="paper-word" aria-hidden data-chosen={each === (offered ?? mode)} onClick={() => { box.offer(each) }}>{modeName(each)}</button>)}
      </div>
      <button type="button" className="signal-box-crank" style={place(CRANK_AREA)} aria-disabled={test.isRunning} onKeyDown={onlyOnce} onClick={() => { if (!test.isRunning) box.test() }}>
        <span className={engine ? 'visually-hidden' : undefined}>{testWord()}</span>
      </button>
      <ul className={engine ? 'visually-hidden' : 'signal-box-lamps'} aria-label={lampsLabel()}>
        {test.lamps.map((lamp) => <li key={lamp.check} data-light={lamp.light}>{lampSpoken(lamp)}</li>)}
      </ul>
      {PAPERS.map((name) => hasPaper(name) && (
        <button key={name} type="button" className="signal-box-paper" data-paper={name} ref={(element) => { tongues.current[name] = element }} style={place(areaOf(name))} onKeyDown={onlyOnce} onClick={() => { box.take(name) }}>
          <span className={engine ? 'visually-hidden' : undefined}>{nameOf(name)}</span>
        </button>
      ))}
      </>}
      <p role="status" className={engine ? 'visually-hidden' : undefined}>{status}</p>
    </div>
      <BoxSlip engine={engine} side={side} box={box} screen={screen} />
      <BoxRules engine={engine} side={side} box={box} screen={screen} announce={announce} />
      <BoxKnown engine={engine} side={side} box={box} screen={screen} />
      <BoxStrip engine={engine} side={side} box={box} screen={screen} announce={announce} />
    </>
  )
}

/** A press on a position, or a pull at the lever to it, is the first motion. */
function pullOf(box: SignalBoxControls, screen: { width: number; height: number }) {
  const at = (event: PointerEvent): LeverMode => {
    const heights = LEVER_MODES.map((_, index) => onFace({ left: 0, right: 0, low: knobAt(index), high: knobAt(index) }, screen).top)
    const away = heights.map((height) => Math.abs(event.clientY - height))
    return LEVER_MODES[away.indexOf(Math.min(...away))] ?? 'OFF'
  }
  const pull = (event: PointerEvent) => {
    const next = at(event)
    if (next === box.offered) return
    if (next !== box.mode) box.offer(next)
  }
  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0 || (event.target as Element).closest('button')) return
      event.currentTarget.setPointerCapture(event.pointerId)
      pull(event)
    },
    onPointerMove: (event: PointerEvent) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) pull(event) },
  }
}
