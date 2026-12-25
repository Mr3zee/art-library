import { leaderTurn, type CanPlan } from './canPlan.ts'

/** The film on the reel ends at this part of the radius of the can. The leader leaves it here. */
export const WOUND = 0.66
/** The pieces of the strip along its way. */
export const PIECES = 96
/** The film turns from its edge to its face on this part of its way down. */
const TWIST = { from: 0.06, to: 0.62 }

/** The outer edge of the lip with some air. */
const LIP = 1.03

/** One place on the middle line of the leader, in CSS pixels. `z` is from 0 on the paper level to 1 over the lip of the can. */
export interface LeaderPoint {
  x: number
  y: number
  z: number
  /** The direction of the width of the film. At the reel, the film stands on its edge, so its width goes to the reader. */
  across: { x: number; y: number; z: number }
  /** The distance to the free end, in parts of the width of the film. The print is measured from there. */
  fromHead: number
}

interface Way { length: number; at: (distance: number) => Omit<LeaderPoint, 'fromHead'> }

const smooth = (from: number, to: number, value: number) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return share * share * (3 - 2 * share)
}

/** The complete way: straight down from the right side of the reel, over the lip, round a quarter of a circle, and to the left below the discs. */
function wayOf(plan: CanPlan): Way {
  const { can, leader } = plan
  const middle = leader.top + leader.height / 2
  const right = leader.left + leader.width
  const turn = leaderTurn(plan)
  const start = { x: can.x + can.radius * WOUND, y: can.y }
  const end = { x: right + turn, y: middle - turn }
  const down = Math.hypot(end.x - start.x, end.y - start.y)
  const arc = (Math.PI / 2) * turn
  const fromMiddle = (x: number, y: number) => Math.hypot(x - can.x, y - can.y) / can.radius
  const last = fromMiddle(right, middle)
  /** It is over the lip before it gets there, at each side of the can, and it comes down behind it. */
  const heightAt = (x: number, y: number) => {
    const away = fromMiddle(x, y)
    return away < LIP ? smooth(WOUND, 0.92, away) : 1 - smooth(LIP, last, away)
  }
  return {
    length: down + arc + leader.width,
    at: (distance) => {
      if (distance <= down) {
        const share = distance / down
        const [x, y] = [start.x + (end.x - start.x) * share, start.y + (end.y - start.y) * share]
        const angle = smooth(TWIST.from, TWIST.to, share) * (Math.PI / 2)
        return { x, y, z: heightAt(x, y), across: { x: Math.sin(angle), y: 0, z: Math.cos(angle) } }
      }
      const angle = Math.min(1, (distance - down) / arc) * (Math.PI / 2)
      const past = Math.max(0, distance - down - arc)
      const [x, y] = [right + turn * Math.cos(angle) - past, end.y + turn * Math.sin(angle)]
      return { x, y, z: past > 0 ? 0 : heightAt(x, y), across: { x: Math.cos(angle), y: Math.sin(angle), z: 0 } }
    },
  }
}

/** The strip for a part of its way. @param out from 0, all on the reel, to 1, when its free end is at the left end of its place */
export function leaderPoints(plan: CanPlan, out: number): LeaderPoint[] {
  const { length, at } = wayOf(plan)
  const head = length * Math.min(1, Math.max(0, out))
  return Array.from({ length: PIECES + 1 }, (_, index) => {
    const distance = (head * index) / PIECES
    return { ...at(distance), fromHead: (head * (1 - index / PIECES)) / plan.leader.height }
  })
}

/** The length of the visible strip in parts of its width, for the size of its print. */
export const leaderLength = (plan: CanPlan) => wayOf(plan).length / plan.leader.height
