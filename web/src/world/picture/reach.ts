import type { Box3, InstancedMesh, IUniform, Material, Object3D } from 'three'

/**
 * What the shader of a thing does with its points. The picture draws only the parts that change, so it must know where a thing is. For a usual
 * thing, that is the box of its geometry. A shader that moves points says it here.
 */
export interface Reach {
  /** The box of one instance, before its matrix. */
  boxOf?: (mesh: InstancedMesh, index: number, box: Box3) => void
  /** The shader hides the instance outside of these heights of the room. */
  rangeOf?: (mesh: InstancedMesh, index: number) => readonly [bottom: number, top: number] | null
  /** The shader hides everything outside of these heights of the room. */
  range?: IUniform<[bottom: number, top: number]>
  /** The shader moves the points at most this far, in millimeters. */
  spare?: () => number
  /** Other values of the material give the thing another form, so its shadow changes too. */
  isForm?: boolean
  /** The names of the attributes that change only the look of an instance, and not its shadow. */
  looks?: readonly string[]
}

const reaches = new WeakMap<object, Reach>()
const uniforms = new WeakMap<Material, Record<string, IUniform>>()

/** @param owner a material, or a mesh with an own rule */
export function setReach(owner: Material | Object3D, reach: Reach) {
  reaches.set(owner, reach)
}

export const reachOf = (owner: Material | Object3D): Reach | undefined => reaches.get(owner)

/** The values that a material gives to its shader in `onBeforeCompile`. Another value changes the picture. */
export function setUniforms(material: Material, own: Record<string, IUniform>) {
  uniforms.set(material, own)
}

export const uniformsOf = (material: Material): Record<string, IUniform> | undefined => uniforms.get(material)

const drawings = new WeakMap<object, number>()

/** The graphics card has another picture in this texture now, without a new version of three.js. */
export function countDrawing(texture: object) {
  drawings.set(texture, drawingsOf(texture) + 1)
}

export const drawingsOf = (texture: object): number => drawings.get(texture) ?? 0
