import { lazy, Suspense } from 'react'
import { isHolding, scripts } from './world/first/hold.ts'
import { reachStage } from './world/first/shutter.ts'

// The 3D scene is large, so it loads at the same time as the fonts.
const load = () => import('./world/World.tsx')
const loading = isHolding ? scripts.then(load) : load()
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
