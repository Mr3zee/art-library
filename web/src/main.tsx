import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { applyDesign } from './design/design.ts'
import { Room } from './scene/Room.tsx'

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no element with the ID "root".')

await applyDesign()

createRoot(root).render(
  <StrictMode>
    <Room />
  </StrictMode>,
)
