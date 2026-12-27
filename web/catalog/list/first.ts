import type { Drive, WorldElement } from '../types.ts'

const PAGE = { room: 'both', zone: 'Before the room', isPage: true, parts: [], items: [], ground: 'none', turn: null } as const
const DAY = 'The page is there before the lamp.'
/** Only the library is missing. The other parts load in the real time, so a picture before that would have the knob at another place each time. */
const waitsForLibrary: Drive = async (page) => {
  await page.waitForFunction(() => Math.abs(Number(document.getElementById('first')?.style.getPropertyValue('--first-progress') ?? 0) - 0.85) < 0.001)
  await page.evaluate(async () => {
    window.holdClock?.(true)
    while (document.getAnimations().some((motion) => motion instanceof CSSTransition)) await window.stepClock?.()
  })
}
/** The held clock starts with the lift. The answers of the library come in the real time. */
const beforeLift: Drive = async (page) => {
  await waitsForLibrary(page)
  await page.evaluate(async () => {
    const end = Date.now() + 60_000
    while (document.getElementById('first')?.dataset['phase'] === 'load' && Date.now() < end) await window.stepClock?.()
  })
}
/** The page is behind the shutter until the shutter is gone. */
const afterShutter = (selector: string): Drive => async (page) => {
  await page.locator(selector).waitFor()
  await page.locator('#first').waitFor({ state: 'detached' })
}
const files = ['world/first/shutter.ts', 'world/first/progress.ts'] as const

/** What the reader sees before the room, or in place of it. */
export const FIRST: readonly WorldElement[] = [
  {
    ...PAGE, id: 'shutter-slats', name: 'Shutter of oak slats', room: 'books', files: [...files, 'world/first/roll.ts', 'world/first/looks.ts'], url: '/?hold=20000', papers: ['#first'],
    states: [{ name: 'While the library loads', onlyDay: DAY, go: waitsForLibrary }],
    motions: [{ name: 'Rolls up', how: 'The library is loaded.', before: beforeLift, play: (page, step) => untilGone(page, step) }],
  },
  {
    ...PAGE, id: 'shutter-curtain', name: 'Curtain of velvet', room: 'films', files: [...files, 'world/first/curtain.ts'], url: '/?room=films&hold=20000', papers: ['#first'],
    states: [{ name: 'While the library loads', onlyDay: DAY, go: waitsForLibrary }],
    motions: [{ name: 'Goes up', how: 'The library is loaded.', before: beforeLift, play: (page, step) => untilGone(page, step) }],
  },
  {
    ...PAGE, id: 'no-card', name: 'Page for a browser without a graphics card', files: ['noCard/NoCard.tsx'], url: '/', papers: ['.no-card'],
    states: [{ name: 'The note', onlyDay: DAY, prepare: (page) => page.addInitScript(() => {
      Object.assign(window, { roomWithoutCard: false })
      const getParameter = Reflect.get(WebGL2RenderingContext.prototype, 'getParameter') as (name: number) => unknown
      WebGL2RenderingContext.prototype.getParameter = function (this: WebGL2RenderingContext, name: number) {
        return name === this.RENDERER ? 'SwiftShader' : getParameter.call(this, name)
      }
    }), go: afterShutter('.no-card') }], motions: [],
  },
  {
    ...PAGE, id: 'mirror', name: 'Lists of the library without the 3D room', files: ['world/Mirror.tsx'], url: '/', papers: ['.mirror'],
    states: [{ name: 'Without WebGL', onlyDay: DAY, prepare: (page) => page.addInitScript(() => {
      const getContext = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (this: HTMLCanvasElement, kind: string, options?: unknown) => unknown
      Object.assign(HTMLCanvasElement.prototype, { getContext(this: HTMLCanvasElement, kind: string, options?: unknown) { return kind.startsWith('webgl') ? null : getContext.call(this, kind, options) } })
    }), go: afterShutter('.mirror-visible') }], motions: [],
  },
]

/** The real time brings the answers of the library, and the held clock has the frames of the lift. */
async function untilGone(page: Parameters<Drive>[0], step: (frames: number) => Promise<void>) {
  for (let count = 0; count < 900 && (await page.locator('#first').count()) > 0; count += 3) await step(3)
}
