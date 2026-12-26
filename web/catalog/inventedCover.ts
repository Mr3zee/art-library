import { crc32, deflateSync } from 'node:zlib'
import type { Drive } from './types.ts'

const [WIDTH, HEIGHT] = [200, 300]

type Color = readonly [red: number, green: number, blue: number]
const mix = (a: Color, b: Color, share: number) => a.map((value, index) => Math.round(value + ((b[index] ?? 0) - value) * share))

/** A sun over three hills. No real book has this cover. */
function colorAt(x: number, y: number) {
  const hills: [at: number, color: Color][] = [
    [255 + 12 * Math.sin(x / 30 + 1), [24, 44, 58]],
    [215 + 18 * Math.sin(x / 41 + 4), [40, 84, 92]],
    [180 + 14 * Math.sin(x / 25), [96, 132, 118]],
  ]
  const hill = hills.find(([at]) => y > at)
  if (hill) return hill[1]
  const isSun = Math.hypot(x - 128, y - 120) < 38
  return isSun ? [246, 222, 160] : mix([196, 78, 52], [240, 168, 92], y / 200)
}

function png(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [size, check] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    check.writeUInt32BE(crc32(body))
    return Buffer.concat([size, body, check])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(WIDTH, 0)
  header.writeUInt32BE(HEIGHT, 4)
  header.set([8, 2], 8)
  const lines = Array.from({ length: HEIGHT }, (_, y) => Buffer.from([0, ...Array.from({ length: WIDTH }, (_, x) => colorAt(x, y)).flat()]))
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(lines))), chunk('IEND', Buffer.alloc(0))])
}

/** Each book of the demo gets an invented picture for its front, and no request goes to the internet. */
export const withCovers: Drive = async (page) => {
  const body = png()
  await page.route('https://covers.openlibrary.org/**', (route) => route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body }))
}

/** No generated picture of the demo loads, so each front has its drawn title. */
export const withoutCovers: Drive = (page) => page.addInitScript(() => {
  const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')
  if (!source) return
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    ...source,
    set(this: HTMLImageElement, url: string) { source.set?.call(this, url.startsWith('data:image/svg') ? 'data:,' : url) },
  })
})
