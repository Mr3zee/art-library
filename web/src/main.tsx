import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { applyDesign } from './design/design.ts'
import { chooseReducedMotion } from './design/reducedMotion.ts'
import { savedMotion } from './world/first/savedMotion.ts'
import { takeLinkFromAddress } from './passwordLink.ts'
import { watchKeyboard } from './world/keyboard.ts'
import { failShutter, startShutter } from './world/first/shutter.ts'

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no element with the ID "root".')

takeLinkFromAddress(window.location, window.history)
applyDesign()
chooseReducedMotion(savedMotion())
watchKeyboard()
startShutter()

const onUncaughtError = (error: unknown) => {
  failShutter()
  reportError(error)
}

createRoot(root, { onUncaughtError }).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
