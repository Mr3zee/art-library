import { isDemo } from '../demo.ts'
import { setRegion } from './texts.ts'

/** The region that the reader chose on this device, before the view models are there. `SettingsStore` of `shared/client` writes it. */
function savedRegion(): string | null {
  try {
    return localStorage.getItem('art-library.region')
  } catch {
    // The user blocks the data of the site.
    return null
  }
}

/** Sets the region of the room: the choice of the reader, or the region of the browser. The address of the demo is stronger: `?region=DE`. */
export function chooseRegion() {
  const demo = isDemo ? new URLSearchParams(window.location.search).get('region') : null
  setRegion(demo ?? savedRegion())
}
