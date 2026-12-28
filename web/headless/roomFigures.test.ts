import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, InstancedMesh, Mesh, MeshStandardMaterial, type Object3D } from 'three'

const { DESK } = await import('../src/world/deskPlan.ts')
const { SLOT } = await import('../src/world/objects/deskForm.ts')
const { SOLID } = await import('../src/world/solidMarks.ts')
const { BASE, FIGURE_PLACE, FIGURES, figureX, SIGN, STEP } = await import('../src/world/figures/figurePlan.ts')
const { paintPart, PRINT_NAMES, printPart, rimPart, RIMS, spinePart, SPINES } = await import('../src/world/figures/figurePicture.ts')
const { buildFigure } = await import('../src/world/rooms/figures.ts')
const { RoomFigures } = await import('../src/world/figures/RoomFigures.ts')
const { RoomsSign } = await import('../src/world/figures/RoomsSign.ts')

const paper = () => new MeshStandardMaterial()
const materials = { deskWood: paper(), deskBrass: paper(), footShade: paper(), recipes: { paper } } as unknown as ConstructorParameters<typeof RoomFigures>[0]
const meshesOf = (thing: Object3D) => {
  const meshes: Mesh[] = []
  thing.traverseVisible((object) => { if (object instanceof Mesh) meshes.push(object as Mesh) })
  return meshes
}
/** The box around the solid parts, without the soft shadows. */
const boxOf = (thing: Object3D) => {
  thing.updateMatrixWorld(true)
  return meshesOf(thing).filter(({ userData }) => userData[SOLID] === true).reduce((box, mesh) => box.expandByObject(mesh, true), new Box3())
}
const created = () => {
  const figures = new RoomFigures(materials)
  figures.print(3)
  return figures
}

void test('nothing of a figure is wider than its base, and the bases of two figures don\'t touch', () => {
  for (const name of FIGURES) {
    const parts = Object.values(buildFigure(name)) as Mesh['geometry'][]
    const box = parts.reduce((whole, part) => whole.expandByObject(new Mesh(part), true), new Box3())
    assert.ok(Math.abs(box.max.x - box.min.x - BASE.width) < 0.5, `${name}: ${String(box.max.x - box.min.x)} mm`)
  }
  assert.ok(FIGURE_PLACE.pitch - BASE.width > 4)
  assert.equal((figureX(0, 2, 760) + figureX(1, 2, 760)) / 2, 760)
  // Both stand beside each other on the desk, and their middle is their place.
  const box = boxOf(created().group)
  assert.ok(Math.abs(box.max.x - box.min.x - FIGURE_PLACE.pitch - BASE.width) < 0.5)
  assert.ok(Math.abs((box.max.x + box.min.x) / 2 - FIGURE_PLACE.x) < 0.5)
})

void test('the figures and the strip go along the desk behind the card slot, so nothing is in their way', () => {
  const figures = created()
  figures.strip.visible = true
  figures.strip.userData[SOLID] = true
  const box = boxOf(figures.group)
  assert.ok(box.max.z < -SLOT.depth - SLOT.rim, `The front is at ${box.max.z.toFixed(1)} mm.`)
  assert.ok(box.min.z > DESK.back)
  assert.ok(box.min.y > -0.05, `The lowest point is at ${box.min.y.toFixed(2)} mm.`)
})

void test('the sign stands behind the way of the figures at both of its places', () => {
  const [figures, sign] = [created(), new RoomsSign(materials, paper())]
  const front = boxOf(figures.group).min.z
  for (const isAbove of [false, true]) {
    sign.setPlace(isAbove)
    const box = boxOf(sign.group)
    assert.ok(box.max.z < front, `The sign ends at ${box.max.z.toFixed(1)} mm, and the figures at ${front.toFixed(1)} mm.`)
    assert.ok(box.min.z > DESK.back)
  }
  // The raised card would hide a lower sign in a narrow window.
  assert.ok(SIGN.above.high > DESK.card.height - DESK.inSlot)
})

void test('only the figure of a room that isn\'t open has the slip', () => {
  const figures = created()
  const [left, low, width, height] = printPart('closed')
  /** The sides of the desk, from the middle of the figures, where the words of a slip are. */
  const sides = () => {
    const found = new Set<string>()
    for (const { geometry } of meshesOf(figures.group)) {
      const [rects, points] = [geometry.attributes['pictureRect'], geometry.getAttribute('position')]
      for (let point = 0; rects && point < rects.count; point++) {
        const isSlip = [left, low, width, height].every((value, axis) => Math.abs(rects.getComponent(point, axis) - value) < 1e-6)
        // The slip of an open room is a point inside of its base, where nobody sees it.
        if (isSlip && points.getZ(point) > STEP.front) found.add(points.getX(point) < 0 ? 'books' : 'films')
      }
    }
    return [...found].sort()
  }
  figures.setOpen(() => true)
  assert.deepEqual(sides(), [])
  figures.setOpen((name) => name === 'books')
  assert.deepEqual(sides(), ['films'])
  figures.setOpen((name) => name === 'films')
  assert.deepEqual(sides(), ['books'])
  figures.setOpen(() => false)
  assert.deepEqual(sides(), ['books', 'films'])
})

void test('both figures, a slip, and the sign need at most six draw calls and few triangles', () => {
  const figures = created()
  figures.setOpen((name) => name === 'books')
  const meshes = [figures.group, new RoomsSign(materials, figures.paint).group].flatMap(meshesOf)
  assert.ok(meshes.length <= 6, `${String(meshes.length)} draw calls`)
  const triangles = meshes.reduce((sum, { geometry }) => sum + (geometry.index?.count ?? 0) / 3, 0)
  assert.ok(triangles < 42_000, `${String(triangles)} triangles`)
})

void test('the figures and the strip have the same middle at each place of their way', () => {
  const figures = created()
  figures.strip.visible = true
  for (const middle of [0, 380, FIGURE_PLACE.x]) {
    figures.setMiddle(middle)
    figures.group.updateMatrixWorld(true)
    for (const mesh of meshesOf(figures.group).filter((each) => each === figures.strip || each instanceof InstancedMesh)) {
      const box = new Box3().setFromObject(mesh, true)
      assert.ok(Math.abs((box.min.x + box.max.x) / 2 - middle) < 0.5)
    }
  }
})

void test('the wood of the film cabinet is darker than the wood of the bookcase, in one mesh', () => {
  const wood = meshesOf(created().group).filter((mesh) => mesh instanceof InstancedMesh).map((mesh) => (mesh as Mesh).geometry)
  assert.equal(wood.length, 1)
  const colors = wood[0]?.getAttribute('instanceColor')
  const reds = new Set(Array.from({ length: colors?.count ?? 0 }, (_, point) => colors?.getX(point)))
  assert.equal(reds.size, 2)
  assert.ok(reds.has(1))
})

void test('no part of the picture lies on another part or outside of the picture', () => {
  const cells = [paintPart('enamel'), ...Array.from({ length: SPINES }, (_, index) => spinePart(index)), ...Array.from({ length: RIMS }, (_, index) => rimPart(index)), ...PRINT_NAMES.map(printPart)]
  cells.forEach(([left, low, width, height], index) => {
    assert.ok(left >= 0 && low >= 0 && left + width <= 1 && low + height <= 1, `Part ${String(index)}`)
    for (const [otherLeft, otherLow, otherWidth, otherHeight] of cells.slice(index + 1)) {
      assert.ok(left + width <= otherLeft || otherLeft + otherWidth <= left || low + height <= otherLow || otherLow + otherHeight <= low, `Part ${String(index)} lies on another one.`)
    }
  })
})
