import { createSettingsViewModel } from 'art-library-client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Box3, CylinderGeometry, Matrix4, SphereGeometry, type Group, type Mesh } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound, setSoundOn, startAudio } from '../../sound/player.ts'
import { useViewModel } from '../../useViewModel.ts'
import type { Engine } from '../Engine.ts'
import { behind, type Layout } from '../layout.ts'
import { Spring } from '../springs.ts'
import { buildDuster } from './dusterGeometry.ts'
import { WALL_Z } from './furniture.ts'
import { buildBell } from './lampGeometry.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { useGeometries } from './useGeometries.ts'
import { useHotspot } from './useHotspot.ts'

const DEGREES = Math.PI / 180

/** The box around an object on the wall, as large as a finger needs it. */
function boxOf([x, y, z]: readonly [number, number, number], half: number, up: number, down: number): Box3 {
  return new Box3().setFromArray([x - half, y - down, z - 20, x + half, y + up, z + 20])
}

/** The feather duster on its hook. */
export function Duster({ engine, layout }: { engine: Engine; layout: Layout }) {
  const parts = useGeometries(() => ({ ...buildDuster(tokens), hook: buildHook() }), [])
  const body = useRef<Group>(null)
  const feathers = useRef<Mesh>(null)
  const { materials } = engine
  const place = useMemo(() => behind(layout, layout.duster.x, layout.duster.y, WALL_Z + 34), [layout])
  const [swing] = useState(() => new Spring(0, 0.0005, tokens['motion.swing']))
  const [trail] = useState(() => new Spring(0, 0.0005, tokens['motion.swing']))
  const move = useMemo(
    () => (seconds: number) => {
      const isSwinging = swing.step(seconds)
      // The feathers are soft, so they follow the handle late.
      trail.aim(isSwinging ? -swing.velocity * 0.05 : 0)
      const isTrailing = trail.step(seconds)
      if (body.current) body.current.rotation.z = swing.value
      if (feathers.current) feathers.current.rotation.z = trail.value
      engine.changeShadows()
      return isSwinging || isTrailing
    },
    [engine, swing, trail],
  )
  const nudge = (strength: number) => {
    swing.push(tokens['motion.sway'] * DEGREES * strength)
    engine.motor.start(move)
  }
  const box = useMemo(() => boxOf(place, 34, 10, tokens['size.duster']), [place])
  useHotspot(
    engine,
    box,
    () => {
      playSound('duster')
      nudge(14)
    },
    (isHovered) => {
      if (isHovered) nudge(4)
    },
  )
  return (
    <>
      <mesh geometry={parts.hook} material={materials.brass} position={[place[0], place[1] + 7, place[2]]} castShadow />
      <group ref={body} position={place}>
        <mesh geometry={parts.wood} material={materials.wood} castShadow receiveShadow />
        <mesh geometry={parts.brass} material={materials.brass} castShadow />
        <mesh ref={feathers} geometry={parts.feathers} material={materials.feather} castShadow receiveShadow />
      </group>
    </>
  )
}

/** The brass bell: the switch for the sounds. A felt hood over the bell means that the room is silent. */
export function Bell({ engine, layout }: { engine: Engine; layout: Layout }) {
  const [settings, model] = useViewModel(createSettingsViewModel)
  const parts = useGeometries(buildBell, [])
  const body = useRef<Group>(null)
  const hood = useRef<Mesh>(null)
  const { materials } = engine
  const { isSoundOn } = settings
  const place = useMemo(() => behind(layout, layout.bell.x, layout.bell.y, WALL_Z + 34), [layout])
  const [swing] = useState(() => new Spring(0, 0.0005, { ...tokens['motion.swing'], duration: tokens['motion.shake'] / 1000 }))
  const [cover] = useState(() => new Spring(isSoundOn ? 1 : 0, 0.002, tokens['motion.settle']))
  const move = useMemo(
    () => (seconds: number) => {
      const isSwinging = swing.step(seconds)
      const isCovering = cover.step(seconds)
      if (body.current) body.current.rotation.z = swing.value
      if (hood.current) {
        // The hood goes up and becomes small until it is gone.
        hood.current.position.y = cover.value * 26
        hood.current.scale.setScalar(Math.max(0.001, 1 - cover.value))
        hood.current.visible = cover.value < 0.99
      }
      engine.changeShadows()
      return isSwinging || isCovering
    },
    [engine, swing, cover],
  )
  useEffect(startAudio, [])
  useEffect(() => {
    void setSoundOn(isSoundOn)
    cover.aim(isSoundOn ? 1 : 0)
    engine.motor.start(move)
  }, [isSoundOn, cover, move, engine])
  const box = useMemo(() => boxOf(place, 26, 26, 42), [place])
  useHotspot(engine, box, () => {
    model.toggleSound()
    if (!isSoundOn) void setSoundOn(true).then(() => {
      playSound('cord')
    })
    swing.push(tokens['motion.swing-angle'] * DEGREES * BELL_SPEED)
    engine.motor.start(move)
  })
  return (
    <group position={place}>
      <mesh geometry={parts.bracket} material={materials.darkBrass} castShadow receiveShadow />
      <group ref={body}>
        <mesh geometry={parts.bell} material={materials.brass} castShadow receiveShadow />
        <mesh ref={hood} geometry={parts.hood} material={materials.felt} castShadow receiveShadow visible={!isSoundOn} />
      </group>
    </group>
  )
}

const BELL_SPEED = 9

function buildHook() {
  const hook = new SolidBuilder()
  hook.add(new SphereGeometry(3.4, 16, 10), new Matrix4().makeTranslation(0, 0, 0))
  hook.add(new CylinderGeometry(1.4, 2.2, 30, 12), new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, -16))
  return hook.build()
}
