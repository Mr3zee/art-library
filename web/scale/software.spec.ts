import { expect } from '@playwright/test'
import { open, test } from './room.ts'

const isSoftware = Boolean(process.env['CI'])

test('only a computer without a graphics card has the simple picture', async ({ page }) => {
  await open(page, 0)
  const picture = await page.evaluate(() => {
    const { renderer, materials, objects } = window.room.engine
    let plumes = 0
    objects.duster.group.traverse((object) => {
      const { material, geometry } = object as unknown as { material?: { transparent: boolean }; geometry: { index: { count: number } | null } }
      if (material?.transparent) plumes += (geometry.index?.count ?? 0) / 3
    })
    return { isSlow: materials.isSlow, hasSmoothEdges: renderer.getContext().getContextAttributes()?.antialias, plumes }
  })
  expect(picture.isSlow).toBe(isSoftware)
  expect(picture.hasSmoothEdges).toBe(!isSoftware)
  if (isSoftware) expect(picture.plumes).toBeLessThan(6000)
  else expect(picture.plumes).toBeGreaterThan(9000)
})
