/** The points of each thing on the window in one frame, see `Stand.trail`. */
export type Trail = Readonly<Record<string, readonly (readonly [x: number, y: number] | null)[]>>

export interface Pace {
  /** The length of the motion, in seconds. */
  seconds: number
  /** The share of the time in which 80 percent of the movement happens, from 0 to 1. A constant speed has 0.8. */
  share: number
  /** The share of the time after the last visible movement. */
  tail: number
  /** The longest way of a thing in one frame, in CSS pixels. */
  fastest: number
  /** The movement of all things in each frame, in CSS pixels. */
  speeds: number[]
}

export const STEPS_IN_SECOND = 60
const MOST_OF_IT = 0.8
/** Nobody sees a smaller step on the window. */
const LEAST_PX = 0.3

/** The way of a thing between two frames: the one of its fastest point. A point that comes into the window has no way yet. */
function wayOf(before: Trail[string] | undefined, after: Trail[string]): number {
  if (before?.length !== after.length) return 0
  return Math.max(0, ...after.map((point, at) => {
    const old = before[at]
    return point && old ? Math.hypot(point[0] - old[0], point[1] - old[1]) : 0
  }))
}

/** @param trails the start of the motion, and then one entry for each frame */
export function paceOf(trails: readonly Trail[]): Pace {
  const ways = trails.slice(1).map((trail, at) => Object.entries(trail).map(([name, points]) => wayOf(trails[at]?.[name], points)))
  const speeds = ways.map((each) => each.filter((way) => way >= LEAST_PX).reduce((sum, way) => sum + way, 0))
  const all = speeds.reduce((sum, speed) => sum + speed, 0)
  const length = Math.max(1, speeds.length)
  let [left, frames] = [all * MOST_OF_IT, 0]
  for (const speed of speeds.toSorted((a, b) => b - a)) {
    if (left <= 1e-9) break
    left -= speed
    frames++
  }
  return {
    seconds: length / STEPS_IN_SECOND,
    share: frames / length,
    tail: (length - 1 - speeds.findLastIndex((speed) => speed > 0)) / length,
    fastest: Math.max(0, ...ways.flat()),
    speeds: speeds.map((speed) => Math.round(speed * 10) / 10),
  }
}

/** A motion has the fault when most of it is in less than this share of its time, or when it stands still for more than `LONG_TAIL` of it. */
const SHORT_SHARE = 1 / 3
const LONG_TAIL = 1 / 4
export const isUneven = ({ share, tail }: Pick<Pace, 'share' | 'tail'>): boolean => share < SHORT_SHARE || tail > LONG_TAIL
/** How far a motion is over the limits. */
const badness = ({ share, tail }: Pick<Pace, 'share' | 'tail'>): number => Math.max(SHORT_SHARE / Math.max(share, 0.01), tail / LONG_TAIL)

/** The worst motions first. A motion with the fault has a `!`. */
export function tableOf(rows: readonly (Pace & { id: string; motion: string })[], lines: number): string {
  const percent = (value: number) => `${String(Math.round(value * 100))}%`.padStart(6)
  const uneven = rows.filter(isUneven).length
  return [
    `${String(uneven)} of ${String(rows.length)} motions are uneven (!).`,
    `  ${'element'.padEnd(26)} ${'motion'.padEnd(42)} length 80% in  still end  fastest`,
    ...rows.toSorted((a, b) => badness(b) - badness(a)).slice(0, Math.max(0, lines - 2)).map((row) =>
      `${isUneven(row) ? '!' : ' '} ${row.id.padEnd(26)} ${row.motion.padEnd(42)} ${row.seconds.toFixed(2)} s ${percent(row.share)}  ${percent(row.tail)}   ${String(Math.round(row.fastest)).padStart(4)} px`),
  ].join('\n')
}
