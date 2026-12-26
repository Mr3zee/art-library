import type { Page } from '@playwright/test'

/** How many color values differ between two pictures of the window, and the largest difference. Each value goes from 0 to 255. */
export const comparePictures = (page: Page, before: Buffer, after: Buffer) => page.evaluate(async (pictures) => {
  const [first, second] = await Promise.all(pictures.map(async (source) => {
    const image = new Image()
    image.src = `data:image/png;base64,${source}`
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    const context = canvas.getContext('2d')
    if (!context) throw new Error('There is no canvas.')
    context.drawImage(image, 0, 0)
    return context.getImageData(0, 0, canvas.width, canvas.height).data
  }))
  if (!first || first.length !== second?.length) throw new Error('The pictures have two sizes.')
  const differences = Array.from(first, (value, index) => Math.abs(value - (second[index] ?? 0)))
  return { count: differences.filter((value) => value > 0).length, most: differences.reduce((highest, value) => Math.max(highest, value), 0) }
}, [before, after].map((picture) => picture.toString('base64')))
