import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BufferGeometry } from 'three'

const { Mesh, MeshStandardMaterial, Vector3 } = await import('three')
const { planRack } = await import('../src/world/objects/FriendsRack.ts')
const { Letters } = await import('../src/world/objects/Letters.ts')
const { createRoom } = await import('../src/world/room.ts')
const { BOOK_WHEEL } = await import('../src/world/objects/wheelPlan.ts')
const { tokens } = await import('../src/design/design.ts')
const room = createRoom({ bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens, BOOK_WHEEL)

type Step = (seconds: number) => boolean

/** The letters come down one after the other. @returns how far a corner of a letter gets over each limit of its space, in millimeters */
function letFall(count: number, isNew: boolean) {
  const steps = new Set<Step>()
  const motor = { isHurried: false, start: (step: Step) => steps.add(step), stop: (step: Step) => steps.delete(step), lead: () => undefined, redraw: () => undefined }
  const [paper, shade] = [new MeshStandardMaterial(), new MeshStandardMaterial()]
  const letters = new Letters({ materials: { bellPaper: paper, shade }, room, motor } as never)
  letters.setLetters(Array.from({ length: count }, (_, index) => ({ id: String(index), form: `letter-${String(index)}`, kind: 'REQUEST', isNew })))
  const plan = planRack(room)
  const over = { left: 0, right: 0, front: 0, floor: 0 }
  const corner = new Vector3()
  for (let frame = 0; frame < 3000 && steps.size > 0; frame++) {
    for (const step of steps) if (!step(1 / 60)) steps.delete(step)
    letters.group.updateMatrixWorld(true)
    for (const mesh of letters.group.children) {
      if (!(mesh instanceof Mesh) || !mesh.visible || mesh.material === shade) continue
      const position = (mesh.geometry as BufferGeometry).getAttribute('position')
      for (let index = 0; index < position.count; index++) {
        corner.fromBufferAttribute(position, index).applyMatrix4(mesh.matrixWorld)
        over.left = Math.max(over.left, plan.letters.left - corner.x)
        over.right = Math.max(over.right, corner.x - plan.letters.right)
        over.front = Math.max(over.front, corner.z - plan.letters.front)
        over.floor = Math.max(over.floor, plan.floor - corner.y)
      }
    }
  }
  assert.equal(steps.size, 0, 'The letters come to rest.')
  return over
}

for (const count of [1, 3, 14]) {
  void test(`${String(count)} letters fall and rock between the wires of the rack`, () => {
    for (const [side, far] of Object.entries(letFall(count, true))) assert.ok(far < 0.3, `${side}: ${far.toFixed(2)} mm`)
  })
}
