/** A noise with values from 0 to 1. It repeats after `periodX` and `periodY`, so a tile has no seam. */
export type Noise = (x: number, y: number, periodX: number, periodY: number) => number

/** The same seed gives the same noise on each device. */
export function createNoise(seed: number): Noise {
  const lattice = (x: number, y: number) => hash(x, y, seed)
  return (x, y, periodX, periodY) => {
    const left = Math.floor(x)
    const top = Math.floor(y)
    const u = smooth(x - left)
    const v = smooth(y - top)
    const x0 = wrap(left, periodX)
    const x1 = wrap(left + 1, periodX)
    const y0 = wrap(top, periodY)
    const y1 = wrap(top + 1, periodY)
    const upper = lattice(x0, y0) * (1 - u) + lattice(x1, y0) * u
    const lower = lattice(x0, y1) * (1 - u) + lattice(x1, y1) * u
    return upper * (1 - v) + lower * v
  }
}

/** Returns a stable value from 0 to 1 for three integers. */
export function hash(x: number, y: number, seed: number): number {
  let value = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1)
  value = Math.imul(value ^ (value >>> 15), 0x85ebca6b)
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35)
  return ((value ^ (value >>> 16)) >>> 0) / 0xffffffff
}

export function wrap(value: number, period: number): number {
  return ((value % period) + period) % period
}

function smooth(value: number): number {
  return value * value * (3 - 2 * value)
}
