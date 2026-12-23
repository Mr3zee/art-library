/**
 * Replaces the time of the page: `performance.now`, `Date`, the timers, the animation frames, and the animations of the browser.
 *
 * A motion of the room has a number of frames. The page gets them as fast as the computer draws them, but not faster than `speed` times. Each
 * frame is 1/60 s for the page, so a busy computer makes a test slower and never gives the room a longer frame. All rules about places,
 * order, and contacts see the same frames as on a screen with 60 Hz.
 *
 * It says nothing about the speed of the room. A test that measures it needs the real clock: `test.use({ clock: 'real' })`.
 *
 * It runs in the page, so it uses nothing from this file.
 */
export function fastClock(speed: number) {
  const FRAME = 1000 / 60
  const real = {
    now: performance.now.bind(performance),
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
  }
  const RealDate = Date
  const startOfDate = RealDate.now() - real.now()
  /** The time of the page at the real time `since`. Without frames, the time goes on `speed` times as fast. */
  let base = real.now()
  let since = base
  let last = base
  let isFrameLoop = false
  const now = () => {
    const passed = real.now() - since
    // In a loop of frames, only the work of the frame itself takes time, for the budgets that the room has for one frame.
    last = Math.max(last, base + (isFrameLoop ? passed : passed * speed))
    return last
  }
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

  /** The animations of the styles and of `animate` follow the same clock. An endless one keeps the time of the browser. */
  const moveAnimations = (milliseconds: number) => {
    for (const each of document.getAnimations()) {
      const end = Number(each.effect?.getComputedTiming().endTime ?? 0)
      if (!Number.isFinite(end) || each.playState !== 'running') continue
      // The browser moves it too, so this adds only the missing part.
      const time = Number(each.currentTime ?? 0) + milliseconds
      if (time >= end) each.finish()
      else each.currentTime = time
    }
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
    if (isPosted) return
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
    }, Math.max(0, (due - now()) / speed))
  }

  channel.port1.onmessage = () => {
    isPosted = false
    const passed = real.now() - frameAt
    if (passed < FRAME / speed) {
      // The messages let the input of the test through.
      plan()
      return
    }
    frameAt = real.now()
    moveTo(base + FRAME)
    moveAnimations(Math.max(0, FRAME - passed))
    runTimers()
    const waiting = [...frames]
    const time = now()
    for (const [id, action] of waiting) {
      if (!frames.delete(id)) continue
      try {
        action(time)
      } catch (error) {
        reportError(error)
      }
    }
    plan()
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
  Object.assign(window, {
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
