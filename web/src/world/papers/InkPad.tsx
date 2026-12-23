import { useEffect, useState } from 'react'
import { Mesh, PlaneGeometry } from 'three'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { PaperLayer, type PaperParts } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import { PAD_MM, PAGE_Z } from './StampTool.ts'

/** The pad comes and goes in front of the cover, which can turn at the same time. */
const HOME_Z = 700
const PAD = { width: 25, height: 17 }

/** The ink pad with the stamp. It lies on the pocket of the card while the reader writes a line. */
export function InkPad({ engine, isOpen, pocket, unit }: { engine: Engine; isOpen: boolean; pocket: Rect; unit: number }) {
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
      {null}
    </PaperLayer>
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
  const under = new PlaneGeometry(width + 9, height + 9).translate(0.6, -2, 0.1)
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
