import { BufferGeometry, CatmullRomCurve3, CircleGeometry, ExtrudeGeometry, Matrix4, Mesh, Path, PlaneGeometry, RingGeometry, Shape, SphereGeometry, TubeGeometry, Vector3 } from 'three'
import type { Materials } from '../materials/materials.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import type { PaperParts } from './PaperLayer.tsx'
import { THREAD } from './Papers.ts'

const THICKNESS = 0.5
const CORNER = 2.2
/** The cards of a pile are thinner than the step from one to the next, so the shadow of each card has space on the card behind it. */
export const PILE_STEP = 0.62
const PILE_THICKNESS = 0.3
const HOLE = { radius: 2.7, up: 7 }
/** The knot that closes the loop of the thread is so far below the hole, on the card. */
const KNOT = 4.6

/** @param tabs the left edge and the width of each tab on the upper edge, from the middle of the card */
function outline(width: number, height: number, tabs: readonly (readonly [number, number])[], tabHeight: number): Shape {
  const [right, top] = [width / 2, height / 2]
  const shape = new Shape()
  shape.moveTo(-right + CORNER, -top)
  shape.lineTo(right - CORNER, -top)
  shape.quadraticCurveTo(right, -top, right, -top + CORNER)
  shape.lineTo(right, top - CORNER)
  shape.quadraticCurveTo(right, top, right - CORNER, top)
  for (const [left, wide] of [...tabs].reverse()) {
    shape.lineTo(left + wide, top)
    shape.lineTo(left + wide - 2.4, top + tabHeight - 1.6)
    shape.quadraticCurveTo(left + wide - 2.8, top + tabHeight, left + wide - 4.6, top + tabHeight)
    shape.lineTo(left + 4.6, top + tabHeight)
    shape.quadraticCurveTo(left + 2.8, top + tabHeight, left + 2.4, top + tabHeight - 1.6)
    shape.lineTo(left, top)
  }
  shape.lineTo(-right + CORNER, top)
  shape.quadraticCurveTo(-right, top, -right, top - CORNER)
  shape.lineTo(-right, -top + CORNER)
  shape.quadraticCurveTo(-right, -top, -right + CORNER, -top)
  const hole = new Path()
  hole.absarc(0, -top + HOLE.up, HOLE.radius, 0, Math.PI * 2, true)
  shape.holes.push(hole)
  return shape
}

interface CardShape {
  width: number
  height: number
  tabs?: readonly (readonly [number, number])[]
  tabHeight?: number
  tilt: number
  /** Without the thread and without the ring around the hole. */
  isPlain?: boolean
}

/** An index card with its thickness and its hole for the rod of the drawer. The middle is at the origin. */
export class CardSheet {
  readonly parts: PaperParts
  private readonly height: number
  private readonly line: Mesh

  constructor(materials: Materials, { width, height, tabs = [], tabHeight = 0, tilt, isPlain = false }: CardShape) {
    this.height = height
    const isGuide = tabs.length > 0
    const thickness = isPlain ? PILE_THICKNESS : THICKNESS
    const solid = new SolidBuilder()
    const card = new ExtrudeGeometry(outline(width, height, tabs, tabHeight), { depth: thickness, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 1, curveSegments: 10 })
    // The builder gives the paper the size of its grain.
    const uv = card.getAttribute('uv')
    for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) / 24, uv.getY(index) / 24)
    solid.add(card, new Matrix4().makeTranslation(0, 0, -thickness), isGuide ? 0.94 : 1, 3)
    card.dispose()
    // The paper behind the hole. The upper left edge of the hole throws its shadow on it. In a pile, the next card is there.
    if (!isPlain) solid.add(new CircleGeometry(HOLE.radius + 0.3, 32), new Matrix4().makeTranslation(0, -height / 2 + HOLE.up, -thickness - 0.15), (x, y) => 0.27 + 0.14 * Math.max(-1, Math.min(1, (x - y) / HOLE.radius)), 3)
    // A ring of strong paper around the hole, so the rod doesn't tear it.
    if (!isGuide && !isPlain) solid.add(new RingGeometry(HOLE.radius, HOLE.radius + 1.7, 48), new Matrix4().makeTranslation(0, -height / 2 + HOLE.up, 0.1), 0.86, 4)
    const sheet = new Mesh(solid.build(), isGuide ? materials.lowSlip : materials.lowCard)
    sheet.castShadow = sheet.receiveShadow = true
    const under = new Mesh(new PlaneGeometry(width + 7, height + 7).translate(0.6, -1.6, isPlain ? -thickness - 0.16 : -thickness - 0.3), materials.shade)
    const knot = new Mesh(new SphereGeometry(0.95, 10, 8).translate(0, -height / 2 + HOLE.up - KNOT, 0.6), materials.twine)
    this.line = new Mesh(new BufferGeometry(), materials.twine)
    const parts = isGuide || isPlain ? [under, sheet] : [under, sheet, knot, this.line]
    this.parts = {
      parts,
      tilt,
      dispose: () => {
        for (const { geometry } of parts) geometry.dispose()
      },
    }
  }

  /** The thread goes through the hole and around the lower edge of the card. Its knot is on the card, and its end goes into the drawer. @param x the place of the drawer below the card, from the middle of the card */
  setThread(x: number) {
    const bottom = -this.height / 2
    const line = new CatmullRomCurve3([
      new Vector3(0.5, bottom + HOLE.up - KNOT, 0.5),
      new Vector3(0.9, bottom - 0.3, 0.3),
      new Vector3(0.8, bottom - 0.6, -THICKNESS - 0.3),
      new Vector3(0.3, bottom + HOLE.up * 0.5, -THICKNESS - 0.6),
      new Vector3(0, bottom + HOLE.up - 0.4, -THICKNESS - 0.4),
      new Vector3(-0.1, bottom + HOLE.up - HOLE.radius + 0.5, 0.35),
      new Vector3(-0.1, bottom + HOLE.up - HOLE.radius - 0.4, 0.6),
      new Vector3(0, bottom + HOLE.up - KNOT, 0.6),
      new Vector3(x * 0.92, bottom + 0.4, 0.8),
      new Vector3(x, bottom - 4, 1.6),
      new Vector3(x + 0.6, bottom - THREAD, 2.6),
    ])
    this.line.geometry.dispose()
    this.line.geometry = new TubeGeometry(line, 64, 0.42, 6)
  }
}
