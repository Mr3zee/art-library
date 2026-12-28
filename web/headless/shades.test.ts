import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Box3 as Box, Mesh as MeshOf, Object3D } from 'three'
import type { ShadedThing } from '../src/world/rooms/RoomDescription.ts'
import type { SolidPart } from '../src/world/objects/SolidBuilder.ts'
import { createRenderer } from './fakeBrowser.ts'

const { Box3, Mesh, Vector3 } = await import('three')
const { Engine } = await import('../src/world/Engine.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')

const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }
/** A thing stands or hangs at most this far from its shade. The lowest tray of the wheel is the farthest one. */
const NEAR_MM = 150
/** The surfaces that get the shades. */
const SURFACES = ['wall', 'floor']

/** The shades of the furniture in each room, by their things. The other shades are parts of their objects. */
const HOME: Readonly<Record<string, readonly ShadedThing[]>> = {
  books: ['bell', 'cabinet', 'crate', 'duster', 'lift', 'wheel'],
  films: ['cabinet', 'crate', 'deskBell', 'duster', 'lift', 'wheel'],
}
const VISIT: Readonly<Record<string, readonly ShadedThing[]>> = { books: ['bell', 'cabinet', 'lift', 'wheel'], films: ['cabinet', 'lift', 'wheel'] }

/** The things that stand in front of the longer wall when other rooms are beside this one. */
const BESIDE: Readonly<Record<string, ShadedThing>> = { books: 'chair', films: 'projector' }

/** The shades that the graphics card draws from a mesh, with the box of each one. */
function shadesOf({ geometry, matrixWorld }: MeshOf): { of: ShadedThing | undefined; box: Box }[] {
  const { index, drawRange, userData } = geometry
  const position = geometry.getAttribute('position')
  if (!index) return []
  const whole = (userData['wholeIndex'] ?? index.array) as ArrayLike<number>
  const pieces = (userData['pieces'] ?? [{ start: 0, count: index.count }]) as { of?: ShadedThing; start: number; count: number }[]
  const drawn = new Set(Array.from({ length: Math.min(drawRange.count, index.count) }, (_, at) => index.getX(at)))
  return pieces.flatMap(({ of, start, count }) => {
    const points = Array.from({ length: count }, (_, at) => whole[start + at] ?? 0)
    if (!points.some((point) => drawn.has(point))) return []
    return { of, box: new Box3().setFromPoints(points.map((point) => new Vector3().fromBufferAttribute(position, point))).applyMatrix4(matrixWorld) }
  })
}

function solidsOf(mesh: MeshOf) {
  const { geometry, matrixWorld } = mesh
  const position = geometry.getAttribute('position')
  const parts = (geometry.userData['parts'] as SolidPart[] | undefined) ?? [{ start: 0, end: position.count }]
  return parts.map(({ start, end }) => {
    const box = new Box3()
    for (let point = start; point < end; point++) box.expandByPoint(new Vector3().fromBufferAttribute(position, point))
    return box.applyMatrix4(matrixWorld)
  })
}

for (const { id, load } of ROOMS) {
  const things = HOME[id]
  const onVisit = VISIT[id]
  const beside = BESIDE[id]
  if (!things || !onVisit || !beside) throw new Error(`The room "${id}" is not in the lists of this test.`)
  const { room: description } = await load()
  for (const row of [[id], ['a', id, 'b']]) {
    void test(`each shade in the room "${id}" has its thing, at home and on a visit, with ${String(row.length - 1)} rooms beside it`, () => {
      const engine = new Engine(createRenderer() as never, description, SHAPE, false)
      engine.setRow(row)
      const { root, materials, standing } = engine as unknown as { root: Object3D; materials: typeof engine.materials; standing: { group: Object3D; buildBoards: () => void; receiveGuest: (isFriend: boolean) => void; showCart: (isThere: boolean) => boolean } }
      // The wheel has no trays before the library comes.
      standing.buildBoards()
      const isShade = ({ material }: MeshOf) => material === materials.shade || material === materials.footShade

      let hasNeighbors = row.length > 1
      const check = (state: string, own: readonly ShadedThing[]) => {
        const expected = [...own, ...(hasNeighbors ? [beside] : [])].sort()
        root.updateMatrixWorld(true)
        const [shades, solids]: [MeshOf[], MeshOf[]] = [[], []]
        standing.group.traverseVisible((object) => {
          if (!(object instanceof Mesh)) return
          const mesh = object as MeshOf
          if (isShade(mesh)) shades.push(mesh)
          else if (!SURFACES.includes(mesh.name) && mesh.material !== materials.wainscot) solids.push(mesh)
        })
        const drawn = shades.filter(({ parent }) => parent === standing.group).flatMap(shadesOf)
        // The name of a shade can be wrong, so the test looks for a thing at the middle of the shade.
        const boxes = solids.flatMap(solidsOf)
        const alone = drawn.filter(({ box: shade }) => {
          const size = shade.getSize(new Vector3())
          const middle = shade.clone().expandByVector(size.clone().multiplyScalar(-0.25))
          if (size.y < size.z) middle.max.y += NEAR_MM
          else middle.max.z += NEAR_MM
          return !boxes.some((box) => box.intersectsBox(middle))
        })
        assert.deepEqual(alone.map(({ of, box }) => `${of ?? 'beside the room'} at ${box.getCenter(new Vector3()).toArray().map(Math.round).join()}`), [], `${state}: these shades have no thing`)
        assert.deepEqual([...new Set(drawn.flatMap(({ of }) => of ?? []))].sort(), expected, state)
      }

      check('at home', things)
      standing.receiveGuest(true)
      check('on a visit', onVisit)
      standing.showCart(false)
      check('on a visit without a wishlist', onVisit.filter((thing) => thing !== 'wheel'))
      // Another neighbor builds the shades again.
      hasNeighbors = !hasNeighbors
      engine.setRow(row.length > 1 ? [id] : ['a', id, 'b'])
      check('on a visit without a wishlist, after a change of the rooms', onVisit.filter((thing) => thing !== 'wheel'))
      standing.showCart(true)
      standing.receiveGuest(false)
      check('at home again', things)
      engine.dispose()
    })
  }
}
