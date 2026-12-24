import { lazy, Suspense } from 'react'
import { isDemo } from './demo.ts'
import { isHolding, scripts } from './world/first/hold.ts'
import { reachStage } from './world/first/shutter.ts'

// The 3D scene is large, so it loads at the same time as the fonts.
const load = () => import('./world/World.tsx')
// The demo shows the test language with `?language=test`. The texts change before the room asks for the first one.
const isTestLanguage = isDemo && new URLSearchParams(window.location.search).get('language') === 'test'
const start = isTestLanguage ? () => import('./texts/testLanguage.ts').then(({ speakTestLanguage }) => { speakTestLanguage() }).then(load) : load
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
