import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { askedRoom } from './askedRoom.ts'
import { FOLDS, moveFold } from './curtain.ts'
import { shutterOf } from './looks.ts'
import { createProgress, isFastLoad, type Stage } from './progress.ts'
import { ABOVE, BANDS, placeCloth } from './roll.ts'

/** The last way of the knob, or the last lamps of the hem. The shutter starts when they are at the end, so a long last way gets faster. */
const LAST_WAY_MS = { slow: 340, fast: 150 }
/** The part of the lift in which the drum above the window stays. Then it follows the rail out of the window. */
const DRUM_SHARE = 0.78
/** Before the lift, the shutter goes down a little. */
const DIP = 5
/** The shadow of the rail. */
const SHADOW = 60

/** The shutter is a part of `index.html`, see `firstPicture.ts`. After the lift, it is gone. */
const findShutter = () => document.getElementById('first')

/** The shutter is in front of the room, so nobody sees what happens there. */
export const isCovered = () => findShutter() !== null

const progress = createProgress((share) => {
  findShutter()?.style.setProperty('--first-progress', String(share))
})

/** All sums of the progress so far, also the ones that no frame showed. */
export const progressSums = progress.sums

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

/** @param part the part of the stage that is done, from 0 to 1. With the calm setting, the knob has only the places of the complete stages. */
export function reachStage(stage: Stage, part = 1) {
  if (part === 1 || !prefersReducedMotion()) progress.reach(stage, part)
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
  progress.finish()
  const motions = openingOf(root, hasRoom)
  await Promise.allSettled(motions.map(({ finished }) => finished))
  root.remove()
}

function openingOf(root: HTMLElement, hasRoom: boolean): Animation[] {
  const isCalm = prefersReducedMotion()
  const isFast = isFastLoad(performance.now(), firstPaint())
  if (hasRoom && shutterOf(askedRoom) === 'curtain') return raise(root, isFast, isCalm)
  if (hasRoom && !isCalm) return lift(root, isFast)
  return [root.animate({ opacity: [1, 0] }, { duration: tokens['motion.fade'], fill: 'forwards' })]
}

const firstPaint = () => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null

/**
 * The sign of progress is on its way to the end, and it goes the whole way.
 *
 * @returns the time until it is there, in milliseconds. The shutter starts then.
 */
function finishProgress(root: HTMLElement, isFast: boolean): number {
  let last = 0
  for (const motion of root.getAnimations({ subtree: true })) {
    if (!(motion instanceof CSSTransition)) continue
    const left = Number(motion.effect?.getComputedTiming().endTime ?? 0) - Number(motion.currentTime ?? 0)
    motion.playbackRate = Math.max(1, left / LAST_WAY_MS[isFast ? 'fast' : 'slow'])
    last = Math.max(last, left / motion.playbackRate)
  }
  return last
}

function lift(root: HTMLElement, isFast: boolean): Animation[] {
  const delay = finishProgress(root, isFast)
  const cloths = [...root.querySelectorAll<HTMLElement>('.first-cloth')]
  // The plate and the rail go around the drum too.
  const things = [...(cloths[0]?.children ?? [])].slice(1)
  for (const cloth of cloths.slice(1)) cloth.append(...things.map((thing) => thing.cloneNode(true)))
  const way = root.clientHeight + ABOVE + SHADOW
  const timing: KeyframeAnimationOptions = { duration: tokens[isFast ? 'motion.shutter-fast' : 'motion.shutter'], delay, fill: 'both' }
  const motions = BANDS.flatMap((band, index) => {
    const steps = [
      { transform: placeCloth(band, 0), easing: 'ease-out' },
      { transform: placeCloth(band, -DIP), offset: 0.12, easing: 'ease-in-out' },
      { transform: placeCloth(band, way) },
    ]
    return cloths[index]?.animate(steps, timing) ?? []
  })
  const shade = root.querySelector('.first-shade')?.animate({ translate: ['0 0', '0 0', '0 -100%'], offset: [0, DRUM_SHARE, 1], easing: ['linear', 'ease-in-out', 'linear'] }, timing)
  return shade ? [...motions, shade] : motions
}

/** The part of the lift in which the board above the curtain stays. Then it goes up too. */
const PELMET_SHARE = 0.72

/** The curtain goes up behind the board above it, fold by fold. Each part of the title has the motion of its fold. */
function raise(root: HTMLElement, isFast: boolean, isCalm: boolean): Animation[] {
  const delay = finishProgress(root, isFast)
  const way = root.clientHeight + SHADOW
  const timing = { duration: tokens[isFast ? 'motion.shutter-fast' : 'motion.shutter'], delay, fill: 'both' as const }
  const width = root.clientWidth / FOLDS
  const folds = [...root.querySelectorAll('.first-fold')].map((fold, index) => fold.animate(moveFold(index % FOLDS, way, width, isCalm), timing))
  const pelmet = root.querySelector('.first-pelmet')?.animate({ translate: ['0 0', '0 0', '0 -300%'], offset: [0, PELMET_SHARE, 1], easing: ['linear', 'ease-in', 'linear'] }, timing)
  return [...folds, ...(pelmet ? [pelmet] : [])]
}
