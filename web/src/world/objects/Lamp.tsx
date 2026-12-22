import { useEffect, useMemo, useRef, useState } from 'react'
import { Box3, type Group } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Engine } from '../Engine.ts'
import type { Layout } from '../layout.ts'
import { Spring } from '../springs.ts'
import { buildCord, buildLamp, SHADE } from './lampGeometry.ts'
import { CORD_MM, LAMP_Z, lampDrop, lampTop } from './lampPlace.ts'
import { useGeometries } from './useGeometries.ts'
import { useHotspot } from './useHotspot.ts'

/** The hanging lamp. It swings on its cable, and its cord loads the library again. */
export function Lamp({ engine, layout, onPull }: { engine: Engine; layout: Layout; onPull: () => void }) {
  const drop = lampDrop(layout)
  const lamp = useGeometries(() => buildLamp(drop), [drop])
  const cord = useGeometries(() => ({ cord: buildCord(CORD_MM) }), [])
  const body = useRef<Group>(null)
  const string = useRef<Group>(null)
  const { materials } = engine
  const top = lampTop(layout)
  const cordX = SHADE.radius * 0.45
  const cordY = -drop - SHADE.height * 0.5

  const [pull] = useState(() => new Spring(0, 0.02, tokens['motion.swing']))
  const move = useMemo(
    () => (seconds: number) => {
      const isMoving = pull.step(seconds)
      if (string.current) string.current.position.y = cordY - pull.value
      return isMoving
    },
    [pull, cordY],
  )

  useEffect(
    () =>
      engine.subscribe(() => {
        if (body.current) body.current.rotation.z = engine.swing.value
        // The cord is light, so it stays behind the shade.
        if (string.current) string.current.rotation.z = -engine.swing.value * 0.4 - engine.swing.velocity * 0.12
      }),
    [engine],
  )

  const box = useMemo(() => {
    const x = layout.lampX
    const y = top - drop
    return new Box3().setFromArray([x - SHADE.radius, y - SHADE.height - CORD_MM - 8, LAMP_Z - 10, x + SHADE.radius, y + 20, LAMP_Z + 24])
  }, [layout.lampX, top, drop])
  useHotspot(engine, box, () => {
    playSound('cord')
    pull.push(tokens['motion.cord'] * CORD_SPEED)
    engine.motor.start(move)
    engine.pullCord()
    onPull()
  })

  return (
    <group ref={body} position={[layout.lampX, top, LAMP_Z]}>
      <mesh geometry={lamp.outside} material={materials.enamel} />
      <mesh geometry={lamp.inside} material={materials.enamelInside} />
      <mesh geometry={lamp.brass} material={materials.brass} />
      <mesh geometry={lamp.cable} material={materials.darkBrass} />
      <mesh geometry={lamp.bulb} material={materials.bulb} />
      <group ref={string} position={[cordX, cordY, SHADE.radius * 0.45]}>
        <mesh geometry={cord.cord} material={materials.brass} />
      </group>
    </group>
  )
}

/** The start speed that pulls the cord as far as the token. */
const CORD_SPEED = 26
