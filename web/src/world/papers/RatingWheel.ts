import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, ExtrudeGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Shape, SRGBColorSpace } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { lettersSoFar, tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import type { HasNewLetter } from '../hasNewLetter.ts'
import { inkOfText, writeLabel } from '../letters.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { FACES } from './RatingStamp.ts'
import { STAMP, WHEEL } from './wheelShape.ts'

const CHEEK = 0.55
/** How far the cheeks reach to the front and to the back. */
const FRAME = 5.6
const GAP = 0.15
const RIM = 1
/** Fine teeth for the thumb. */
const TEETH = 60
const TOOTH = 0.17
/** The height of the window. The bars above and below it are this much in front of the wheel. */
const WINDOW = { height: 4.5, bar: 0.9, depth: 0.9 }
const STEPS = 48
/** Pixels for one millimeter. The number doesn't depend on the window (T-078). */
const DENSITY = 24
const FACE = Math.PI / 2
/** The size of the numbers. */
const SIZE_MM = 4.4
/** The window looks to the side that is up while the stamp lies, and the numbers stand upright then. */
const TO_READER = Math.PI / 2

/** The wheel turns, and its holder is a part of the stamp. */
export class RatingWheel {
  readonly group = new Group()
  private readonly drum: BufferGeometry
  private readonly canvas = document.createElement('canvas')
  private readonly texture: CanvasTexture
  private readonly material: MeshStandardMaterial
  /** The letters of the print, see `lettersSoFar`. */
  private printed: number | null = null

  constructor(materials: SharedMaterials) {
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
    this.group.add(new Mesh(this.drum, this.material), new Mesh(rims.build(), materials.toolBrass))
    this.group.position.set(0, 0, WHEEL.z)
    this.turnTo(0)
  }

  /** The brass frame between the mount and the handle: two cheeks with the wheel between them, a bridge over it, and the bars of the window. */
  static addHolder(brass: SolidBuilder) {
    const { z, width, radius } = WHEEL
    const half = width / 2 + GAP + CHEEK
    for (const side of [-1, 1]) {
      brass.block({ x: side * (half - CHEEK / 2) - CHEEK / 2, y: -FRAME / 2, z: STAMP.mount - 0.1, width: CHEEK, height: FRAME, depth: STAMP.frame - STAMP.mount - 0.5, bevel: 0.18, grain: 'z', seed: 5 })
    }
    brass.block({ x: -half - 0.3, y: -FRAME / 2 - 0.2, z: STAMP.frame - 1.3, width: 2 * half + 0.6, height: FRAME + 0.4, depth: 1.4, bevel: 0.35, grain: 'x', seed: 6 })
    const toReader = new Matrix4().makeTranslation(0, 0, z).multiply(new Matrix4().makeRotationX(TO_READER))
    for (const side of [-1, 1]) {
      const bar = new Matrix4().makeTranslation(0, side * (WINDOW.height / 2 + WINDOW.bar / 2), Math.sqrt(radius ** 2 - (WINDOW.height / 2) ** 2) + GAP + WINDOW.depth / 2)
      brass.add(new BoxGeometry(2 * half, WINDOW.bar, WINDOW.depth), toReader.clone().multiply(bar))
    }
  }

  /** @param face from 0 to 3, or a number between two faces. The wheel can go round more than one time. */
  turnTo(face: number) {
    this.group.rotation.x = TO_READER - face * FACE
  }

  /** Engraves the numbers. The fonts are usually there when the reader opens a book. */
  print() {
    if (this.printed === lettersSoFar()) return
    this.printed = lettersSoFar()
    const context = this.canvas.getContext('2d')
    if (!context) return
    context.setTransform(DENSITY, 0, 0, DENSITY, 0, 0)
    // The last pixels at the edge are only a part of the wheel, so a second print would add to the first one there.
    context.clearRect(0, 0, this.canvas.width, this.canvas.height)
    const step = (2 * Math.PI * WHEEL.radius) / 4
    context.fillStyle = tokens['color.paper.light']
    context.fillRect(0, 0, WHEEL.width, 4 * step)
    const family = tokens['font.spine.condensed']
    const letters = { family: `"${family}", ${isFontFamily(family) ? fontFamilies[family] : 'sans-serif'}`, weight: 600 }
    const { up, down } = inkOfText(letters, '0')
    context.textAlign = 'center'
    context.fillStyle = tokens['color.ink.print']
    FACES.forEach((text, index) => {
      writeLabel(context, letters, SIZE_MM, text, WHEEL.width / 2, (index + 0.5) * step + ((up - down) / 2) * SIZE_MM, WHEEL.width)
      // A groove between two faces.
      context.fillRect(0, index * step - 0.12, WHEEL.width, 0.24)
    })
    this.texture.needsUpdate = true
  }

  lettersChanged(hasNew: HasNewLetter) {
    if (this.printed !== null && hasNew(...FACES)) this.print()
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
    const radius = step % 2 === 0 ? WHEEL.rim : WHEEL.rim - TOOTH
    const angle = (step / (TEETH * 2)) * 2 * Math.PI
    const [x, y] = [radius * Math.cos(angle), radius * Math.sin(angle)]
    if (step === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()
  // The triangles share their equal points, so fewer bytes go to the graphics card when the stamp comes.
  return mergeVertices(new ExtrudeGeometry(shape, { depth: RIM - 0.24, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 1 }))
}
