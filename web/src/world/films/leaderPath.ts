import { Vector3 } from 'three'
import type { CanPlan } from './canPlan.ts'

/** The wound film ends at this part of the radius of the can. */
export const WOUND = 0.66
/** The flange of the reel ends here, and its rim starts at `rim`. */
export const FLANGE = { edge: 0.86, rim: 0.76, thickness: 1.4 } as const
/** The inner side of the lip of the can. */
const LIP = 0.975

/**
 * Depths in millimeters of the can. 0 is the upper edge of its wall, and the reader is on the positive side. The front edge of the wound film is
 * below the flange, and the leader is above the lip of the can.
 */
export const DEPTH = { flange: -4.4, wound: -6.6, under: -6.8, over: 1.8 } as const

/** The least radius of the wide bend below the can, in widths of the film. A smaller one would stretch the outer edge of the film. */
const BEND = 5.6
/** The angle on which the film leaves its last turn, in radians. */
const LOOSE = 0.9
/** The film stays on the reel behind that for this angle. */
const ON_REEL = 0.6
/** The film goes over the lip in an arch, and this is its height above the lip, in millimeters of the can. */
const ARCH = 8
/** Film is stiff, so each turn needs some way before and after it: this part of the radius of the can, or of the width of a wide film. */
const STIFF = { least: 0.13, wide: 0.52 }
/** The way goes on past the place of the free end, for a pull. In parts of the radius of the can. */
const PAST = 0.16
const STATIONS = 1200
/** The film stays this far above the floor of a thin can, in millimeters. */
const FLOOR_AIR = 0.3

/** Gives a point of the room for a place on the window. @param depth in millimeters of the can, see `DEPTH` */
export type ToRoom = (x: number, y: number, depth: number, target: Vector3) => Vector3

/** One place on the middle line of the leader, in the room. The three directions are at right angles. */
export interface Station {
  middle: Vector3
  /** Away from the reel, along the film. */
  along: Vector3
  /** The width of the film, from the edge at the can to the edge away from it. */
  across: Vector3
  /** The side of the film that looks to the reader. */
  face: Vector3
  /** The film ends at this part of its width at the can. It is -0.5 for the complete film, and more where the wound film hides an edge behind the floor. */
  low: number
}

export const createStation = (): Station => ({ middle: new Vector3(), along: new Vector3(), across: new Vector3(), face: new Vector3(), low: -0.5 })

const smooth = (value: number) => {
  const share = Math.min(1, Math.max(0, value))
  return share * share * (3 - 2 * share)
}

/** A smooth line through all points that never goes over or under them (Fritsch and Carlson). */
function lineThrough(points: readonly (readonly [at: number, value: number])[]): (at: number) => number {
  const slope = (index: number) => {
    const [from, to] = [points[index], points[index + 1]]
    return from && to ? (to[1] - from[1]) / (to[0] - from[0]) : 0
  }
  const tangents = points.map((_, index) => {
    const [before, after] = [slope(index - 1), slope(index)]
    return before * after > 0 ? (2 * before * after) / (before + after) : 0
  })
  return (at) => {
    const next = points.findIndex(([place]) => place > at)
    if (next <= 0) return (next === 0 ? points[0] : points.at(-1))?.[1] ?? 0
    const [[x = 0, y = 0] = [], [endX = 0, endY = 0] = []] = [points[next - 1], points[next]]
    const [wide, share] = [endX - x, (at - x) / (endX - x)]
    const [square, cube] = [share ** 2, share ** 3]
    return y * (2 * cube - 3 * square + 1) + endY * (3 * square - 2 * cube) + wide * ((cube - 2 * square + share) * (tangents[next - 1] ?? 0) + (cube - square) * (tangents[next] ?? 0))
  }
}

/** The way on the window, in parts of the radius of the can and from its middle. Y goes down. `from` is 0 where the film is nearest to the middle. */
interface Track {
  start: number
  /** The film leaves the wound film here. */
  loose: number
  end: number
  /** The end of the straight part, and of the bend. */
  bend: number
  flat: number
  at: (from: number) => readonly [x: number, y: number]
  /** The distance of the straight part from the middle. */
  away: number
  /** The place where the edge at the can gets out from under the flange, and the one where it is past the lip. */
  inner: readonly [out: number, over: number]
}

/** @param wide the width of the film @param level the middle of the strip below the can @param left the free end. All are in parts of the radius. */
function trackOf(wide: number, level: number, left: number): Track {
  const half = wide / 2
  const away = WOUND + 0.45 * (wide - 0.12)
  const past = (ring: number) => Math.sqrt(ring ** 2 - (away - half) ** 2)
  const inner = [past(FLANGE.edge), past(LIP)] as const
  const bend = inner[1] + 0.05
  /** The film leaves the reel as low as the wide bend lets it. */
  let angle = 0.7
  let radius = 0
  for (; angle < 1.3; angle += 0.002) {
    radius = (level - away * Math.sin(angle) - bend * Math.cos(angle)) / (1 - Math.sin(angle))
    if (radius >= BEND * wide) break
  }
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const straight = (from: number) => [away * cos - from * sin, away * sin + from * cos] as const
  const turn = Math.PI / 2 - angle
  const flat = bend + radius * turn
  const [startX] = straight(bend)
  const endX = startX - radius * Math.sin(turn)
  const loose = LOOSE * (WOUND + away) / 2
  return {
    start: -loose - ON_REEL * WOUND,
    loose: -loose,
    end: flat + (endX - left) + PAST,
    bend,
    flat,
    away,
    inner,
    at: (from) => {
      if (from < 0) {
        const back = -from / loose
        // The last turn lies a little lower, so its end is below the front of the wound film.
        const ring = back < 1 ? away + (WOUND - away) * smooth(back) : WOUND - 0.006 * smooth((back - 1) * 2)
        const at = angle - (back < 1 ? back * LOOSE : LOOSE + (-from - loose) / WOUND)
        return [ring * Math.cos(at), ring * Math.sin(at)]
      }
      if (from <= bend) return straight(from)
      if (from >= flat) return [endX - (from - flat), level]
      const heading = turn - (from - bend) / radius
      const [x, y] = straight(bend)
      return [x - radius * (Math.sin(turn) - Math.sin(heading)), y + radius * (Math.cos(heading) - Math.cos(turn))]
    },
  }
}

/**
 * The depth of the middle line and the tilt of the film. On the reel, the film stands on its edge. Then it turns its face to the reader. It is tilted
 * while a part of it is still below the flange and another part is already over the lip, so it touches neither of them.
 *
 * @param wide the width of the film in parts of the radius @param mm the radius in millimeters of the can @param flatDepth the depth of the strip below the can
 */
function depthsOf({ away, inner: [out, over], start, flat }: Track, wide: number, mm: number, flatDepth: number) {
  const half = wide / 2
  /** How far a circle around the middle of the can is from the middle line of the film at this place. */
  const beside = (ring: number, from: number) => Math.sqrt(Math.max(0, ring ** 2 - from ** 2)) - away
  const [reel, wall] = [(from: number) => beside(FLANGE.edge, from), (from: number) => beside(LIP, from)]
  /** The least tilt with which the film gets past the wound film, and out between the flange and the lip. */
  const least = (from: number) => Math.max(
    Math.acos(Math.min(1, Math.max(0, -beside(WOUND + 0.01, from) / half))),
    Math.atan2(DEPTH.over - DEPTH.under, (wall(from) - reel(from)) * mm),
  )
  const free = Array.from({ length: 10 }, (_, index) => (out * index) / 9)
  const tilts = free.map((from) => least(from) + 0.04)
  // It only gets flatter on its way.
  for (let index = tilts.length - 2; index >= 0; index--) tilts[index] = Math.max(tilts[index] ?? 0, (tilts[index + 1] ?? 0) + 0.005)
  const tilt = lineThrough([[start, Math.PI / 2], [-0.4, Math.PI / 2], ...free.map((from, index) => [from, tilts[index] ?? 0] as const), [over, (tilts.at(-1) ?? 0) * 0.4], [over + 0.2, 0.06], [flat - 0.1, 0]])
  const rise = (from: number) => half * mm * Math.sin(tilt(from))
  const depthAt = (from: number) => {
    const slope = mm * Math.tan(tilt(from))
    const between = (DEPTH.over + DEPTH.under) / 2 - ((reel(from) + wall(from)) / 2) * slope
    // Up to the edge of the flange, the complete film is as low as the wound film.
    const isBelow = half * Math.cos(tilt(from)) < reel(from) + 0.09
    if (from < out) return isBelow ? DEPTH.wound - rise(from) : Math.max(DEPTH.wound - rise(from), between)
    return from < over ? DEPTH.over - wall(from) * slope : DEPTH.over + rise(from)
  }
  const places = Array.from({ length: 14 }, (_, index) => (over * index) / 13)
  const depth = lineThrough([[start, DEPTH.wound - half * mm], [-0.4, DEPTH.wound - half * mm], ...places.map((from) => [from, depthAt(from)] as const), [over + 0.15, depthAt(over) + ARCH * 0.8], [over + 0.28, depthAt(over) + ARCH], [flat + 0.1, flatDepth]])
  return { depth, tilt }
}

/** Makes a line of equal steps softer: each value becomes the mean of its neighbors, and the nearest ones count most. */
function soften(values: readonly number[], reach: number): number[] {
  const parts = Array.from({ length: 2 * reach + 1 }, (_, index) => Math.cos(((index - reach) / (reach + 1)) * (Math.PI / 2)) ** 2)
  const sum = parts.reduce((total, part) => total + part, 0)
  return values.map((_, at) => parts.reduce((total, part, index) => total + part * (values[Math.min(values.length - 1, Math.max(0, at + index - reach))] ?? 0), 0) / sum)
}

/**
 * The way of the leader from the reel to its place below the discs, as one ribbon of the same width. It doesn't change while the film moves: the film
 * goes along it, and the reel turns.
 */
export class LeaderWay {
  /** The length from the wound film to the place of the free end, in the room. */
  length = 0
  /** The film on the reel before that, which the wound film hides at its end. */
  before = 0
  /** The width of the film in the room. */
  width = 0
  /** Places on the window and depths, in equal steps of the track. */
  private readonly track: { x: number; y: number; depth: number; tilt: number }[]
  /** The steps where the film leaves the wound film, and where its free end lies. */
  private readonly ends: readonly [from: number, to: number]
  private readonly height: number
  private readonly points = Array.from({ length: STATIONS + 1 }, () => new Vector3())
  private readonly lengths = new Float64Array(STATIONS + 1)
  private readonly tilts = new Float64Array(STATIONS + 1)
  private readonly floor: number
  private readonly wideMm: number
  private readonly stations = Array.from({ length: STATIONS + 1 }, createStation)
  private step = 1

  /** @param flatDepth the depth of the strip below the can, in millimeters of the can @param canMm the radius of the can in millimeters @param floor the depth of the floor of the can */
  constructor({ can: { x, y, radius }, leader }: CanPlan, flatDepth: number, canMm: number, floor: number) {
    this.floor = floor
    this.wideMm = (leader.height / radius) * canMm
    this.height = leader.height
    const wide = leader.height / radius
    const track = trackOf(wide, (leader.top + leader.height / 2 - y) / radius, (leader.left - x) / radius)
    const { depth, tilt } = depthsOf(track, wide, canMm, flatDepth)
    const step = (track.end - track.start) / STATIONS
    const places = Array.from({ length: STATIONS + 1 }, (_, index) => track.start + index * step)
    const [depths, tilts] = [depth, tilt].map((line) => soften(places.map(line), Math.round(Math.max(STIFF.least, STIFF.wide * wide) / step))) as [number[], number[]]
    this.track = places.map((from, index) => {
      const [right, down] = track.at(from)
      return { x: x + right * radius, y: y + down * radius, depth: depths[index] ?? 0, tilt: tilts[index] ?? 0 }
    })
    this.ends = [(track.loose - track.start) / step, (track.end - PAST - track.start) / step]
  }

  /** Puts the way into the room. @param unit the size of one CSS pixel in the room at the strip below the can */
  place(unit: number, toRoom: ToRoom): this {
    const { track, points, lengths, tilts, stations, ends } = this
    this.width = this.height * unit
    track.forEach(({ x, y, depth }, index) => {
      const point = points[index]
      if (!point) return
      toRoom(x, y, depth, point)
      lengths[index] = index === 0 ? 0 : (lengths[index - 1] ?? 0) + point.distanceTo(points[index - 1] ?? point)
    })
    const [from = 0, to = 0] = ends.map((end) => {
      const low = Math.min(STATIONS - 1, Math.floor(end))
      return (lengths[low] ?? 0) + ((lengths[low + 1] ?? 0) - (lengths[low] ?? 0)) * (end - low)
    })
    this.before = from
    this.length = to - from
    const total = lengths[STATIONS] ?? 0
    this.step = total / STATIONS
    // The stations are at equal distances along the film.
    let low = 0
    stations.forEach((station, index) => {
      const wanted = Math.min(total, index * this.step)
      while (low < STATIONS - 1 && (lengths[low + 1] ?? 0) < wanted) low++
      const share = (wanted - (lengths[low] ?? 0)) / Math.max(1e-9, (lengths[low + 1] ?? 0) - (lengths[low] ?? 0))
      const [here, next] = [points[low], points[low + 1]]
      if (here && next) station.middle.lerpVectors(here, next, share)
      const tilt = (track[low]?.tilt ?? 0) * (1 - share) + (track[low + 1]?.tilt ?? 0) * share
      tilts[index] = tilt
      const depth = (track[low]?.depth ?? 0) * (1 - share) + (track[low + 1]?.depth ?? 0) * share
      // Only the film on the reel stands on its edge and reaches the floor. The wound film and the flange are in front of that edge.
      station.low = tilt > 0.5 ? Math.max(-0.5, (this.floor + FLOOR_AIR - depth) / (this.wideMm * Math.sin(tilt))) : -0.5
    })
    stations.forEach(({ along, across, face }, index) => {
      const [back, next] = [stations[Math.max(0, index - 1)], stations[Math.min(STATIONS, index + 1)]]
      if (!back || !next) return
      along.subVectors(next.middle, back.middle).normalize()
      face.crossVectors(along, across.set(-along.y, along.x, 0).normalize())
      across.multiplyScalar(Math.cos(tilts[index] ?? 0)).addScaledVector(face, Math.sin(tilts[index] ?? 0))
      face.crossVectors(along, across)
    })
    return this
  }

  /** The film at a distance from the wound film. A negative distance is on the reel. */
  at(distance: number, target: Station): Station {
    const index = Math.min(STATIONS, Math.max(0, (distance + this.before) / this.step))
    const low = Math.min(STATIONS - 1, Math.floor(index))
    const [from, to] = [this.stations[low], this.stations[low + 1]]
    if (!from || !to) return target
    for (const part of ['middle', 'along', 'across', 'face'] as const) target[part].lerpVectors(from[part], to[part], index - low)
    for (const part of ['along', 'across', 'face'] as const) target[part].normalize()
    target.low = from.low + (to.low - from.low) * (index - low)
    return target
  }
}

/** The turn of the reel that gives this length of film, in radians. @param radius the radius of the can in the room */
export const reelTurn = (length: number, radius: number) => length / (WOUND * radius)
