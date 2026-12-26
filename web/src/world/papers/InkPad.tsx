import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react'
import { Mesh, PlaneGeometry } from 'three'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { PaperLayer, type PaperParts } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import { digitOf, FACES, StepCounter, type RatingStamp } from './RatingStamp.ts'
import type { Rect } from './rect.ts'
import { PAD, PAD_MM, PAGE_Z } from './StampTool.ts'

/** The pad comes and goes in front of the cover, which can turn at the same time. The edge of a large cover comes up to a depth of 600. */
const HOME_Z = 900
/** The dark air at the edge of the pad ends this far from it. The lamp is at the upper right, so it is a little wider at the lower left. */
const CONTACT_MM = 1.9

/** The hand lifts the pad off the page before it takes it to the side, because the cover can turn at the same time. */
const offThePage = (value: number) => ({ across: value, deep: Math.min(1, value ** 4) })

/** The ink pad with the stamp. It lies on the pocket of the card while the reader writes a line. */
export function InkPad({ engine, stamp, isOpen, pocket, unit }: { engine: Engine; stamp: RatingStamp; isOpen: boolean; pocket: Rect; unit: number }) {
  const size = { width: PAD.width * unit, height: PAD.height * unit }
  const rect: Rect = { left: pocket.left + pocket.width * 0.84 - size.width / 2, top: pocket.top + (pocket.height - size.height) / 2, ...size }
  const x = rect.left + rect.width / 2
  const y = rect.top + rect.height / 2
  useEffect(() => {
    if (isOpen) engine.stamp.waitAt({ x, y }, unit)
  }, [engine, isOpen, x, y, unit])
  const [build] = useState(() => (materials: Materials): PaperParts => {
    const parts = createPad(materials)
    return {
      ...parts,
      isLevel: true,
      route: offThePage,
      onPlace: (offsetX, offsetY, z) => {
        engine.stamp.follow(offsetX, offsetY, z)
      },
    }
  })
  return (
    <PaperLayer
      engine={engine}
      className="ink-pad"
      isOpen={isOpen}
      rect={rect}
      unit={unit}
      z={PAGE_Z}
      home={(): ScreenPose => ({ x: x - rect.width, y: window.innerHeight + 160, scale: 1, angle: -0.2, z: HOME_Z })}
      build={build}
      onGone={() => {
        engine.stamp.waitAt(null, unit)
      }}
    >
      <Wheel stamp={stamp} />
    </PaperLayer>
  )
}

/** The way of a finger and of the mouse wheel for one face, in CSS pixels. One notch of a mouse is 3 lines or about 100 pixels. */
const DRAG_PX = 16
const SCROLL_PX = 100
const LINE_PX = 34

/**
 * The brass wheel for the quarters. The complete pad is its place for the finger, because the wheel alone is too small. A
 * click turns it to the next face. The mouse wheel, a drag, and the arrows turn it in both directions.
 */
function Wheel({ stamp }: { stamp: RatingStamp }) {
  const { face } = useSyncExternalStore(stamp.subscribe, stamp.snapshot)
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; steps: StepCounter; hasTurned: boolean } | null>(null)
  useEffect(() => {
    const { current } = root
    if (!current) return
    const steps = new StepCounter(SCROLL_PX)
    // React listens to the mouse wheel in a passive way, and then the page scrolls or zooms.
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return
      event.preventDefault()
      stamp.turn(steps.add(event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : LINE_PX), event.timeStamp))
    }
    current.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      current.removeEventListener('wheel', onWheel)
    }
  }, [stamp])
  const focusFace = (index: number) => root.current?.querySelectorAll('button')[index]?.focus({ preventScroll: true })
  const turn = (steps: number) => {
    stamp.turn(steps)
    if (root.current?.contains(document.activeElement)) focusFace(stamp.state.face)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, ' ': 1, Enter: 1 }[event.key]
    const digit = digitOf(event.key)
    if (step) turn(step)
    else if (digit !== null) {
      stamp.stampNumber(digit)
      focusFace(stamp.state.face)
    } else return
    event.preventDefault()
  }
  const onPointerMove = ({ clientY, timeStamp, buttons }: PointerEvent) => {
    const { current } = drag
    if (!current || buttons === 0) return
    // The surface of the wheel follows the finger, and the next face comes from below.
    const steps = current.steps.add(current.y - clientY, timeStamp)
    current.y = clientY
    if (steps === 0) return
    current.hasTurned = true
    turn(steps)
  }
  return (
    <div
      ref={root}
      className="stamp-wheel"
      role="radiogroup"
      aria-label="Quarter"
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { y: event.clientY, steps: new StepCounter(DRAG_PX), hasTurned: false }
      }}
      onPointerMove={onPointerMove}
      onPointerCancel={() => {
        drag.current = null
      }}
      onClick={({ target }) => {
        const hasTurned = drag.current?.hasTurned
        drag.current = null
        // A pointer never reaches the faces, but a screen reader presses one of them.
        if (target instanceof HTMLButtonElement) turn(Number(target.value) - face)
        else if (!hasTurned) turn(1)
      }}
    >
      {FACES.map((text, index) => (
        <button key={text} type="button" role="radio" value={index} aria-label={text} aria-checked={index === face} tabIndex={index === face ? 0 : -1} />
      ))}
    </div>
  )
}

function createPad(materials: Materials): PaperParts {
  const { width, height } = PAD
  const tin = new SolidBuilder()
  const rim = 1.5
  tin.block({ x: -width / 2, y: -height / 2, z: 0, width, height, depth: 2.6, bevel: 0.9, grain: 'x', seed: 1 })
  for (const side of [-1, 1]) {
    tin.block({ x: -width / 2, y: side * (height / 2 - rim / 2) - rim / 2, z: 1, width, height: rim, depth: 3, bevel: 0.5, grain: 'x', seed: 2 })
    tin.block({ x: side * (width / 2 - rim / 2) - rim / 2, y: -height / 2, z: 1, width: rim, height, depth: 3, bevel: 0.5, grain: 'y', seed: 3 })
  }
  const felt = new SolidBuilder()
  felt.block({ x: -width / 2 + rim, y: -height / 2 + rim, z: 1, width: width - 2 * rim, height: height - 2 * rim, depth: PAD_MM - 1, bevel: 0.7, grain: 'x', seed: 4 })
  const under = new PlaneGeometry(width + 2 * CONTACT_MM, height + 2 * CONTACT_MM).translate(-0.5, -0.7, 0.1)
  const meshes = [new Mesh(under, materials.shade), new Mesh(tin.build(), materials.padTin), new Mesh(felt.build(), materials.padFelt)]
  for (const mesh of meshes.slice(1)) {
    mesh.castShadow = true
    mesh.receiveShadow = true
  }
  return {
    parts: meshes,
    dispose: () => {
      for (const { geometry } of meshes) geometry.dispose()
    },
  }
}
