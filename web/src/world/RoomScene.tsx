import { useFrame, useThree } from '@react-three/fiber'
import type { BookcaseView } from 'art-library-client'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { PerspectiveCamera, PlaneGeometry, type BufferGeometry, type Group, type Material, type Mesh, type MeshBasicMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tokens } from '../design/design.ts'
import type { Area } from './books/BookField.ts'
import type { Engine } from './Engine.ts'
import type { Layout } from './layout.ts'
import { Lights } from './Lights.tsx'
import { buildBoards, buildCart, buildFixed, buildRoom, createLabelSheet, planCart, planShelving } from './objects/furniture.ts'
import { Lamp } from './objects/Lamp.tsx'
import { useGeometries } from './objects/useGeometries.ts'
import { Bell, Duster } from './objects/WallObjects.tsx'

interface RoomSceneProps {
  engine: Engine
  layout: Layout
  view: BookcaseView
  pixelRatio: number
  shadowSize: number
  onReload: () => void
}

/** The camera has a long lens and looks straight at the bookcase, so all uprights are upright. */
function createCamera({ view, cameraDistance }: Layout) {
  const camera = new PerspectiveCamera(tokens['scene.lens'], view.width / view.height, cameraDistance * 0.4, cameraDistance + 700)
  camera.position.set(view.width / 2, view.height / 2, cameraDistance)
  camera.updateMatrixWorld()
  // `manual` stops React Three Fiber from changing the aspect ratio of the camera.
  return Object.assign(camera, { manual: true })
}

/** All objects of the room. A change of the library or of the window renders it, but a motion doesn't. */
export function RoomScene({ engine, layout, view, pixelRatio, shadowSize, onReload }: RoomSceneProps) {
  const invalidate = useThree((state) => state.invalidate)
  const set = useThree((state) => state.set)
  const { materials } = engine
  // The labels must have the pixels of the screen, so a new pixel ratio draws them again.
  const density = layout.scale * pixelRatio

  const camera = useMemo(() => createCamera(layout), [layout])
  const scene = useThree((state) => state.scene)
  useLayoutEffect(() => {
    set({ camera })
    const disconnect = engine.connect(scene, camera, invalidate)
    invalidate()
    return disconnect
  }, [engine, scene, camera, set, invalidate])
  useFrame((_, seconds) => {
    engine.tick(seconds)
  })

  const plan = useMemo(() => planShelving(view, layout), [view, layout])
  const cart = useMemo(() => planCart(view.cart, layout, tokens), [view.cart, layout])
  const names = view.shelves.map((shelf) => shelf.name).join('\n')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sheet = useMemo(() => createLabelSheet(view.shelves, density, tokens), [names, density])
  useEffect(
    () => () => {
      sheet.texture.dispose()
    },
    [sheet],
  )
  useLayoutEffect(() => {
    engine.setLabels(sheet.texture)
  }, [sheet, engine])

  const room = useGeometries(() => buildRoom(layout), [layout])
  const fixed = useGeometries(() => buildFixed(layout, tokens), [layout])
  const shape = plan.sections.map(({ row, bay, start }) => [row.name, row.boards, bay, start].join()).join('\n')
  const boards = useGeometries(() => buildBoards(layout, plan, sheet, tokens), [layout, shape, sheet])
  const cartParts = useMemo(() => buildCart(layout, cart, sheet, tokens), [layout, cart, sheet])
  const cartFixed = useGeometries(() => cartParts.fixed, [cartParts])
  const cartBoards = useGeometries(() => cartParts.boards, [cartParts])

  useLayoutEffect(() => {
    engine.arrange(view, layout, plan, cart, density)
  }, [engine, view, layout, plan, cart, density])

  return (
    <>
      <Lights engine={engine} layout={layout} shadowSize={shadowSize} />
      <Solid geometry={room.wall} material={materials.wall} isCaster={false} />
      <Solid geometry={room.floor} material={materials.floor} isCaster={false} />
      <Solid geometry={room.skirting} material={materials.wood} />
      <Solid geometry={fixed.wood} material={materials.wood} />
      <Solid geometry={fixed.brass} material={materials.brass} />
      <Scrolling engine={engine} area="bookcase" top={layout.opening.top} parts={boards} />
      <Solid geometry={cartFixed.wood} material={materials.wood} />
      <Solid geometry={cartFixed.brass} material={materials.brass} />
      <Solid geometry={cartFixed.rubber} material={materials.rubber} />
      <Scrolling engine={engine} area="cart" top={cart.top} parts={cartBoards} />
      <Lamp engine={engine} layout={layout} onPull={onReload} />
      <Duster engine={engine} layout={layout} />
      <Bell engine={engine} layout={layout} />
      <primitive object={engine.field.group} />
      <primitive object={engine.pulled.group} />
      <Veil engine={engine} layout={layout} />
    </>
  )
}

function Solid({ geometry, material, isCaster = true }: { geometry: BufferGeometry; material: Material; isCaster?: boolean }) {
  return <mesh geometry={geometry} material={material} castShadow={isCaster} receiveShadow />
}

interface ScrollingProps {
  engine: Engine
  area: Area
  /** The upper end of the opening. */
  top: number
  parts: { wood: BufferGeometry; brass: BufferGeometry; paper: BufferGeometry }
}

/** The boards of a piece of furniture. They follow the scroll position. */
function Scrolling({ engine, area, top, parts }: ScrollingProps) {
  const group = useRef<Group>(null)
  const { materials } = engine
  useLayoutEffect(() => {
    const apply = () => {
      if (group.current) group.current.position.y = top + engine.scrollers[area].position
    }
    apply()
    return engine.subscribe(apply)
  }, [engine, area, top])
  const shadow = materials.shelfShadow[area]
  return (
    <group ref={group}>
      <mesh geometry={parts.wood} material={materials.shelfWood[area]} customDepthMaterial={shadow} castShadow receiveShadow />
      <mesh geometry={parts.brass} material={materials.shelfBrass[area]} customDepthMaterial={shadow} castShadow receiveShadow />
      <mesh geometry={parts.paper} material={materials.label[area]} receiveShadow />
    </group>
  )
}

const VEIL_Z = 88

/** The room becomes dark behind the book that the reader has. */
function Veil({ engine, layout }: { engine: Engine; layout: Layout }) {
  const mesh = useRef<Mesh<BufferGeometry, MeshBasicMaterial>>(null)
  useFrame(() => {
    if (!mesh.current) return
    const opacity = engine.pulled.progress ** 2 * tokens['light.reading-dim'] * 0.8
    mesh.current.material.opacity = opacity
    mesh.current.visible = opacity > 0.002
  })
  const { width, height } = layout.view
  const { floor } = layout
  const { veil } = useGeometries(() => {
    // A wall of shade in front of the furniture, and a part that lies on the floor in front of it.
    const wall = new PlaneGeometry(width * 1.4, height * 1.4).translate(width / 2, floor + 0.6 + height * 0.7, VEIL_Z)
    const ground = new PlaneGeometry(width * 1.4, 500).rotateX(-Math.PI / 2).translate(width / 2, floor + 0.6, VEIL_Z + 250)
    const geometry = mergeGeometries([wall, ground])
    wall.dispose()
    ground.dispose()
    return { veil: geometry }
  }, [width, height, floor])
  return (
    <mesh ref={mesh} geometry={veil} visible={false}>
      <meshBasicMaterial color={tokens['color.shadow']} transparent opacity={0} depthWrite={false} />
    </mesh>
  )
}
