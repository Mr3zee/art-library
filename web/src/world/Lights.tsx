import { useThree } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { MathUtils, Object3D, Vector3, type PointLight, type SpotLight } from 'three'
import { tokens } from '../design/design.ts'
import type { Engine } from './Engine.ts'
import type { Layout } from './layout.ts'
import { LAMP_Z, lampTop } from './objects/lampPlace.ts'
import { SHADE } from './objects/lampGeometry.ts'

/** How far the light goes when the lamp is at its largest angle. */
const SWAY = 2.4
/** The part of the light from the room that stays when the lamp is off. */
const DUSK = 0.32

/**
 * The lamp is the only key light. The light comes from a point in front of the shade, because a light between the
 * bookcase and the wall can't reach the spines. A small light in the shade makes the glow on the wall.
 */
export function Lights({ engine, layout, shadowSize }: { engine: Engine; layout: Layout; shadowSize: number }) {
  const key = useRef<SpotLight>(null)
  const glow = useRef<PointLight>(null)
  const target = useMemo(() => new Object3D(), [])
  const scene = useThree((state) => state.scene)
  const { view, lampX, floor } = layout

  const beam = useMemo(() => {
    const reach = Math.max(view.width, view.height * 1.1)
    const position = new Vector3(lampX, floor + view.height * tokens['light.lamp-height'], reach * tokens['light.lamp-distance'])
    const center = new Vector3(view.width * 0.47, view.height * 0.46, -60)
    const forward = center.clone().sub(position).normalize()
    const corners = [-20, view.width + 20].flatMap((x) =>
      [-40, view.height + 20].flatMap((y) => [-270, 20].map((z) => new Vector3(x, y, z).sub(position))),
    )
    const depths = corners.map((corner) => corner.dot(forward))
    const angle = Math.max(...corners.map((corner) => corner.angleTo(forward)))
    const distance = center.distanceTo(position)
    // The cone is wider than the view, so its soft edge is outside. The book in the hand is nearer to the lamp.
    return { position, center, angle: Math.min(1.2, angle * 1.12), near: Math.max(40, Math.min(...depths) * 0.4), far: Math.max(...depths) * 1.1, power: tokens['light.lamp'] * distance * distance }
  }, [view.width, view.height, lampX, floor])

  useLayoutEffect(() => {
    const apply = () => {
      const brightness = Math.max(0, engine.light.value)
      const angle = engine.swing.value / MathUtils.degToRad(tokens['motion.lamp-angle'])
      if (key.current) {
        key.current.intensity = beam.power * brightness
        key.current.position.x = beam.position.x + angle * tokens['light.sway'] * SWAY
      }
      if (glow.current) {
        glow.current.intensity = tokens['light.glow'] * brightness * GLOW
        glow.current.position.x = lampX + Math.sin(engine.swing.value) * (lampTop(layout) - view.height + 90)
      }
      engine.setGlow(brightness)
      engine.setEnvironment(scene, tokens['light.environment'] * (DUSK + (1 - DUSK) * brightness))
    }
    apply()
    engine.changeShadows()
    return engine.subscribe(apply)
  }, [engine, beam, scene, lampX, layout, view.height])

  return (
    <>
      <primitive object={target} position={beam.center} />
      <spotLight
        ref={key}
        // A shadow map can't change its size, so another quality is another light.
        key={shadowSize}
        target={target}
        position={beam.position}
        color={tokens['color.light']}
        angle={beam.angle}
        penumbra={0.35}
        decay={2}
        castShadow
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize}
        shadow-camera-near={beam.near}
        shadow-camera-far={beam.far}
        shadow-bias={-0.0008}
        shadow-normalBias={2.6}
        shadow-radius={tokens['light.shadow-softness']}
      />
      <pointLight ref={glow} position={[lampX, view.height - SHADE.height - 48, LAMP_Z + 4]} color={tokens['color.light']} decay={2} distance={view.height * 1.4} />
    </>
  )
}

const GLOW = 26_000
