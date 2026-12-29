import { useSyncExternalStore } from 'react'

/** A laptop or a desktop: a mouse or a touchpad, and a window with space for it. A phone and a tablet have no hand that hovers. */
const LARGE_DEVICE = '(hover: hover) and (pointer: fine) and (min-width: 1024px)'
/** In gigabytes. A second room holds about 70 MB, and a device below this limit needs them for other things. */
const LEAST_MEMORY = 4

/** The room is at rest for this time before the work for the next room starts, and before it goes on after a pause. In milliseconds. */
export const REST_MS = 3000
/** The time between two looks at the room, in milliseconds. */
const LOOK_MS = 250

/**
 * The next room gets ready in the background only on a laptop or a desktop (P-316). Other devices prepare it when the reader wants it.
 *
 * @param memory the memory of the device in gigabytes. Only Chromium knows it.
 */
export const canPrepareAhead = (isLarge: boolean, memory: number | undefined) => isLarge && (memory === undefined || memory >= LEAST_MEMORY)

let query: MediaQueryList | null = null
const device = () => (query ??= window.matchMedia(LARGE_DEVICE))
const subscribe = (onChange: () => void) => {
  device().addEventListener('change', onChange)
  return () => { device().removeEventListener('change', onChange) }
}
const read = () => canPrepareAhead(device().matches, Reflect.get(navigator, 'deviceMemory') as number | undefined)

/** The answer of `canPrepareAhead` for this device. It changes with the size of the window. */
export const useCanPrepareAhead = () => useSyncExternalStore(subscribe, read)

/** Lets the work for a room that nobody sees go on only while the room in the view is at rest. */
export class RestGate {
  private readonly isAtRest: () => boolean
  private state: 'patient' | 'hurried' | 'closed' = 'patient'
  private wake: () => void = () => undefined

  constructor(isAtRest: () => boolean) {
    this.isAtRest = isAtRest
  }

  get isPatient(): boolean {
    return this.state === 'patient'
  }

  /** The reader wants the room now, so the work doesn't wait anymore. */
  hurry() {
    if (this.state === 'patient') this.state = 'hurried'
    this.wake()
  }

  /** Nobody needs the work anymore. */
  close() {
    this.state = 'closed'
    this.wake()
  }

  /** Before each part of the work. While the room is at rest, it doesn't wait. @returns `false` when nobody needs the work */
  async pass(): Promise<boolean> {
    if (this.isPatient && !this.isAtRest()) await this.settle()
    return this.state !== 'closed'
  }

  /** Waits until the room was at rest for `REST_MS`. @returns `false` when nobody needs the work */
  async settle(): Promise<boolean> {
    for (let rest = 0; this.isPatient && rest < REST_MS; ) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, LOOK_MS)
        this.wake = () => {
          clearTimeout(timer)
          resolve()
        }
      })
      rest = this.isAtRest() ? rest + LOOK_MS : 0
    }
    return this.state !== 'closed'
  }
}
