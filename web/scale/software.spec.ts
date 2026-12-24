import { expect } from '@playwright/test'
import { open, rest, test } from './room.ts'

const isSoftware = Boolean(process.env['CI'])

test('only a computer without a graphics card has the simple picture', async ({ page }) => {
  await open(page, 0)
  const picture = await page.evaluate(() => {
    const { picture, materials, objects } = window.room.engine
    let plumes = 0
    objects.duster.group.traverse((object) => {
      const { material, geometry } = object as unknown as { material?: { transparent: boolean }; geometry: { index: { count: number } | null } }
      if (material?.transparent) plumes += (geometry.index?.count ?? 0) / 3
    })
    return { isSlow: materials.isSlow, hasSmoothEdges: picture.hasSmoothEdges, plumes }
  })
  expect(picture.isSlow).toBe(isSoftware)
  expect(picture.hasSmoothEdges).toBe(!isSoftware)
  if (isSoftware) expect(picture.plumes).toBeLessThan(6000)
  else expect(picture.plumes).toBeGreaterThan(9000)
})

for (const [name, isAllowed] of [['shows a note in place of the room', false], ['starts the room for the tests of the CI', true]] as const) {
  test(`a browser without a graphics card ${name}`, async ({ page }) => {
    await page.addInitScript((isAllowed) => {
      Object.assign(window, { roomWithoutCard: isAllowed })
      const getParameter = Reflect.get(WebGL2RenderingContext.prototype, 'getParameter')
      WebGL2RenderingContext.prototype.getParameter = function (this: WebGL2RenderingContext, name) {
        return name === this.RENDERER ? 'llvmpipe (LLVM 19.1.0, 256 bits)' : (getParameter.call(this, name) as unknown)
      }
    }, isAllowed)
    await page.goto('/')
    const note = page.getByRole('heading', { name: 'The library needs a graphics card' })
    await expect(page.locator('#first')).toHaveCount(0)
    if (isAllowed) {
      await rest(page)
      await expect(note).toHaveCount(0)
      expect(await page.evaluate(() => window.room.books.length)).toBeGreaterThan(0)
      return
    }
    await expect(note).toBeVisible()
    await expect(page.locator('canvas, .world')).toHaveCount(0)
    expect(await page.evaluate(() => 'room' in window)).toBe(false)
    await expect(page.getByRole('link', { name: 'More help' })).toHaveAttribute('href', /\/run\/troubleshooting\.html#the-library-needs-a-graphics-card$/)
    // The whole note is in the window, or the page scrolls to the rest of it.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}
