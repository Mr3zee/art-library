import { useSyncExternalStore } from 'react'

let version = 0

function subscribe(onChange: () => void) {
  const onLoad = () => {
    version++
    onChange()
  }
  document.fonts.addEventListener('loadingdone', onLoad)
  return () => {
    document.fonts.removeEventListener('loadingdone', onLoad)
  }
}

/** Renders the component again when more fonts are ready, because the texts then have other widths. */
export function useFontVersion(): number {
  return useSyncExternalStore(subscribe, () => version)
}
