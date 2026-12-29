import { createWingsViewModel } from 'art-library-client'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { tokens } from '../design/design.ts'
import { gateway } from '../gateway.ts'
import { say, t } from '../texts/texts.ts'
import { useLatest } from '../useLatest.ts'
import { useViewModel } from '../useViewModel.ts'
import type { Engine } from './Engine.ts'
import { isCovered } from './first/shutter.ts'
import type { WayControls } from './objects/RoomObject.ts'
import { roomName, stayText, type StayReason } from './objects/WaySigns.ts'
import { modelsOf } from './roomModels.ts'
import { useCanPrepareAhead } from './roomAhead.ts'
import type { RoomDescription } from './rooms/RoomDescription.ts'
import { idOfWing, ROOMS } from './rooms/rooms.ts'
import { FIGURES, type FigureName } from './figures/figurePlan.ts'
import type { RoomsOnDesk } from './figures/describeRooms.ts'
import { hasSameWays, oppositeOf, SIDES, waysOf, type Side, type Ways } from './ways.ts'

interface Rooms {
  engine: Engine | null
  description: RoomDescription
  /** Without a scene, the lists change at once. */
  hasScene: boolean
  setDescription: (description: RoomDescription) => void
  isSignedOut: boolean
  /** The desk is in front of the shutter, so the reader can go on there. */
  isAtDesk: boolean
  /** What the app knows about the reader, for the time before the engine shows it. */
  stayReason: () => StayReason | null
  announce: (text: string) => void
  giveBack: (item: string) => void
  /** The device opens this room the next time. */
  remember: (id: string) => void
  /** The rooms as the server has them, or `null`. */
  answer: readonly string[] | null
  /** The first room comes behind its own shutter, see `useFirstArrival`. */
  isFirst: boolean
}

const createWings = () => createWingsViewModel(gateway)

/** The rooms that the server has for the reader, and the changes of them. */
export interface OwnRooms extends RoomsOnDesk {
  /** `null` until the server answers. */
  row: readonly string[] | null
  problem: { text: string; canTryAgain: boolean } | null
  tryAgain: () => void
  dismissProblem: () => void
}

/** The figures on the desk have the order of the rooms, and the rooms that the reader can open come after them. */
export function useOwnRooms(): OwnRooms {
  const [{ opened, order, openable, problem, canTryAgain }, model] = useViewModel(createWings)
  const rooms = useMemo(() => {
    const figuresOf = (each: readonly string[] | null | undefined) => (each ?? []).flatMap((wing) => FIGURES.find((name) => name === idOfWing(wing)) ?? [])
    const own = figuresOf(opened)
    return { row: opened?.flatMap((wing) => idOfWing(wing) ?? []) ?? null, opened: opened ? own : null, order: [...figuresOf(order), ...figuresOf(openable)] }
  }, [opened, order, openable])
  const { open, reorder } = useLatest({
    open: (name: FigureName) => {
      const wing = openable?.find((each) => idOfWing(each) === name)
      if (wing) model.open(wing)
    },
    // A room without a figure keeps its place in the row.
    reorder: (names: readonly FigureName[]) => {
      const hasFigure = (wing: string) => FIGURES.some((name) => name === idOfWing(wing))
      const moved = names.flatMap((name) => order?.find((wing) => idOfWing(wing) === name) ?? [])
      if (order) model.reorder(order.map((wing) => (hasFigure(wing) ? (moved.shift() ?? wing) : wing)))
    },
  })
  return {
    ...rooms, open, reorder,
    problem: problem ? { text: say(problem.message), canTryAgain } : null,
    tryAgain: () => { model.tryAgain() },
    dismissProblem: () => { model.dismissProblem() },
  }
}

/** The library of the next room comes in this time, or the reader goes to a room that still loads. */
const LONGEST_LOAD_MS = 8000

/** Waits for the books of a room. A failure is an answer too, and the room then shows it. */
export async function loadLibrary(wing: string) {
  const { bookcase } = modelsOf(wing)
  const isThere = () => bookcase.getSnapshot().isLoaded || !!bookcase.getSnapshot().failure
  await new Promise<void>((resolve) => {
    if (isThere()) {
      resolve()
      return
    }
    const end = () => {
      clearTimeout(timer)
      stop()
      resolve()
    }
    const timer = setTimeout(() => { end() }, LONGEST_LOAD_MS)
    const stop = bookcase.subscribe(() => { if (isThere()) end() })
  })
}

/** Gets the script and the library of a room. */
export async function loadRoom(id: string): Promise<RoomDescription | null> {
  const entry = ROOMS.find((room) => room.id === id)
  if (!entry) return null
  const [{ room }] = await Promise.all([entry.load(), loadLibrary(entry.wing)])
  return room
}

/** The reader holds a button of the mouse or has a finger on the room. */
function usePressed() {
  const isPressed = useRef(false)
  useEffect(() => {
    const press = () => { isPressed.current = true }
    const release = () => { isPressed.current = false }
    const ends = ['pointerup', 'pointercancel', 'blur'] as const
    window.addEventListener('pointerdown', press, true)
    for (const name of ends) window.addEventListener(name, release, true)
    return () => {
      window.removeEventListener('pointerdown', press, true)
      for (const name of ends) window.removeEventListener(name, release, true)
    }
  }, [])
  return isPressed
}

/**
 * The rooms of the reader stand in a row, in the order of the account (P-139, P-163). A sign, Shift with an arrow key, or a finger that moves over
 * the wall leads to the room beside this one.
 */
export function useRooms({ engine, description, hasScene, setDescription, isSignedOut, isAtDesk, stayReason, announce, giveBack, remember, answer, isFirst }: Rooms) {
  // During a sign-out, the room stays as it was.
  const [row, setRow] = useState(answer)
  const { id } = description
  /** The walls that the reader still sees, while the shutter comes down in front of them. */
  const [seen, setSeen] = useState<Ways | null>(null)
  if (answer && answer !== row) {
    const before = waysOf(row ?? [], id)
    if (engine && !isCovered() && !hasSameWays(before, waysOf(answer, id))) setSeen(before)
    setRow(answer)
  }
  // The first room has its own words, when the reader arrives there.
  const known = useRef<readonly string[]>([])
  useEffect(() => {
    const before = known.current
    known.current = answer ?? []
    const added = before.length > 0 ? answer?.find((each) => !before.includes(each)) : undefined
    if (added !== undefined) announce(t('rooms.opened.spoken', { room: roomName(added) }))
    else if (before.length > 1 && before.length === answer?.length && answer.some((each, index) => each !== before[index])) {
      announce(t('rooms.order.spoken', { rooms: answer.map(roomName).join(', ') }))
    }
    // Only an answer of the server brings a room.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answer])
  /** The account doesn't have the room in the view. A room that only a test knows stays. */
  const isMisplaced = !isSignedOut && !isFirst && !!row && row.length > 0 && !row.includes(id) && ROOMS.some((room) => room.id === id)
  const ways = useMemo(() => waysOf(row ?? [], id), [row, id])
  const [isWalking, setIsGoing] = useState(false)
  /** The shutter is in front of the room, see `Engine.setRow`. */
  const [isShutterDown, setIsShutterDown] = useState(false)
  const isGoing = isWalking || (isShutterDown && !isAtDesk)
  const isPressed = usePressed()
  const [, setCount] = useState(0)
  const { staysFor } = useLatest({ staysFor: stayReason })

  useLayoutEffect(() => {
    if (!engine) return
    engine.listenToAhead(() => { setCount((count) => count + 1) })
    if (row && !isMisplaced) {
      engine.setRow(row, {
        onChange: () => { setSeen(null) },
        onCover: setIsShutterDown,
        isFree: () => !isPressed.current && staysFor() === null,
        isHidden: isCovered,
      })
    }
  }, [engine, row, isMisplaced, isPressed, staysFor])

  const { change, arrive } = useLatest({
    change: async (isHidden: boolean) => {
      const next = row?.[0] === undefined ? null : await loadRoom(row[0])
      if (!next) return
      if (!engine) {
        setDescription(next)
        return
      }
      // At the start, the shaders of the first room come first. After a sign-in, the card goes back to the desk first.
      if (!(await engine.whenFree())) return
      const { domElement } = engine.renderer
      const fade = (from: number, to: number) => domElement.animate([{ opacity: from }, { opacity: to }], { duration: tokens['motion.fade'], fill: 'forwards' })
      const out = isHidden ? null : fade(1, 0)
      await out?.finished
      await engine.enterRoom(next)
      out?.cancel()
      if (!isHidden) fade(0, 1).finished.then((motion) => { motion.cancel() }, () => undefined)
    },
    arrive: (next: string, side: Side, isKeyboard: boolean) => {
      announce(t('way.arrived.spoken', { room: roomName(next) }))
      if (isKeyboard) giveBack(`way-${oppositeOf(side)}`)
    },
  })
  // Behind the shutter nobody sees the change. After a sign-in, the picture fades.
  const canChange = isMisplaced && (engine !== null || !hasScene)
  useEffect(() => {
    if (canChange) void change(isCovered())
  }, [canChange, change])
  const isInRow = row?.includes(id) ?? false
  useEffect(() => {
    if (isInRow) remember(id)
    // The function is a new one after each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isInRow, id])

  // The reader can't do anything during the way, and no key and no press waits for its end.
  useEffect(() => {
    if (!isGoing) return
    const ignore = (event: Event) => {
      // A browser has its own keys for its window.
      if (event instanceof KeyboardEvent && (event.metaKey || event.ctrlKey || event.altKey)) return
      if (event.cancelable) event.preventDefault()
      event.stopImmediatePropagation()
    }
    const names = ['keydown', 'pointerdown', 'mousedown', 'click', 'wheel'] as const
    for (const name of names) window.addEventListener(name, ignore, { capture: true, passive: false })
    return () => { for (const name of names) window.removeEventListener(name, ignore, true) }
  }, [isGoing])

  const { prepare, go } = useLatest({
    prepare: (side: Side) => {
      const next = ways[side]
      if (next === null || !engine || isGoing) return
      void loadRoom(next).then((room) => (room && engine.stayReason === null ? engine.prepareRoom(room) : null))
    },
    go: (side: Side) => {
      const next = ways[side]
      if (next === null || isGoing) return
      const reason = stayReason() ?? engine?.stayReason ?? null
      if (reason) {
        engine?.objects.waySign.refuse(side, reason)
        announce(stayText(reason))
        return
      }
      const isKeyboard = document.activeElement?.closest('.world [data-object], .world [data-item]') !== null && document.activeElement !== null
      const travel = async () => {
        const room = await loadRoom(next)
        if (!room) return
        if (engine) {
          if (!(await engine.goTo(room, side))) return
        } else setDescription(room)
        arrive(next, side, isKeyboard)
      }
      setIsGoing(true)
      void travel().finally(() => { setIsGoing(false) })
    },
  })
  const isReady = useCallback((side: Side) => {
    const next = ways[side]
    return next !== null && (engine?.isRoomReady(next) ?? true)
  }, [ways, engine])

  // A phone waits until the reader wants the room.
  const canPrepareAhead = useCanPrepareAhead()
  const nextId = isMisplaced || isGoing ? null : (ways.right ?? ways.left)
  useEffect(() => {
    if (!engine || !canPrepareAhead || nextId === null) return
    return engine.prepareAhead(() => loadRoom(nextId))
  }, [engine, canPrepareAhead, nextId])

  /** The scripts of the rooms beside this one. They load at rest, after the first view. */
  const neighbors = SIDES.flatMap((side) => ways[side] ?? [])
  const way: WayControls = { ways, isReady, prepare, go }
  return { way, wallWays: seen ?? ways, isGoing, isMisplaced, neighbors: neighbors.join(' ') }
}
