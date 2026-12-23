import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { createProgress, isFastLoad, type Stage } from './progress.ts'
import { ABOVE, BANDS, placeCloth } from './roll.ts'

/** The whole way of the shutter. A fast load has the same motion in less time. */
const LIFT_MS = 900
const FAST_LIFT_MS = 320
/** The knob comes near its end before the shutter starts. */
const LIFT_DELAY_MS = 180
const FADE_MS = 300
/** Before the lift, the shutter goes down a little. */
const DIP = 5
/** The shadow of the rail. */
const SHADOW = 60

/** The shutter is a part of `index.html`, see `firstPicture.ts`. After the lift, it is gone. */
const findShutter = () => document.getElementById('first')

const progress = createProgress((share) => {
  findShutter()?.style.setProperty('--first-progress', String(share))
})

function say(text: string) {
  const status = findShutter()?.querySelector('[role=status]')
  if (status) status.textContent = text
}

/** The app runs. From now on it knows about each failure, so the time limit of the style sheet ends. */
export function startShutter() {
  const root = findShutter()
  if (!root) return
  root.dataset['phase'] = 'load'
  say('The library is opening.')
  progress.reach('script')
}

export function reachStage(stage: Stage) {
  progress.reach(stage)
}

/** The app stopped before the room was there. A paper on the shutter says it. */
export function failShutter() {
  const root = findShutter()
  if (!root || root.dataset['phase'] === 'open') return
  root.dataset['phase'] = 'failed'
  say('The library didn’t open.')
}

/**
 * Opens the shutter and takes it out of the page.
 *
 * @param hasRoom without a room, the shutter gives way to the lists
 */
export async function openShutter(hasRoom: boolean): Promise<void> {
  const root = findShutter()
  if (!root || root.dataset['phase'] === 'open') return
  root.dataset['phase'] = 'open'
  const motion = hasRoom && !prefersReducedMotion() ? lift(root, isFastLoad(performance.now(), firstPaint())) : [root.animate({ opacity: [1, 0] }, { duration: FADE_MS, fill: 'forwards' })]
  progress.finish()
  await Promise.allSettled(motion.map(({ finished }) => finished))
  root.remove()
}

const firstPaint = () => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null

function lift(root: HTMLElement, isFast: boolean): Animation[] {
  root.dataset['lift'] = isFast ? 'fast' : 'full'
  const cloths = [...root.querySelectorAll<HTMLElement>('.first-cloth')]
  // The plate and the rail go around the drum too.
  const things = [...(cloths[0]?.children ?? [])].slice(1)
  for (const cloth of cloths.slice(1)) cloth.append(...things.map((thing) => thing.cloneNode(true)))
  const way = root.clientHeight + ABOVE + SHADOW
  const timing: KeyframeAnimationOptions = { duration: isFast ? FAST_LIFT_MS : LIFT_MS, delay: isFast ? 0 : LIFT_DELAY_MS, fill: 'both' }
  const motions = BANDS.flatMap((band, index) => {
    const steps = [
      { transform: placeCloth(band, 0), easing: 'ease-out' },
      { transform: placeCloth(band, -DIP), offset: 0.12, easing: 'cubic-bezier(0.5, 0, 0.4, 1)' },
      { transform: placeCloth(band, way) },
    ]
    return cloths[index]?.animate(steps, timing) ?? []
  })
  const shade = root.querySelector('.first-shade')?.animate({ opacity: [1, 1, 0], offset: [0, 0.75, 1] }, timing)
  return shade ? [...motions, shade] : motions
}
