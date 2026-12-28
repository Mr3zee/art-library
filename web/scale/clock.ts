export interface ClockOptions {
  /** How much faster than on a screen the frames come while the room moves. */
  speed: number
  /** The time of one frame for the page, in milliseconds. */
  frame: number
  /** The time of one step of the held clock, in milliseconds. The default is the time of a frame. */
  step?: number
  /** The date when the page starts, in milliseconds since 1970. The default is the real one. */
  date?: number
}

/** A frame of a screen with 60 Hz. */
export const SCREEN_FRAME = 1000 / 60

/**
 * Replaces the time of the page: `performance.now`, `Date`, the timers, the animation frames, and the animations of the browser.
 *
 * While the room moves, the page gets its frames as fast as the computer draws them, but not faster than `speed` times. Each frame has the same time for
 * the page, usually 1/60 s, so a busy computer makes a test slower and never gives the room a longer frame. All rules about places, order, and contacts see
 * the same frames as on a screen with 60 Hz. While nothing moves, the time is the real one: a sound or a sign with its own time stays for it, so a test on
 * a busy computer has the time to see it. `hurry` skips such a wait, see `pass` and `rest` in `room.ts`.
 *
 * `holdClock` stops the time of the page, and `stepClock` then gives it one frame. So a script can take a picture of each step of a motion, and two runs
 * see the same steps.
 *
 * It says nothing about the speed of the room. A test that measures it needs the real clock: the tag `ALONE` of `room.ts`, or `test.use({ clock: 'real' })`.
 *
 * It runs in the page, so it uses nothing from this file.
 */
export function fastClock({ speed, frame: FRAME, step: HELD_FRAME = FRAME, date }: ClockOptions) {
  /** The room has budgets of a few milliseconds for the work in one frame, so the time doesn't stand still during a frame. */
  const WORK = 12
  const WAIT_SPEED = 20
  const HELD_STEP = 0.0005
  /** An animation of a hidden element can have no event. */
  const LONGEST_EVENT = 200
  /** A render of React and its effects are one task each, and an effect can start the next render. The longest chain, the torn letter, has about ten. */
  const TASKS = 30
  const real = {
    now: performance.now.bind(performance),
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
  }
  const RealDate = Date
  const startOfDate = date ?? RealDate.now() - real.now()
  let hurry = 0
  /** The time of the page at the real time `since`. */
  let base = real.now()
  let since = base
  let last = base
  let isFrameLoop = false
  let isHeld = false
  const now = () => {
    // A loop that waits for a time must still end.
    if (isHeld) return (last += HELD_STEP)
    const passed = real.now() - since
    // A long frame must not become a long step of the motion. It still ends each loop that waits for a time.
    const work = Math.min(passed, WORK) + Math.max(0, passed - WORK) / 100
    last = Math.max(last, base + (isFrameLoop ? work : passed * waitSpeed()))
    return last
  }
  const waitSpeed = () => (hurry > 0 ? WAIT_SPEED : 1)
  /** Before the room is there, the page loads and the shutter moves. */
  const frameSpeed = () => (hurry > 0 || !('room' in window) || window.room.isMoving ? speed : 1)
  const moveTo = (time: number) => {
    base = Math.max(time, last)
    last = base
    since = real.now()
  }

  let ids = 0
  const frames = new Map<number, FrameRequestCallback>()
  const timers = new Map<number, { due: number; order: number; run: () => void; every: number | null }>()
  const channel = new MessageChannel()
  let sleep: number | undefined
  let isPosted = false

  /** The animations that stand still with the held clock. */
  const held = new WeakSet<Animation>()
  /** A new animation starts in the time of the browser. With the held clock, it waits at its start for the next frame. */
  const holdNewAnimations = () => {
    for (const each of document.getAnimations()) {
      if (held.has(each) || each.playState !== 'running') continue
      each.pause()
      each.currentTime = 0
      held.add(each)
    }
  }

  /** The animations of the styles and of `animate` follow the same clock. An endless one keeps the time of the browser, but the held clock moves it too. */
  const moveAnimations = (milliseconds: number): Animation[] => {
    if (isHeld) holdNewAnimations()
    const ended: Animation[] = []
    for (const each of document.getAnimations()) {
      const end = Number(each.effect?.getComputedTiming().endTime ?? 0)
      if ((!isHeld && !Number.isFinite(end)) || (each.playState !== 'running' && !(isHeld && each.playState === 'paused'))) continue
      // The browser moves it too, so this adds only the missing part.
      // A motion can have its own speed, such as the last way of the knob on the shutter.
      const time = Number(each.currentTime ?? 0) + milliseconds * each.playbackRate
      if (time >= end) {
        each.finish()
        ended.push(each)
      } else each.currentTime = time
    }
    return ended
  }

  const runTimers = () => {
    for (;;) {
      const time = now()
      let next: [number, NonNullable<ReturnType<typeof timers.get>>] | undefined
      for (const entry of timers) if (entry[1].due <= time && (!next || entry[1].due < next[1].due || (entry[1].due === next[1].due && entry[1].order < next[1].order))) next = entry
      if (!next) return
      const [id, timer] = next
      if (timer.every === null) timers.delete(id)
      else timer.due = Math.max(timer.due + timer.every, time)
      try {
        timer.run()
      } catch (error) {
        reportError(error)
      }
      if (timer.every !== null && timer.every < 1) return
    }
  }

  let frameAt = real.now()
  const plan = () => {
    if (isPosted || isHeld) return
    if (frames.size > 0) {
      if (!isFrameLoop) {
        now()
        moveTo(last)
        isFrameLoop = true
        frameAt = real.now()
      }
      if (sleep !== undefined) real.clearTimeout(sleep)
      sleep = undefined
      isPosted = true
      channel.port2.postMessage(null)
      return
    }
    if (isFrameLoop) {
      now()
      moveTo(last)
      isFrameLoop = false
    }
    if (sleep !== undefined) real.clearTimeout(sleep)
    sleep = undefined
    if (timers.size === 0) return
    const due = Math.min(...[...timers.values()].map((timer) => timer.due))
    sleep = real.setTimeout(() => {
      sleep = undefined
      runTimers()
      plan()
    }, Math.max(0, (due - now()) / waitSpeed()))
  }

  channel.port1.onmessage = () => {
    isPosted = false
    if (isHeld) return
    const passed = real.now() - frameAt
    if (passed < FRAME / frameSpeed()) {
      // The messages let the input of the test through.
      plan()
      return
    }
    frameAt = real.now()
    runFrame(FRAME, Math.max(0, FRAME - passed))
    plan()
  }

  /**
   * @param missing the part of the time that the browser didn't give to its animations yet
   * @returns the animations that ended in this frame
   */
  const runFrame = (time: number, missing: number) => {
    moveTo(base + time)
    const ended = moveAnimations(missing)
    runTimers()
    const waiting = [...frames]
    const start = now()
    for (const [id, action] of waiting) {
      if (!frames.delete(id)) continue
      try {
        action(start)
      } catch (error) {
        reportError(error)
      }
    }
    return ended
  }
  /** The browser sends the event of an ended animation only with its own next frame. Without this wait, the page hears it one or two steps later in some runs. */
  const heard = (ended: readonly Animation[]) => Promise.race([
    Promise.all(ended.map((each) => new Promise((resolve) => { each.addEventListener('finish', resolve, { once: true }) }))),
    new Promise((resolve) => real.setTimeout(resolve, LONGEST_EVENT)),
  ])

  /** React puts its tasks into the same queue, so all tasks that wait now come first. */
  const nextTask = () => new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })

  const holdClock = (isHolding: boolean) => {
    if (isHeld === isHolding) return
    now()
    isHeld = isHolding
    moveTo(last)
    if (sleep !== undefined) real.clearTimeout(sleep)
    sleep = undefined
    // The browser moves the animations of the styles in its own time.
    for (const each of document.getAnimations()) if (isHolding ? each.playState === 'running' : each.playState === 'paused') {
      if (isHolding) {
        each.pause()
        held.add(each)
      } else {
        held.delete(each)
        each.play()
      }
    }
    plan()
  }
  /** One frame of the held clock. The answers of the page that need no time, such as a render of React, come before the next one. */
  const stepClock = async () => {
    const ended = runFrame(HELD_FRAME, HELD_FRAME)
    if (ended.length > 0) await heard(ended)
    for (let turn = 0; turn < 3; turn++) {
      for (let task = 0; task < TASKS / 3; task++) await nextTask()
      await new Promise((resolve) => real.setTimeout(resolve, 0))
    }
    holdNewAnimations()
  }

  const addTimer = (every: boolean) => (action: unknown, milliseconds = 0, ...values: unknown[]) => {
    const id = ++ids
    const time = Math.max(0, milliseconds || 0)
    timers.set(id, { due: now() + time, order: id, every: every ? time : null, run: () => { (action as (...values: unknown[]) => void)(...values) } })
    plan()
    return id
  }
  const clearTimer = (id?: number) => {
    if (id !== undefined) timers.delete(id)
  }
  const setHurry = (change: number) => {
    now()
    moveTo(last)
    hurry += change
    plan()
  }
  Object.assign(window, {
    setHurry,
    holdClock,
    stepClock,
    setTimeout: addTimer(false),
    setInterval: addTimer(true),
    clearTimeout: clearTimer,
    clearInterval: clearTimer,
    requestAnimationFrame: (action: FrameRequestCallback) => {
      const id = ++ids
      frames.set(id, action)
      plan()
      return id
    },
    cancelAnimationFrame: (id: number) => { frames.delete(id) },
    Date: new Proxy(RealDate, {
      construct: (target, values: unknown[], newTarget) => Reflect.construct(target, values.length > 0 ? values : [Math.floor(startOfDate + now())], newTarget) as object,
      apply: () => new RealDate(Math.floor(startOfDate + now())).toString(),
      get: (target, name, receiver) => (name === 'now' ? () => Math.floor(startOfDate + now()) : (Reflect.get(target, name, receiver) as unknown)),
    }),
  })
  Object.defineProperty(performance, 'now', { value: now, configurable: true, writable: true })
}
