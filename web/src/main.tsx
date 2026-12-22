import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { applyDesign } from './design/design.ts'

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no element with the ID "root".')

await applyDesign()

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
