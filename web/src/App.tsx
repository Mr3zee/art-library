import { lazy, Suspense } from 'react'

// The 3D scene is large, so it loads at the same time as the fonts.
const loading = import('./world/World.tsx')
const World = lazy(() => loading)

export function App() {
  return (
    <Suspense>
      <World />
    </Suspense>
  )
}
