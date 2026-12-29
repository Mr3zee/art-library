import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PCFShadowMap } from 'three'
import { onLetters, tokens } from '../design/design.ts'
import { Engine } from './Engine.ts'
import { frameRoom } from './framing.ts'
import { allLetters, oneOf } from './hasNewLetter.ts'
import { EYE_TONE_MAPPING } from './materials/eye.ts'
import type { Room, Shape } from './room.ts'
import type { RoomDescription } from './rooms/RoomDescription.ts'
import { exposeForTests } from './testScript.ts'
import { useQuality } from './useQuality.ts'

/** React Three Fiber looks for objects under the pointer. The room does this itself, one time for each frame. */
const noEvents = () => ({ enabled: false, priority: 0 })

interface EngineOwnerProps {
  /** The room in the view. The engine changes it itself, see `Engine.enterRoom`. */
  description: RoomDescription
  shape: Shape
  /** The computer of the tests has no graphics card. */
  isSlow: boolean
  onEngine: (engine: Engine | null) => void
  onLost: (isLost: boolean) => void
}

interface StageProps extends EngineOwnerProps {
  engine: Engine | null
  room: Room
  /** The pixels for one CSS pixel. */
  maxPixelRatio: number
  /** The first frames can be incomplete, so the canvas isn't visible at once. */
  isShown: boolean
}

/**
 * The canvas of the room. It draws a frame only when the engine asks for one. Each render of the canvas draws one too, so the news of the page,
 * for example the friends that it asks for each 5 minutes, must not render it.
 */
export const Stage = memo(function Stage({ engine, room, maxPixelRatio, isShown, ...owner }: StageProps) {
  useQuality(engine, maxPixelRatio)
  return (
    <Canvas
      aria-hidden
      className="room"
      data-shown={isShown}
      frameloop="demand"
      dpr={maxPixelRatio}
      events={noEvents}
      resize={{ scroll: false, debounce: 0 }}
      shadows={{ type: PCFShadowMap, autoUpdate: false }}
      // `Picture` has the smooth edges.
      gl={{ antialias: false, alpha: false, stencil: false, powerPreference: 'default', toneMapping: EYE_TONE_MAPPING }}
    >
      <EngineOwner {...owner} />
      {engine && <Frames engine={engine} room={room} />}
    </Canvas>
  )
})

/** Creates the engine for the renderer, and a new one after the graphics card lost its data. */
function EngineOwner({ description, shape, isSlow, onEngine, onLost }: EngineOwnerProps) {
  const renderer = useThree((state) => state.gl)
  const [hasContext, setHasContext] = useState(true)
  const latest = useRef(description)
  useLayoutEffect(() => {
    latest.current = description
  }, [description])
  useLayoutEffect(() => {
    if (!hasContext) return
    const engine = new Engine(renderer, latest.current, shape, isSlow)
    exposeForTests(engine)
    onEngine(engine)
    const stopLetters = onLetters((letters) => { engine.lettersChanged(letters === null ? allLetters : oneOf(letters)) })
    return () => {
      stopLetters()
      onEngine(null)
      engine.dispose()
    }
  }, [renderer, hasContext, shape, isSlow, onEngine])
  useEffect(() => {
    const canvas = renderer.domElement
    const change = (event: Event) => {
      // All data on the graphics card is gone, so the next context needs a new engine.
      const isRestored = event.type === 'webglcontextrestored'
      setHasContext(isRestored)
      onLost(!isRestored)
    }
    canvas.addEventListener('webglcontextlost', change)
    canvas.addEventListener('webglcontextrestored', change)
    return () => {
      canvas.removeEventListener('webglcontextlost', change)
      canvas.removeEventListener('webglcontextrestored', change)
    }
  }, [renderer, onLost])
  return null
}

/** Connects the engine to the canvas: its frames, its camera, and its size. */
function Frames({ engine, room }: { engine: Engine; room: Room }) {
  const scene = useThree((state) => state.scene)
  const set = useThree((state) => state.set)
  const invalidate = useThree((state) => state.invalidate)
  const { width, height } = useThree((state) => state.size)
  const ratio = useThree((state) => state.viewport.dpr)
  useLayoutEffect(() => {
    set({ camera: engine.rig.camera })
    return engine.attach(scene, invalidate)
  }, [engine, scene, set, invalidate])
  useLayoutEffect(() => {
    engine.frame(frameRoom(width, height, room, tokens))
  }, [engine, room, width, height])
  // Another number of pixels doesn't move the camera. A motion would lower the quality again.
  useLayoutEffect(() => {
    // The canvas is empty after a change of its size. Without a frame at once, the window flickers during the resize.
    engine.renderNow()
  }, [engine, scene, room, width, height, ratio])
  useFrame((_, seconds) => {
    engine.tick(seconds)
    engine.draw()
    // With a number here, React Three Fiber draws nothing itself.
  }, 1)
  return null
}
