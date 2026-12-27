/** One fold, one part of the hem, and one lamp for each. */
export const FOLDS = 12

/** The seam at the middle starts first, and the edges of the window start later by this part of the lift: 126 ms of a slow one. */
export const WAVE = 126 / 900
/** The most that a fold becomes narrower or wider, as a share of its width, and the most that it leans, in degrees. */
export const NARROWER = 0.07
export const LEAN = 0.8
/** Before the lift, the curtain goes down a little. */
const DIP = { pixels: 5, share: 0.12 }
/** The browser goes straight from step to step. */
const STEPS = 30

/** How far a fold goes below its neighbors at each side, so no motion opens a gap: a share of the height for the lean, and a share of the width for the rest. */
export const OVERLAP = { height: 0.0092, width: 0.0008, pixels: 1.5 }
/** The middle of the title, as a share of the height. The folds lean around it, so its letters stay in one piece. The style sheet has the same place. */
export const PIVOT = 0.4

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

const round = (value: number) => String(Math.round(value * 100_000) / 100_000)

/** How far a seam is at the side at a moment, in parts of the width of a fold. Each second one stays, so a fold gets narrower while its neighbor gets wider. */
const shiftOf = (seam: number, moment: number) => (seam % 2 === 0 ? 0 : (seam % 4 === 1 ? 1 : -1) * NARROWER * Math.sin(moment * Math.PI))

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
    const [from, to] = [shiftOf(index, moment), shiftOf(index + 1, moment)]
    const wide = 1 + to - from
    const slope = (Math.atan2(left - right, width * wide) * 180) / Math.PI
    const lean = side * LEAN * Math.sin(moment * Math.PI * 2)
    return { transform: [`translateX(${round(((from + to) / 2) * width)}px)`, rise, `skewY(${round(slope)}deg)`, `scaleX(${round(wide)})`, `skewX(${round(lean)}deg)`].join(' ') }
  })
}
