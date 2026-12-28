import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Engine } from '../Engine.ts'
import type { Framing } from '../framing.ts'
import { useNight } from '../useNight.ts'
import { CARD, NOTE, planDoor } from './doorPlan.ts'
import { nameOf } from './friendRoom.ts'
import type { DoorPaper, SlidingDoor } from './SlidingDoor.ts'
import { say } from '../../texts/texts.ts'
import type { Visit } from './useVisit.ts'
import '../papers/papers.css'
import './door.css'

/** After this time without an answer, the card says that the door waits. */
const PATIENCE_MS = 2000

/** The words on the card in the holder and on the note with the reason. */
export function DoorPapers({ engine, door, visit, framing }: { engine: Engine | null; door: SlidingDoor | null; visit: Visit; framing: Framing }) {
  const { visit: view, refusal, isActive, isWaiting } = visit
  const { address, phase } = view
  const [isLong, setIsLong] = useState(false)
  if (!isWaiting && isLong) setIsLong(false)
  useEffect(() => {
    if (!isWaiting) return
    const timer = setTimeout(() => {
      setIsLong(true)
    }, PATIENCE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [isWaiting])
  // The papers keep their words until the door is out of the window and the note is gone.
  const [host, setHost] = useState({ name: '', address: '' })
  if (address && (host.address !== address || host.name !== nameOf(view))) setHost({ name: nameOf(view), address })
  const [reason, setReason] = useState(refusal)
  if (refusal && refusal !== reason) setReason(refusal)
  const isBrief = !isActive && (host.address !== '' || reason !== null)
  if (isBrief) {
    setHost({ name: '', address: '' })
    setReason(null)
  }
  const note = useRef<HTMLDivElement>(null)
  const isRefused = refusal !== null
  useEffect(() => {
    if (isRefused) note.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [isRefused])
  if (!isActive) return null
  const { cardUnit } = planDoor(framing)
  const letters = host.address.length
  return (
    <>
      <DoorSheet engine={engine} door={door} paper="card" size={CARD} unit={cardUnit} className="door-card" isInert>
        <p className="door-of">Library of</p>
        <p className="door-name" dir="auto" data-long={host.name.length > 22}>{host.name}</p>
        <p className="door-address" data-long={letters > 200 ? 3 : letters > 90 ? 2 : letters > 32 ? 1 : 0}>{host.address}</p>
        {isLong && !isRefused && phase === 'WAITING' && <p className="door-pencil">Waiting for an answer</p>}
      </DoorSheet>
      {reason && (
        <DoorSheet engine={engine} door={door} paper="note" size={NOTE} unit={cardUnit} className="door-note" isInert={!isRefused} role="group" label="Note on the door">
          <div ref={note}>
            <p role={isRefused ? 'alert' : undefined}>{say(reason.message)}</p>
            <p className="door-ways">
              {reason.canTryAgain && (
                <button
                  type="button"
                  onClick={() => {
                    door?.rattle()
                    visit.tryAgain()
                  }}
                >
                  Knock again
                </button>
              )}
              <button type="button" onClick={visit.goHome}>
                Take the card back
              </button>
            </p>
          </div>
        </DoorSheet>
      )}
    </>
  )
}

interface DoorSheetProps {
  engine: Engine | null
  door: SlidingDoor | null
  paper: DoorPaper
  size: { width: number; height: number }
  /** CSS pixels for one millimeter of the paper. */
  unit: number
  className: string
  isInert: boolean
  role?: string
  label?: string
  children: ReactNode
}

/** The words of a paper that ride on it. Each frame of a motion moves both. */
function DoorSheet({ engine, door, paper, size, unit, className, isInert, role, label, children }: DoorSheetProps) {
  const element = useRef<HTMLDivElement>(null)
  const isNight = useNight(engine)
  const [width, height] = [size.width * unit, size.height * unit]
  useLayoutEffect(
    () =>
      door?.listen(paper, ({ x, y, scale, angle }) => {
        const { current } = element
        if (!current) return
        // Outside of the window, the words of the card are gone for a screen reader. The note keeps the focus on its way.
        current.style.visibility = paper === 'card' && x - width / 2 > window.innerWidth ? 'hidden' : 'visible'
        current.style.transform = `translate(${(x - width / 2).toFixed(2)}px, ${(y - height / 2).toFixed(2)}px) rotate(${angle.toFixed(5)}rad) scale(${(scale / unit).toFixed(5)})`
      }),
    [door, paper, unit, width, height],
  )
  return (
    <div
      ref={element}
      className={`paper door-paper ${className}`}
      data-layer={!isInert || undefined}
      data-night={isNight}
      data-plain={!door}
      role={role}
      aria-label={label}
      inert={isInert}
      style={{ width, height, '--u': `${String(unit)}px` } as CSSProperties}
    >
      {children}
    </div>
  )
}
