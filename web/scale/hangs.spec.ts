import { expect, type Page } from '@playwright/test'
import { turnLampOff } from './contrast.ts'
import { NIGHTLY, open, openBook, rest, test } from './room.ts'
import { expectSolid } from './watch.ts'

interface Area { x: number; y: number; width: number; height: number }

/** The brightness of each pixel, from 0 to 255. */
const readTones = async (page: Page, clip: Area) => {
  const image = (await page.screenshot({ scale: 'css', clip })).toString('base64')
  return page.evaluate(async (image) => {
    const picture = new Image()
    picture.src = `data:image/png;base64,${image}`
    await picture.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height })
    const context = canvas.getContext('2d')
    if (!context) throw new Error('There is no canvas.')
    context.drawImage(picture, 0, 0)
    const { data } = context.getImageData(0, 0, picture.width, picture.height)
    return { width: picture.width, tones: Array.from({ length: data.length / 4 }, (_, at) => 0.2126 * (data[at * 4] ?? 0) + 0.7152 * (data[at * 4 + 1] ?? 0) + 0.0722 * (data[at * 4 + 2] ?? 0)) }
  }, image)
}

/** The shadow of the pad ends this far from it, in parts of its height. */
const CONTACT = 0.2

test('the ink pad has one narrow shadow, and its stamp has none beside it', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  for (const light of ['day', 'night']) {
    if (light === 'night') await turnLampOff(page)
    const book = await openBook(page, 'Foundation')
    const pocket = await page.locator('.page-pocket').boundingBox()
    if (!pocket) throw new Error('There is no pocket.')
    // The pocket and the inner side of the cover below it. Its words and the note don't change.
    const clip = { x: Math.round(pocket.x + pocket.width * 0.3), y: Math.round(pocket.y + 3), width: Math.round(pocket.width * 0.7), height: Math.round(pocket.height * 1.15) }
    const before = await readTones(page, clip)
    await book.getByRole('button', { name: 'Write a line' }).click()
    await rest(page)
    const after = await readTones(page, clip)
    const pad = await page.locator('.ink-pad').boundingBox()
    if (!pad) throw new Error('There is no pad.')
    const edge = pad.height * CONTACT
    let checked = 0
    let worst = 0
    after.tones.forEach((tone, at) => {
      const [x, y] = [clip.x + (at % after.width) + 0.5, clip.y + Math.floor(at / after.width) + 0.5]
      const isAtPad = x > pad.x - edge && x < pad.x + pad.width + edge && y > pad.y - edge && y < pad.y + pad.height + edge
      // The handle of the stamp comes to the reader over the lower right side of the pad.
      if (isAtPad || (x > pad.x + pad.width * 0.3 && y > pad.y)) return
      checked++
      worst = Math.max(worst, (before.tones[at] ?? 0) - tone)
    })
    expect(checked, light).toBeGreaterThan(5000)
    expect(worst, `${light}: a place beside the pad is darker than without the pad`).toBeLessThan(8)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(book).toHaveCount(0)
    await rest(page)
  }
})

/** The free ends of the threads and cords of the tags, and how far each one is from the thing that holds it, in millimeters. */
const readEnds = (page: Page) =>
  page.evaluate(() => {
    const { duster } = window.room.engine.objects
    type Part = import('three').Object3D
    const { group } = duster
    const { materials } = window.room.engine
    group.updateMatrixWorld(true)
    const Point = group.position.constructor as new (x: number, y: number, z: number) => import('three').Vector3
    const at = (part: Part, x: number, y: number, z: number) => new Point(x, y, z).applyMatrix4(part.matrixWorld)
    const all: import('three').Mesh[] = []
    group.traverse((each) => { if ('isMesh' in each) all.push(each as import('three').Mesh) })
    const boxOfMesh = (mesh: import('three').Mesh) => {
      mesh.geometry.computeBoundingBox()
      return mesh.geometry.boundingBox ?? new Error('no box')
    }
    const wide = (mesh: import('three').Mesh) => { const box = boxOfMesh(mesh); return box instanceof Error ? 0 : box.max.x - box.min.x }
    const rail = all.filter(({ material }) => material === materials.brass).sort((a, b) => wide(b) - wide(a))[0]
    if (!rail) throw new Error('There is no rail.')
    const half = wide(rail) / 2
    const threads = all.filter(({ material, userData }) => (material === materials.cord || material === materials.twine) && userData['isSolid'] === true)
    // The thread of a tag has its loop at its own origin. A cord goes from the handle to the rail.
    const tags = threads.filter(({ parent }) => parent !== group && parent?.visible === true)
    const cords = threads.filter(({ parent }) => parent === group)
    const fromRail = (point: import('three').Vector3) => {
      const local = rail.worldToLocal(point.clone())
      return Math.hypot(Math.max(0, Math.abs(local.x) - half), local.y, local.z)
    }
    const body = all.find(({ material }) => material === materials.toolWood)?.parent
    if (!body) throw new Error('There is no handle.')
    const fromHandle = (point: import('three').Vector3) => {
      const local = body.worldToLocal(point.clone())
      return Math.hypot(local.x, local.z) + Math.max(0, local.y)
    }
    return {
      isShown: rail.parent?.visible === true,
      tags: tags.map((tag) => fromRail(at(tag, 0, 0, 0))),
      cords: cords.map((cord) => ({ rail: fromRail(at(cord, 0, -0.5, 0)), handle: fromHandle(at(cord, 0, 0.5, 0)) })),
    }
  })

test('each tag of the duster hangs from the rail, and the rail hangs from the handle, on the whole way', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await expectSolid(page, 'the tags come, one is lifted, and they go', async () => {
    await page.locator('[data-object="duster"]').focus()
    await page.keyboard.press('Enter')
    const expectHeld = async (count = 5) => {
      const { isShown, tags, cords } = await readEnds(page)
      if (!isShown) return false
      expect(tags).toHaveLength(count)
      expect(cords).toHaveLength(2)
      expect(Math.max(...tags, ...cords.flatMap(({ rail, handle }) => [rail, handle]))).toBeLessThan(1)
      return true
    }
    await expect.poll(expectHeld).toBe(true)
    await rest(page)
    expect(await expectHeld()).toBe(true)
    await page.keyboard.press('ArrowRight')
    await rest(page)
    expect(await expectHeld()).toBe(true)
    // After a tidy-up, one more tag hangs from a longer rail.
    await page.keyboard.press('Enter')
    await rest(page)
    await page.locator('[data-object="duster"]').focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => expectHeld(6)).toBe(true)
    await rest(page)
    expect(await expectHeld(6)).toBe(true)
    // The next shelf has five tags again.
    await page.keyboard.press('ArrowDown')
    await rest(page)
    expect(await expectHeld()).toBe(true)
    await page.keyboard.press('Escape')
    await rest(page)
  })
})

for (const [width, height] of [[1150, 650], [820, 600], [1440, 900]] as const) {
  test.describe(`at ${String(width)}x${String(height)}`, () => {
    test.use({ viewport: { width, height } })
    test(`nothing is in front of the spare label holder, ${String(width)}x${String(height)}`, { tag: NIGHTLY }, async ({ page }) => {
      await open(page, 0)
      expect(await page.evaluate(() => window.room.coversOf('spareLabel'))).toEqual([])
    })
  })
}
