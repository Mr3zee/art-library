import { smooth } from '../../books/pose.ts'
import { keepStart, OPEN_PLACES } from '../../friends/rackPlan.ts'
import { LANE_Z, placeX } from './friendsSetPlan.ts'
import type { RowLoop } from './rowLoop.ts'
import type { CartridgeLook } from './rowLooks.ts'

/**
 * What a cartridge does while a friend comes or goes:
 *
 * - `shift`: it goes along the row, because a gap opens or closes.
 * - `back` and `out`: it goes through the opening into the closed half, or out of it.
 * - `away` and `come`: it leaves the row to the front, or the hand brings it from there.
 * - `into` and `from`: a letter goes into the slot of the set, or it comes out of it.
 */
type Kind = 'shift' | 'back' | 'out' | 'away' | 'come' | 'into' | 'from'
/** The letters change only while nobody is near, and the friends only in the near view (P-265). */
export type RowPart = 'letters' | 'friends'

export interface RowMove {
  kind: Kind
  from: number
  to: number
  /** In seconds from the start of the change. */
  start: number
  end: number
}

/** Each part starts when the one before is out of its way. */
const COMES = { back: [0, 0.3], shift: [0.26, 0.62], come: [0.5, 1.2] } as const
const GOES = { away: [0, 0.6], shift: [0.3, 0.7], out: [0.62, 0.92] } as const
const LETTER_COMES = { back: [0, 0.3], shift: [0.26, 0.62], from: [0.5, 2] } as const
const LETTER_GOES = { into: [0, 1.5], shift: [0.62, 1.02], out: [0.94, 1.24] } as const

/**
 * One cartridge comes or goes.
 *
 * @param before the ids in the open places, from the left
 * @param changed the cartridge that comes or goes
 * @param isGone it isn't in the row any more, because it was in the hand
 * @param isLetter it goes through the slot of the set
 */
export function planChange(before: readonly string[], after: readonly string[], changed: string, isGone: boolean, isLetter = false): Map<string, RowMove> {
  const moves = new Map<string, RowMove>()
  const parts: Partial<Record<Kind, readonly [number, number]>> = after.includes(changed) ? (isLetter ? LETTER_COMES : COMES) : isLetter ? LETTER_GOES : GOES
  const add = (id: string, kind: Kind, from: number, to: number) => {
    const [start, end] = parts[kind] ?? [0, 0]
    const early = isGone ? (parts.shift?.[0] ?? 0) : 0
    moves.set(id, { kind, from, to, start: start - early, end: end - early })
  }
  for (const [at, id] of before.entries()) {
    const now = after.indexOf(id)
    if (now === at || (id === changed && isGone)) continue
    if (now !== -1) add(id, 'shift', at + 1, now + 1)
    else add(id, id === changed ? (isLetter ? 'into' : 'away') : 'back', at + 1, at + 1)
  }
  for (const [at, id] of after.entries()) if (!before.includes(id)) add(id, id === changed ? (isLetter ? 'from' : 'come') : 'out', at + 1, at + 1)
  return moves
}

/** A late first list: the next cartridge comes out of the closed half through the first opening, and the ones before it go on by one place. */
export const planArrival = (open: readonly string[], next: string): Map<string, RowMove> => new Map([
  ...open.map((id, at): [string, RowMove] => [id, { kind: 'shift', from: at + 1, to: at + 2, start: 0, end: 0.2 }]),
  [next, { kind: 'out', from: 1, to: 1, start: open.length > 0 ? 0.18 : 0, end: 0.38 }],
])

export interface RowPose {
  x: number
  z: number
  /** The part of the way to the front of a cartridge that comes or goes with the hand. */
  carried: number | null
  /** The part of the way that a letter has from its hidden place to this place of the row, see `planLetterWay`. */
  letter?: { place: number; share: number }
}

export function poseOf({ kind, from, to, start, end }: RowMove, seconds: number): RowPose {
  const share = smooth(start, end, seconds)
  const [x, z] = [placeX(from) + (placeX(to) - placeX(from)) * share, LANE_Z.open]
  if (kind === 'away' || kind === 'come') return { x, z, carried: kind === 'away' ? share : 1 - share }
  if (kind === 'into' || kind === 'from') return { x, z, carried: null, letter: { place: to, share: kind === 'from' ? share : 1 - share } }
  const deep = kind === 'back' ? share : kind === 'out' ? 1 - share : 0
  return { x, z: z + (LANE_Z.closed - LANE_Z.open) * deep, carried: null }
}

/** The cartridges at the left of a blank go one place to the right. So the first place is free, and the blank can go through its opening. */
export const planRoom = (open: readonly string[], blank: string): Map<string, RowMove> =>
  new Map(open.slice(0, Math.max(0, open.indexOf(blank))).map((id, at) => [id, { kind: 'shift', from: at + 1, to: at + 2, start: 0, end: 0.36 }]))

/** The next cartridge that leaves the row: its friend is gone, or a new name gives it another place. `null` when only new ones are left. */
export function nextLeaver(shown: readonly string[], wanted: readonly string[]): string | null {
  const gone = shown.find((id) => !wanted.includes(id))
  if (gone !== undefined) return gone
  const kept = wanted.filter((id) => shown.includes(id))
  const at = shown.findIndex((id, index) => id !== kept[index])
  if (at === -1) return null
  // One cartridge goes to another place, and the others stay where they are.
  return (shown[at + 1] === kept[at] ? shown[at] : kept[at]) ?? null
}

/** The cartridges between "You" and "+ New". A new list changes them one after the other, so each one has its complete way. */
export class FriendsRow {
  looks: readonly CartridgeLook[] = []
  private wanted: readonly CartridgeLook[] | null = null
  /** The cartridge that the hand let fall. Its place is empty already. */
  private fallen: string | null = null
  private hasList = false
  /** The first place is free for this blank, and the others stay at the ends of their moves. */
  private room: { blank: string; moves: Map<string, RowMove> } | null = null
  /** The list that comes into the empty row. `next` has the ids for the open places that aren't there yet, and the last one comes first. */
  private arrival: { looks: readonly CartridgeLook[]; next: string[] } | null = null
  private run: { moves: Map<string, RowMove>; seconds: number; end: number } | null = null
  /** The cartridge that has no place any more, until it is away. */
  leaver: CartridgeLook | null = null
  private readonly loop: RowLoop
  private listed: { looks: readonly CartridgeLook[]; fallen: string | null; ids: readonly string[] } = { looks: [], fallen: null, ids: [] }

  constructor(loop: RowLoop) {
    this.loop = loop
  }

  get isChanging(): boolean {
    return this.run !== null
  }

  /** @param isAtOnce nobody looks at the row, or the reader wants calm motion */
  set(looks: readonly CartridgeLook[], isAtOnce: boolean) {
    if (isAtOnce || !this.hasList) {
      this.hasList = true
      this.run = this.leaver = this.wanted = this.room = this.fallen = this.arrival = null
      this.replace(looks, this.loop.start === 0)
      return
    }
    const next = new Map(looks.map((look) => [look.id, look]))
    this.looks = this.looks.map((look) => next.get(look.id) ?? look)
    this.wanted = looks
  }

  /** The first list came after the reader saw the empty row. */
  arrive(looks: readonly CartridgeLook[]) {
    this.hasList = true
    this.wanted = looks
    const shown = new Set(this.looks.map(({ id }) => id))
    this.arrival = { looks, next: looks.slice(0, OPEN_PLACES).map(({ id }) => id).filter((id) => !shown.has(id)) }
  }

  get isArriving(): boolean {
    return this.arrival !== null
  }

  /** All ids, without the cartridge that fell out of the hand. It is the same list until the row changes. */
  get ids(): readonly string[] {
    const { looks, fallen } = this
    if (this.listed.looks !== looks || this.listed.fallen !== fallen) this.listed = { looks, fallen, ids: looks.filter(({ id }) => id !== fallen).map(({ id }) => id) }
    return this.listed.ids
  }

  /** The friends in the open places. */
  get open(): readonly CartridgeLook[] {
    return this.looks.slice(this.loop.start, this.loop.start + OPEN_PLACES)
  }

  /** @param staysAtStart what comes in front of the first cartridge stays in sight, for example a letter */
  private replace(looks: readonly CartridgeLook[], staysAtStart = false) {
    const first = this.open.find(({ id }) => looks.some((look) => look.id === id))
    const kept = first ? looks.findIndex(({ id }) => id === first.id) - this.open.indexOf(first) : this.loop.start
    const before = new Map(this.looks.map(({ id }, index) => [id, index]))
    this.looks = looks
    this.loop.setCount(looks.length, staysAtStart ? 0 : keepStart(kept, looks.length), (index) => before.get(looks[index]?.id ?? '') ?? -1)
  }

  /** The hand let a cartridge fall. The server can still have its friend, and then the next list brings it back. */
  drop(id: string) {
    this.fallen = id
    this.wanted = (this.wanted ?? this.looks).filter((look) => look.id !== id)
  }

  /** The hand let it fall, so nobody sees it, also while the row still has its place. */
  isGone(id: string): boolean {
    return id === this.fallen
  }

  /** The place of the list where a cartridge comes in, before the next one that is there already. */
  private indexFor(id: string): number {
    const order = (this.wanted ?? this.looks).map((look) => look.id)
    const behind = order.slice(order.indexOf(id) + 1)
    const at = this.looks.findIndex((look) => behind.includes(look.id))
    return at === -1 ? this.looks.length : at
  }

  /** The last list has it. */
  wants(id: string): boolean {
    return (this.wanted ?? this.looks).some((look) => look.id === id)
  }

  /** The cartridge in the hand has the same neighbors in the last list. */
  isAtPlace(id: string): boolean {
    const at = this.looks.findIndex((look) => look.id === id)
    const others = this.looks.filter((look) => look.id !== id)
    const order = (this.wanted ?? this.looks).map((look) => look.id)
    const behind = order.slice(order.indexOf(id) + 1)
    const wanted = others.findIndex((look) => behind.includes(look.id))
    return at === (wanted === -1 ? others.length : wanted)
  }

  /** The row closes the empty place of the cartridge in the hand. */
  closePlace(id: string) {
    const before = this.open.map((look) => look.id)
    this.replace(this.looks.filter((look) => look.id !== id))
    this.start(planChange(before, this.open.map((look) => look.id), id, true))
  }

  /** The row opens a place for the cartridge in the hand. */
  openPlace(look: CartridgeLook) {
    const before = this.open.map(({ id }) => id)
    const old = new Map(this.looks.map((each) => [each.id, each]))
    const at = this.indexFor(look.id)
    this.replace([...this.looks.slice(0, at), look, ...this.looks.slice(at)])
    const moves = planChange(before, this.open.map(({ id }) => id), look.id, false)
    moves.delete(look.id)
    for (const [id, { kind }] of moves) if (kind === 'back') this.leaver = old.get(id) ?? null
    this.start(moves)
  }

  private start(moves: Map<string, RowMove>) {
    if (moves.size > 0) this.run = { moves, seconds: 0, end: Math.max(...[...moves.values()].map(({ end }) => end)) }
  }

  /** Makes the first place free for the blank in the hand. */
  makeRoom(blank: string) {
    const moves = planRoom(this.open.map(({ id }) => id), blank)
    this.room = { blank, moves }
    if (moves.size > 0) this.run = { moves, seconds: 0, end: 0.36 }
  }

  /** The row after all changes of one part. The other part stays as the reader sees it now. */
  private targetOf(part: RowPart): readonly CartridgeLook[] {
    const [shown, wanted] = [this.looks, this.wanted ?? this.looks]
    const [letters, friends] = part === 'letters' ? [wanted, shown] : [shown, wanted]
    return [...letters.filter(({ letter }) => letter), ...friends.filter(({ letter }) => !letter)]
  }

  /** Something of this part still has to change. */
  isWaitingFor(part: RowPart): boolean {
    if (!this.wanted) return false
    if (this.arrival || this.fallen !== null) return true
    const target = this.targetOf(part)
    return target.length !== this.looks.length || target.some(({ id }, at) => id !== this.looks[at]?.id)
  }

  /** Starts the next change, when nothing moves in the row. */
  begin(part: RowPart = 'friends') {
    const { looks, loop } = this
    if (!this.wanted || this.run || loop.isMoving) return
    const wanted = this.arrival ? this.wanted : this.targetOf(part)
    if (this.arrival) {
      const { looks: all, next: coming } = this.arrival
      const id = coming.pop()
      const look = all.find((each) => each.id === id)
      if (look) {
        const before = this.open.map((each) => each.id)
        const order = all.map((each) => each.id)
        // The letters of the reader can stand in the row before the friends come.
        const behind = looks.findIndex((each) => order.indexOf(each.id) > order.indexOf(look.id))
        const at = behind === -1 ? looks.length : behind
        this.replace([...looks.slice(0, at), look, ...looks.slice(at)], true)
        this.start(at === 0 ? planArrival(before, look.id) : planChange(before, this.open.map((each) => each.id), look.id, false))
        return
      }
      // The others are in the closed half, where nobody sees them come.
      this.replace(all, true)
      this.arrival = null
      this.begin(part)
      return
    }
    const [shown, ids] = [looks.map(({ id }) => id), wanted.map(({ id }) => id)]
    // What left the hand has no place already, so it goes before all others.
    const leaver = this.fallen !== null && shown.includes(this.fallen) ? this.fallen : nextLeaver(shown, ids)
    const comes = leaver === null ? wanted.find(({ id }) => !shown.includes(id)) : undefined
    const changed = leaver ?? comes?.id
    if (changed === undefined) {
      this.fallen = null
      this.replace(wanted)
      if (!this.isWaitingFor('letters') && !this.isWaitingFor('friends')) this.wanted = null
      return
    }
    const { room } = this
    this.room = null
    const open = this.open.map(({ id }) => id)
    const before = room ? [room.blank, ...open.filter((id) => id !== room.blank)] : open
    this.leaver = null
    const now = new Set([...shown.filter((id) => id !== leaver), ...(comes ? [comes.id] : [])])
    const next = leaver === null ? wanted.filter(({ id }) => now.has(id)) : looks.filter(({ id }) => id !== leaver)
    const old = new Map(looks.map((look) => [look.id, look]))
    this.replace(next, comes?.letter !== undefined && loop.start === 0)
    const moves = planChange(before, this.open.map(({ id }) => id), changed, changed === this.fallen, (old.get(changed) ?? comes)?.letter !== undefined)
    // The blank stands behind the first opening until the row covers it.
    if (room) moves.set(room.blank, { kind: 'back', from: 1, to: 1, start: -1, end: 0 })
    if (changed === this.fallen) this.fallen = null
    for (const [id, { kind }] of moves) if (kind === 'away' || kind === 'back' || kind === 'into') this.leaver = (id === room?.blank ? { ...old.get(id), name: '' } as CartridgeLook : old.get(id)) ?? null
    this.start(moves)
  }

  /** @returns `false` when nothing changes in the row */
  move(seconds: number): boolean {
    const { run } = this
    if (!run) return false
    // Many changes don't keep the reader waiting.
    run.seconds += seconds * (this.arrival ? 1 : Math.max(1, Math.min(3, Math.abs((this.wanted?.length ?? 0) - this.looks.length))))
    if (run.seconds < run.end) return true
    this.run = this.leaver = null
    return false
  }

  /** `null` for a cartridge that stands in its place. */
  poseOf(id: string): ReturnType<typeof poseOf> | null {
    const { run, room } = this
    const move = run?.moves.get(id) ?? room?.moves.get(id)
    return move ? poseOf(move, run?.seconds ?? Infinity) : null
  }
}
