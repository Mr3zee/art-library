/** One fold, one part of the hem, and one lamp for each. */
export const FOLDS = 12

/** The seam at the middle starts first, and the edges of the window start later by this part of the lift: 126 ms of a slow one. */
export const WAVE = 126 / 900
/** The most that a fold becomes narrower, as a share of its width, and the most that it leans, in degrees. */
export const NARROWER = 0.07
export const LEAN = 0.8
/** Before the lift, the curtain goes down a little. */
const DIP = { pixels: 5, share: 0.12 }
/** The browser goes straight from step to step. */
const STEPS = 30

/** How far a fold goes below its neighbors at each side, so no motion opens a gap: a share of the height for the lean, and a share of the width for the rest. */
export const OVERLAP = { height: 0.0078, width: 0.0034, pixels: 1 }

const smooth = (share: number) => share * share * (3 - 2 * share)
const within = (share: number) => Math.min(1, Math.max(0, share))

/** How far a seam is up at a moment of the lift. The seams are the lines between two folds, and the edges of the window. */
export function liftOf(seam: number, moment: number, way: number, isCalm: boolean): number {
  if (isCalm) return way * smooth(moment)
  // The delay grows with the square of the distance, so the hem is an arch without a corner.
  const share = within((moment - (seam / (FOLDS / 2) - 1) ** 2 * WAVE) / (1 - WAVE))
  if (share < DIP.share) return -DIP.pixels * smooth(share / DIP.share)
  return -DIP.pixels + (way + DIP.pixels) * smooth((share - DIP.share) / (1 - DIP.share))
}

const round = (value: number) => String(Math.round(value * 1000) / 1000)

/**
 * The way of a fold out of the window. Both of its sides follow their seams, so the hem and the letters stay in one piece while the curtain makes a
 * soft wave. The folds lean to the left and to the right in turn, so they close and open.
 *
 * @param way the complete way up in pixels
 * @param width the width of a fold in pixels
 * @param isCalm all folds go up together and stay straight
 */
export function moveFold(index: number, way: number, width: number, isCalm: boolean): Keyframe[] {
  const side = index % 2 === 0 ? 1 : -1
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const moment = step / STEPS
    const [left, right] = [index, index + 1].map((seam) => liftOf(seam, moment, way, isCalm)) as [number, number]
    const rise = `translateY(${round(-(left + right) / 2)}px)`
    if (isCalm) return { transform: rise }
    const slope = (Math.atan2(left - right, width) * 180) / Math.PI
    const narrow = 1 - NARROWER * Math.sin(moment * Math.PI)
    const lean = side * LEAN * Math.sin(moment * Math.PI * 2)
    return { transform: [rise, `skewY(${round(slope)}deg)`, `scaleX(${round(narrow)})`, `skewX(${round(lean)}deg)`].join(' ') }
  })
}

/** The light on a fold goes so far to a side, as a share of its width, and it gets so much narrower while the hem pulls the cloth together. */
const SHEEN = { way: 0.2, narrower: 0.42 }

/**
 * The light on the round of a fold. A curtain that goes up pulls its folds together: each fold gets deeper and turns a little, so the light on it wanders
 * and gets thinner. Two neighbors turn to different sides.
 */
export function moveSheen(index: number): Keyframe[] {
  const side = index % 2 === 0 ? 1 : -1
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const moment = step / STEPS
    const share = smooth(moment)
    const x = side * SHEEN.way * share * Math.sin(moment * Math.PI * 2.4 + index * 0.5)
    return { transform: `translateX(${round(x * 100)}%) scaleX(${round(1 - SHEEN.narrower * smooth(within(moment * 1.6)))})` }
  })
}
