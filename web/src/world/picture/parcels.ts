import { BufferAttribute, BufferGeometry, Mesh, Sphere, type InterleavedBufferAttribute } from 'three'

/** A frame sends at most so many bytes of a new wall. The limit of a frame is 750,000, and the other things of the room need their part of it. */
const PARCEL_BYTES = 400_000

type Points = BufferAttribute | InterleavedBufferAttribute

/** A part of the points of one or more geometries, for one frame. */
export interface Parcel {
  readonly bytes: number
  /** They have the points and draw no triangle. */
  readonly carriers: readonly Mesh[]
}

/** One empty point of each size. They stay on the graphics card. */
const EMPTY = [1, 2, 3, 4].map((size) => new BufferAttribute(new Float32Array(size), size))

const sizeOf = ({ array }: Points) => array.byteLength

/**
 * Packs the points of new meshes into parcels, so each frame sends only one. A large geometry goes in more than one parcel. The graphics card keeps the points
 * for the attribute and not for the mesh, so the real meshes find them there and send nothing.
 */
export function packParcels(meshes: readonly Mesh[]): Parcel[] {
  const parcels: { bytes: number; carriers: Mesh[] }[] = []
  const add = ({ geometry: whole, material }: Mesh, bytes: number, fill: (geometry: BufferGeometry) => void) => {
    let last = parcels.at(-1)
    if (!last || last.bytes + bytes > PARCEL_BYTES) parcels.push((last = { bytes: 0, carriers: [] }))
    const geometry = new BufferGeometry()
    // three.js makes another shader for a geometry without colors or normals, so the carrier has all kinds of points of its mesh.
    for (const [name, { itemSize }] of Object.entries(whole.attributes) as [string, Points][]) geometry.setAttribute(name, EMPTY[itemSize - 1] ?? new BufferAttribute(new Float32Array(itemSize), itemSize))
    fill(geometry)
    geometry.setDrawRange(0, 0)
    geometry.boundingSphere = new Sphere()
    const carrier = new Mesh(geometry, material)
    carrier.frustumCulled = false
    last.bytes += bytes
    last.carriers.push(carrier)
  }
  for (const mesh of meshes) {
    const { geometry } = mesh
    for (const [name, points] of Object.entries(geometry.attributes) as [string, Points][]) add(mesh, sizeOf(points), (own) => { own.setAttribute(name, points) })
    const { index } = geometry
    if (index) add(mesh, sizeOf(index), (own) => { own.setIndex(index) })
  }
  return parcels
}

/** Releases what a parcel had for itself. The points stay on the graphics card, because a geometry releases only the ones that it still has. */
export function throwAway({ carriers }: Parcel) {
  for (const { geometry } of carriers) {
    for (const name of Object.keys(geometry.attributes)) geometry.deleteAttribute(name)
    geometry.setIndex(null)
    geometry.dispose()
  }
}
