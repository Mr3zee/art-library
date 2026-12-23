import { smooth, type Pose } from './pose.ts'

/** The back of the nearest books in front of the shelf. The knobs of the doors, the cornice, and the sign are behind it. */
export const FRONT_MM = 27
const BETWEEN_MM = 4
/** Books in more lanes than this would come too near to the reader, so they go in rounds. */
const MAX_LANES = 4
/** Two books that touch at the start and at the end can pass this near. */
const SLACK_MM = 0.3

/** A book that changes its place. */
export interface Mover {
  from: Pose
  to: Pose
  thickness: number
  height: number
  width: number
  /** The book is in front of the shelf already, because a new action came during the last one. */
  isOut: boolean
}

/** The way of one book in the time of the shuffle, in seconds. */
export interface Track {
  outAt: number
  acrossAt: number
  /** The depth of the lane where the book passes the other ones. */
  lane: number
  /** The book waits in the new row in front of the shelf, after its round and before the row goes in. */
  frontAt: number
  front: number
  /** From this time on, the book can go in when its gap is open. */
  inAt: number
}

export interface Shuffle {
  tracks: Track[]
  /** The number of the lanes that the books use at the same time, with the one for the new row. */
  lanes: number
  out: number
  across: number
}

/** The time to come out, to go across, and to go in, for one round and for more of them. */
const SECONDS = [[0.27, 0.46], [0.22, 0.34], [0.16, 0.25]] as const
export const IN_SECONDS = 0.36
/** The books don't go in all at the same moment. */
const RIPPLE = 0.16

/**
 * Plans how many books change their places without passing through each other. Each book comes straight out of the shelf,
 * goes across in its own lane, and goes straight in. Two books share a lane only when their ways don't meet. For many
 * lanes, the books go in rounds: the new row grows in front of the lanes, and it goes in as a whole.
 *
 * At the start and at the end, no book is in front of another one, so the ways in and out are always free.
 *
 * @param delayOf when a book can come out, in seconds
 * @param nearest the back of the books in the first lane
 */
export function planShuffle(movers: readonly Mover[], delayOf: (mover: Mover) => number = () => 0, nearest = FRONT_MM): Shuffle {
  const lanes = colorLanes(movers)
  const count = Math.max(0, ...lanes) + 1
  const depth = Math.max(0, ...movers.map(({ width }) => width)) + BETWEEN_MM
  const isOut = movers.some((mover) => mover.isOut)
  const size = isOut || count <= MAX_LANES ? count : MAX_LANES - 1
  const rounds = Math.ceil(count / size)
  const [out, across] = SECONDS[Math.min(rounds, SECONDS.length) - 1] ?? SECONDS[0]
  const start = Math.max(0, ...movers.map(delayOf))
  const zOf = (lane: number, { width }: Mover) => nearest + lane * depth + width
  const lefts = movers.map(({ to }) => to.x)
  const [low, high] = [Math.min(...lefts), Math.max(...lefts)]
  const end = start + rounds * (out + across)
  const tracks = movers.map((mover, index): Track => {
    const color = lanes[index] ?? 0
    const round = Math.floor(color / size)
    const begin = start + round * (out + across)
    return {
      outAt: round === 0 ? delayOf(mover) : begin,
      acrossAt: begin + out,
      lane: zOf(color % size, mover),
      frontAt: round < rounds - 1 ? begin + out + across : Infinity,
      front: zOf(size, mover),
      inAt: end + (RIPPLE * (mover.to.x - low)) / Math.max(1, high - low),
    }
  })
  return { tracks, lanes: (rounds > 1 ? size + 1 : size) + (nearest > FRONT_MM ? 1 : 0), out, across }
}

/** Writes where a book is before it goes in. @returns `true` when it waits in front of its gap */
export function moveOnTrack(pose: Pose, from: Pose, to: Pose, track: Track, { out, across }: Pick<Shuffle, 'out' | 'across'>, time: number): boolean {
  const outShare = smooth(track.outAt, track.outAt + out, time)
  const share = smooth(track.acrossAt, track.acrossAt + across, time)
  const front = track.frontAt === Infinity ? 0 : smooth(track.frontAt, track.frontAt + out, time)
  const mix = (a: number, b: number, part: number) => a + (b - a) * part
  pose.x = mix(from.x, to.x, share)
  pose.y = mix(from.y, to.y, share)
  pose.z = mix(mix(from.z, track.lane, outShare), track.front, front)
  pose.tip = mix(from.tip, 0, outShare)
  pose.lean = mix(from.lean, to.lean, share)
  pose.yaw = mix(from.yaw, to.yaw, share)
  return time >= track.inAt
}

/** The first free lane for each book. A book that is in front of another one gets a lane in front of it. */
function colorLanes(movers: readonly Mover[]): number[] {
  const order = movers.map((_, index) => index).sort((a, b) => {
    const [first, second] = [movers[a], movers[b]]
    if (!first || !second) return 0
    if (first.isOut || second.isOut) return first.from.z - second.from.z
    return second.from.y - first.from.y || first.from.x - second.from.x
  })
  const colors = movers.map(() => -1)
  const lanes: number[][] = []
  for (const index of order) {
    const mover = movers[index]
    if (!mover) continue
    let lane = 0
    colors.forEach((color, other) => {
      const behind = movers[other]
      if (color >= lane && behind && (mover.isOut || behind.isOut) && overlaps(mover, behind, mover.from, behind.from)) lane = color + 1
    })
    while (lanes[lane]?.some((other) => meets(mover, movers[other]))) lane++
    ;(lanes[lane] ??= []).push(index)
    colors[index] = lane
  }
  return colors
}

/** How far a turned book reaches to the right behind its spine. */
export const reachBeside = (width: number, yaw: number) => width * Math.max(0, Math.sin(-yaw))

/** Half of the size of a book on the picture, with its lean and its turn, and the middle of it. */
function frame({ thickness, height, width }: Mover, { x, y, lean, yaw }: Pose) {
  const beside = reachBeside(width, yaw) / 2
  const [sine, cosine] = [Math.sin(lean), Math.cos(lean)]
  return {
    x: x + (thickness * cosine - height * sine) / 2 + beside,
    y: y + (thickness * sine + height * cosine) / 2,
    width: (thickness * cosine + height * Math.abs(sine)) / 2 + beside,
    height: (thickness * Math.abs(sine) + height * cosine) / 2,
  }
}

function overlaps(first: Mover, second: Mover, a: Pose, b: Pose): boolean {
  const [one, two] = [frame(first, a), frame(second, b)]
  return Math.abs(one.x - two.x) < one.width + two.width - SLACK_MM && Math.abs(one.y - two.y) < one.height + two.height - SLACK_MM
}

/** Two books in one lane would touch on their ways. Both move with the same share of their ways at each time. */
function meets(first: Mover, second: Mover | undefined): boolean {
  if (!second) return false
  const [a, b] = [frame(first, first.from), frame(second, second.from)]
  const [c, d] = [frame(first, first.to), frame(second, second.to)]
  const width = Math.max(a.width, c.width) + Math.max(b.width, d.width) - SLACK_MM
  const height = Math.max(a.height, c.height) + Math.max(b.height, d.height) - SLACK_MM
  let [from, to] = [0, 1]
  for (const [start, end, size] of [[a.x - b.x, c.x - d.x, width], [a.y - b.y, c.y - d.y, height]] as const) {
    const change = end - start
    if (Math.abs(change) < 1e-6) {
      if (Math.abs(start) >= size) return false
      continue
    }
    const [one, two] = [(-size - start) / change, (size - start) / change]
    from = Math.max(from, Math.min(one, two))
    to = Math.min(to, Math.max(one, two))
  }
  return from < to
}
