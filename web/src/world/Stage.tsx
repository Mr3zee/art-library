import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useState } from 'react'
import { PCFShadowMap } from 'three'
import { tokens } from '../design/design.ts'
import { Engine } from './Engine.ts'
import { frameRoom } from './framing.ts'
import { EYE_TONE_MAPPING } from './materials/eye.ts'
import type { Room } from './room.ts'
import { exposeForTests } from './testHook.ts'
import { useQuality } from './useQuality.ts'

/** React Three Fiber looks for objects under the pointer. The room does this itself, one time for each frame. */
const noEvents = () => ({ enabled: false, priority: 0 })

interface EngineOwnerProps {
  room: Room
  onEngine: (engine: Engine | null) => void
  onLost: (isLost: boolean) => void
}

interface StageProps extends EngineOwnerProps {
  engine: Engine | null
  /** The pixels for one CSS pixel at rest. A motion on a slow computer has fewer. */
  maxPixelRatio: number
  /** The first frames can be incomplete, so the canvas isn't visible at once. */
  isShown: boolean
}

/** The canvas of the room. It draws a frame only when the engine asks for one. */
export function Stage({ engine, maxPixelRatio, isShown, ...owner }: StageProps) {
  const { pixelRatio, shadowSize, lightEvery } = useQuality(engine)
  return (
    <Canvas
      aria-hidden
      className="room"
      data-shown={isShown}
      frameloop="demand"
      dpr={Math.min(maxPixelRatio, pixelRatio)}
      events={noEvents}
      resize={{ scroll: false, debounce: 0 }}
      shadows={{ type: PCFShadowMap, autoUpdate: false }}
      gl={{ antialias: true, alpha: false, stencil: false, powerPreference: 'default', toneMapping: EYE_TONE_MAPPING }}
    >
      <EngineOwner {...owner} />
      {engine && <Frames engine={engine} room={owner.room} shadowSize={shadowSize} lightEvery={lightEvery} />}
    </Canvas>
  )
}

/** Creates the engine for the renderer, and a new one after the graphics card lost its data. */
function EngineOwner({ room, onEngine, onLost }: EngineOwnerProps) {
  const renderer = useThree((state) => state.gl)
  const [hasContext, setHasContext] = useState(true)
  useLayoutEffect(() => {
    if (!hasContext) return
    const engine = new Engine(renderer, room)
    exposeForTests(engine)
    onEngine(engine)
    const onFonts = () => {
      engine.fontsChanged()
    }
    document.fonts.addEventListener('loadingdone', onFonts)
    return () => {
      document.fonts.removeEventListener('loadingdone', onFonts)
      onEngine(null)
      engine.dispose()
    }
  }, [renderer, hasContext, room, onEngine])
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
function Frames({ engine, room, shadowSize, lightEvery = 1 }: { engine: Engine; room: Room; shadowSize: number; lightEvery: number | undefined }) {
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
  useLayoutEffect(() => {
    engine.objects.lamp.setLightEvery(lightEvery)
  }, [engine, lightEvery])
  // Another number of pixels doesn't move the camera. A motion would lower the quality again.
  useLayoutEffect(() => {
    engine.objects.lamp.setShadowSize(shadowSize)
    // The canvas is empty after a change of its size. Without a frame at once, the window flickers during the resize.
    engine.renderNow(scene)
  }, [engine, scene, room, width, height, ratio, shadowSize])
  useFrame((_, seconds) => {
    engine.tick(seconds)
  })
  return null
}
