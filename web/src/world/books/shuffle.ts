import { smooth, type Pose } from './pose.ts'

/** The back of the nearest books in front of the shelf. The knobs of the doors, the cornice, and the sign are behind it. */
export const FRONT_MM = 27
/** The front of the crate with its tag is behind this depth. */
export const BEFORE_CRATE_MM = 86
const BETWEEN_MM = 4
/** Books in more lanes than this would come too near to the reader, so they go in rounds. */
const MAX_LANES = 4
/** All lanes are behind this depth. The papers in front of the reader are in front of it. */
export const LANES_END_MM = 1150
/** Two books that touch at the start and at the end can pass this near. */
const SLACK_MM = 0.3

/** A book that changes its place. */
export interface Mover {
  from: Pose
  to: Pose
  thickness: number
  height: number
  width: number
  /** The way up out of a groove before the book comes out. */
  lift?: number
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
  lift: number
}

export interface Shuffle {
  tracks: Track[]
  /** The depth of all lanes that the books use at the same time, with the one for the new row. */
  depth: number
  /** From this time on, books are everywhere in front of the shelves. Until then, only the ones behind the duster are out. */
  gateAt: number
  out: number
  across: number
}

/** The time to come out, to go across, and to go in, for one round and for more of them. */
const SECONDS = [[0.27, 0.46], [0.22, 0.34], [0.16, 0.25]] as const
export const IN_SECONDS = 0.36
/** An item in a groove goes up in this part of its way out. */
const UP_SHARE = 0.35
/** Each one of two turns takes this part of the way. */
const TURN_SHARE = 0.55
/** The books don't go in all at the same moment. */
const RIPPLE = 0.16

/**
 * Plans how many books change their places without passing through each other. Each book comes straight out of the shelf,
 * goes across in its own lane, and goes straight in. Two books share a lane only when their ways don't meet. For many
 * lanes, the books go in rounds: the new row grows in front of the lanes, and it goes in as a whole.
 *
 * At the start and at the end, no book is in front of another one, so the ways in and out are always free.
 *
 * @param delayOf when a book can come out, in seconds, or `null` for a book that waits until all other ones can
 * @param nearest the back of the books in the first lane
 */
export function planShuffle(movers: readonly Mover[], delayOf: (mover: Mover) => number | null = () => 0, nearest = FRONT_MM): Shuffle {
  const lanes = colorLanes(movers)
  const count = Math.max(0, ...lanes) + 1
  // An item that turns its front to the reader is in front of its lane by its thickness.
  const depths = movers.map(({ width, thickness, from, to }) => width + thickness * Math.max(0, -Math.sin(from.yaw), -Math.sin(to.yaw)) + BETWEEN_MM)
  let size = count <= MAX_LANES ? count : MAX_LANES - 1
  let backs = backsOf(lanes, depths, size, nearest)
  while (size > 1 && (backs.at(-1) ?? 0) > LANES_END_MM) backs = backsOf(lanes, depths, --size, nearest)
  const rounds = Math.ceil(count / size)
  const [out, across] = SECONDS[Math.min(rounds, SECONDS.length) - 1] ?? SECONDS[0]
  const delays = movers.map(delayOf)
  const start = Math.max(0, ...delays.map((delay) => delay ?? 0))
  const zOf = (lane: number, { width }: Mover) => (backs[lane] ?? nearest) + width
  const lefts = movers.map(({ to }) => to.x)
  const [low, high] = [Math.min(...lefts), Math.max(...lefts)]
  const end = start + rounds * (out + across)
  const tracks = movers.map((mover, index): Track => {
    const color = lanes[index] ?? 0
    const round = Math.floor(color / size)
    const begin = start + round * (out + across)
    return {
      outAt: round === 0 ? (delays[index] ?? start) : begin,
      acrossAt: begin + out,
      lane: zOf(color % size, mover),
      frontAt: round < rounds - 1 ? begin + out + across : Infinity,
      front: zOf(size, mover),
      inAt: end + (RIPPLE * (mover.to.x - low)) / Math.max(1, high - low),
      lift: mover.lift ?? 0,
    }
  })
  return { tracks, gateAt: delays.includes(null) ? start : start > 0 ? start + out : 0, depth: (backs.at(-1) ?? nearest) - FRONT_MM, out, across }
}

/**
 * The back of each lane, then the one of the new row if there is more than one round, and at last the end of all of them. A lane is as deep as its deepest
 * item, so one large box doesn't move all other lanes to the reader.
 */
function backsOf(lanes: readonly number[], depths: readonly number[], size: number, nearest: number): number[] {
  const hasRounds = Math.max(0, ...lanes) >= size
  const deepest = (isIn: (lane: number) => boolean) => Math.max(BETWEEN_MM, ...depths.filter((_, index) => isIn(lanes[index] ?? 0)))
  const spaces = Array.from({ length: size }, (_, lane) => deepest((color) => color % size === lane))
  if (hasRounds) spaces.push(deepest(() => true))
  return spaces.reduce((backs, space) => [...backs, (backs.at(-1) ?? nearest) + space], [nearest])
}

/** An item changes between lying and showing its front. */
const isBothTurns = (from: Pose, to: Pose) => Math.abs(from.lean - to.lean) > 1 && Math.abs(from.yaw - to.yaw) > 1

/** Writes where a book is before it goes in. @returns `true` when it waits in front of its gap */
export function moveOnTrack(pose: Pose, from: Pose, to: Pose, track: Track, { out, across }: Pick<Shuffle, 'out' | 'across'>, time: number): boolean {
  const upAt = track.lift > 0 ? track.outAt + out * UP_SHARE : track.outAt
  const outShare = smooth(upAt, track.outAt + out, time)
  const up = track.lift > 0 ? track.lift * smooth(track.outAt, upAt, time) : 0
  const share = smooth(track.acrossAt, track.acrossAt + across, time)
  const front = track.frontAt === Infinity ? 0 : smooth(track.frontAt, track.frontAt + out, time)
  const mix = (a: number, b: number, part: number) => a + (b - a) * part
  pose.x = mix(from.x, to.x, share)
  pose.y = mix(from.y + up, to.y, share)
  pose.z = mix(mix(from.z, track.lane, outShare), track.front, front)
  // A book under the pointer is tipped. It stands up before other ones pass in front of it.
  pose.tip = mix(from.tip, 0, Math.max(outShare, smooth(0, out / 2, time)))
  // A long lying item that stands up and turns its front at the same time would reach back into the shelf. So one turn comes after the other one.
  const [upright, turned] = isBothTurns(from, to) ? [smooth(0, TURN_SHARE, share), smooth(1 - TURN_SHARE, 1, share)] : [share, share]
  const isFrontFirst = from.yaw < to.yaw
  pose.lean = mix(from.lean, to.lean, isFrontFirst ? turned : upright)
  pose.yaw = mix(from.yaw, to.yaw, isFrontFirst ? upright : turned)
  return time >= track.inAt
}

/** The first free lane for each book. */
function colorLanes(movers: readonly Mover[]): number[] {
  const order = movers.map((_, index) => index).sort((a, b) => {
    const [first, second] = [movers[a], movers[b]]
    if (!first || !second) return 0
    return second.from.y - first.from.y || first.from.x - second.from.x
  })
  const colors = movers.map(() => -1)
  const lanes: number[][] = []
  for (const index of order) {
    const mover = movers[index]
    if (!mover) continue
    let lane = 0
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
