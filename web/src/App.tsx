import { lazy, Suspense } from 'react'
import { isHolding, scripts } from './world/first/hold.ts'
import { findWebGl } from './world/findWebGl.ts'
import { reachStage } from './world/first/shutter.ts'
import { loadTestHook } from './world/testScript.ts'

// The 3D scene is large, so it loads at the same time as the fonts.
// A browser without a graphics card doesn't start it.
const load = () => (findWebGl() === 'processor' ? import('./noCard/NoCard.tsx') : loadTestHook ? Promise.all([import('./world/World.tsx'), loadTestHook()]).then(([world]) => world) : import('./world/World.tsx'))
/** A constant of the build, see `scripts/messages.ts`. */
declare const HAS_TEST_LANGUAGE: boolean
const isAsked = new URLSearchParams(window.location.search).get('language') === 'test'
// The demo shows the test language with `?language=test`. The texts change before the room asks for the first one.
const start = HAS_TEST_LANGUAGE && isAsked ? () => import('./texts/testLanguage.ts').then(({ speakTestLanguage }) => { speakTestLanguage() }).then(load) : load
const loading = isHolding ? scripts.then(start) : start()
const World = lazy(() => loading)
loading.then(
  () => {
    reachStage('scene')
  },
  // React gets the same failure, and `main.tsx` shows it.
  () => undefined,
)

export function App() {
  return (
    <Suspense>
      <World />
    </Suspense>
  )
}
