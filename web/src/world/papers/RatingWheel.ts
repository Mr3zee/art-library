import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, ExtrudeGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Shape, SRGBColorSpace } from 'three'
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import type { Materials } from '../materials/materials.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { FACES } from './RatingStamp.ts'

/**
 * The brass wheel at the back of the round foot of the stamp, in millimeters. `y` and `z` are the place of its axis on the
 * stamp, and the axis goes from left to right. `lean` is the angle of the stamp on its pad: the window of the wheel looks
 * straight at the reader then.
 */
export const WHEEL = { y: 9.2, z: 5.6, radius: 3.5, width: 6.4, rim: 4.1, lean: 0.589 }
const CHEEK = 0.55
const GAP = 0.15
const RIM = 1
const TEETH = 26
/** The height of the window. The bars above and below it are this much in front of the wheel. */
const WINDOW = { height: 4.5, bar: 0.9, depth: 0.9 }
const STEPS = 48
/** Pixels for one millimeter. The number doesn't depend on the window (T-078). */
const DENSITY = 24
const FACE = Math.PI / 2

/** The wheel turns, and its holder is a part of the stamp. */
export class RatingWheel {
  readonly group = new Group()
  private readonly drum: BufferGeometry
  private readonly canvas = document.createElement('canvas')
  private readonly texture: CanvasTexture
  private readonly material: MeshStandardMaterial
  private isPrinted = false

  constructor(materials: Materials) {
    this.canvas.width = Math.ceil(WHEEL.width * DENSITY)
    this.canvas.height = Math.ceil(2 * Math.PI * WHEEL.radius * DENSITY)
    this.texture = new CanvasTexture(this.canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.anisotropy = 4
    // Matt brass, so a reflection never hides a number.
    this.material = materials.wheelFace
    this.material.map = this.texture
    this.drum = createDrum()
    const rims = new SolidBuilder()
    const side = WHEEL.width / 2 + CHEEK + 2 * GAP
    for (const x of [-side - RIM, side]) rims.add(createRim(), new Matrix4().makeTranslation(x, 0, 0).multiply(new Matrix4().makeRotationY(Math.PI / 2)))
    // The axle.
    rims.add(new CylinderGeometry(0.9, 0.9, 2 * side + 2 * RIM + 0.8, 20), new Matrix4().makeRotationZ(Math.PI / 2))
    this.group.add(new Mesh(this.drum, this.material), new Mesh(rims.build(), materials.brass))
    this.group.position.set(0, WHEEL.y, WHEEL.z)
    this.turnTo(0)
  }

  /** The two cheeks from the foot to the wheel, and the bars of the window. */
  static addHolder(brass: SolidBuilder) {
    const { y, z, width, lean, radius } = WHEEL
    for (const side of [-1, 1]) {
      const x = side * (width / 2 + GAP + CHEEK / 2) - CHEEK / 2
      brass.block({ x, y: 2, z: 2.6, width: CHEEK, height: y - 2 + 1.6, depth: z - 2.6 + 1.6, bevel: 0.2, grain: 'y', seed: 5 })
      const cheek = new CylinderGeometry(radius + 0.35, radius + 0.35, CHEEK, 40)
      brass.add(cheek, new Matrix4().makeTranslation(x + CHEEK / 2, y, z).multiply(new Matrix4().makeRotationZ(Math.PI / 2)))
    }
    const toReader = new Matrix4().makeTranslation(0, y, z).multiply(new Matrix4().makeRotationX(-lean))
    for (const side of [-1, 1]) {
      const bar = new Matrix4().makeTranslation(0, side * (WINDOW.height / 2 + WINDOW.bar / 2), Math.sqrt(radius ** 2 - (WINDOW.height / 2) ** 2) + GAP + WINDOW.depth / 2)
      brass.add(new BoxGeometry(width + 2 * (GAP + CHEEK), WINDOW.bar, WINDOW.depth), toReader.clone().multiply(bar))
    }
  }

  /** @param face from 0 to 3, or a number between two faces. The wheel can go round more than one time. */
  turnTo(face: number) {
    this.group.rotation.x = -WHEEL.lean - face * FACE
  }

  /** Engraves the numbers. The fonts are there when the reader opens a book. */
  print() {
    if (this.isPrinted) return
    this.isPrinted = true
    const context = this.canvas.getContext('2d')
    if (!context) return
    context.scale(DENSITY, DENSITY)
    const step = (2 * Math.PI * WHEEL.radius) / 4
    context.fillStyle = tokens['color.paper.light']
    context.fillRect(0, 0, WHEEL.width, 4 * step)
    const family = tokens['font.spine.condensed']
    context.font = `600 4.4px "${family}", ${isFontFamily(family) ? fontFamilies[family] : 'sans-serif'}`
    context.textAlign = 'center'
    context.fillStyle = tokens['color.ink.print']
    FACES.forEach((text, index) => {
      const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = context.measureText('0')
      context.fillText(text, WHEEL.width / 2, (index + 0.5) * step + (up - down) / 2)
      // A groove between two faces.
      context.fillRect(0, index * step - 0.12, WHEEL.width, 0.24)
    })
    this.texture.needsUpdate = true
  }

  dispose() {
    this.texture.dispose()
  }
}

/** The round surface with the numbers. The next face is below the one that looks to the reader. */
function createDrum(): BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (let step = 0; step <= STEPS; step++) {
    const share = step / STEPS
    const angle = share * 2 * Math.PI - FACE / 2
    const [y, z] = [-Math.sin(angle), Math.cos(angle)]
    for (const side of [-1, 1]) {
      positions.push((side * WHEEL.width) / 2, y * WHEEL.radius, z * WHEEL.radius)
      normals.push(0, y, z)
      uvs.push((side + 1) / 2, 1 - share)
    }
    const first = step * 2
    if (step < STEPS) indices.push(first, first + 2, first + 1, first + 1, first + 2, first + 3)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(indices)
  return geometry
}

/** A flat ring with teeth for the thumb. */
function createRim(): BufferGeometry {
  const shape = new Shape()
  for (let step = 0; step < TEETH * 2; step++) {
    const radius = step % 2 === 0 ? WHEEL.rim : WHEEL.rim - 0.4
    const angle = (step / (TEETH * 2)) * 2 * Math.PI
    const [x, y] = [radius * Math.cos(angle), radius * Math.sin(angle)]
    if (step === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()
  return new ExtrudeGeometry(shape, { depth: RIM, bevelEnabled: false })
}
