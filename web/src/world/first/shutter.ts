import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { askedRoom } from './askedRoom.ts'
import { FOLDS, moveFold, moveSheen } from './curtain.ts'
import { shutterOf } from './looks.ts'
import { createProgress, isFastLoad, type Stage } from './progress.ts'
import { ABOVE, BANDS, placeCloth } from './roll.ts'

/** The knob comes near its end before the shutter starts. */
const LIFT_DELAY_MS = 180
/** The part of a fast lift in which the knob comes to its end. */
const KNOB_SHARE = 0.6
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

/** The knob is on its way to the end. It goes the whole way before the shutter is gone. */
function hurry(root: HTMLElement) {
  for (const motion of root.getAnimations({ subtree: true })) {
    if (!(motion instanceof CSSTransition)) continue
    const left = Number(motion.effect?.getComputedTiming().endTime ?? 0) - Number(motion.currentTime ?? 0)
    motion.playbackRate = Math.max(1, left / (tokens['motion.shutter-fast'] * KNOB_SHARE))
  }
}

function lift(root: HTMLElement, isFast: boolean): Animation[] {
  if (isFast) hurry(root)
  const cloths = [...root.querySelectorAll<HTMLElement>('.first-cloth')]
  // The plate and the rail go around the drum too.
  const things = [...(cloths[0]?.children ?? [])].slice(1)
  for (const cloth of cloths.slice(1)) cloth.append(...things.map((thing) => thing.cloneNode(true)))
  const way = root.clientHeight + ABOVE + SHADOW
  const timing: KeyframeAnimationOptions = { duration: tokens[isFast ? 'motion.shutter-fast' : 'motion.shutter'], delay: isFast ? 0 : LIFT_DELAY_MS, fill: 'both' }
  const motions = BANDS.flatMap((band, index) => {
    const steps = [
      { transform: placeCloth(band, 0), easing: 'ease-out' },
      { transform: placeCloth(band, -DIP), offset: 0.12, easing: 'ease-in-out' },
      { transform: placeCloth(band, way) },
    ]
    return cloths[index]?.animate(steps, timing) ?? []
  })
  const shade = root.querySelector('.first-shade')?.animate({ opacity: [1, 1, 0], offset: [0, 0.75, 1] }, timing)
  return shade ? [...motions, shade] : motions
}

/** The part of the lift in which the board above the curtain stays. Then it goes up too. */
const PELMET_SHARE = 0.72

/** The curtain goes up behind the board above it, fold by fold. */
function raise(root: HTMLElement, isFast: boolean, isCalm: boolean): Animation[] {
  if (isFast) hurry(root)
  const way = root.clientHeight + SHADOW
  const timing = { duration: tokens[isFast ? 'motion.shutter-fast' : 'motion.shutter'], delay: isFast ? 0 : LIFT_DELAY_MS, fill: 'both' as const }
  const width = root.clientWidth / FOLDS
  const folds = [...root.querySelectorAll('.first-fold')].map((fold, index) => fold.animate(moveFold(index, way, width, isCalm), timing))
  const pelmet = root.querySelector('.first-pelmet')?.animate({ translate: ['0 0', '0 0', '0 -300%'], offset: [0, PELMET_SHARE, 1], easing: ['linear', 'ease-in', 'linear'] }, timing)
  const sheens = isCalm ? [] : [...root.querySelectorAll('.first-sheen')].map((sheen, index) => sheen.animate(moveSheen(index), timing))
  return [...folds, ...sheens, ...(pelmet ? [pelmet] : [])]
}
