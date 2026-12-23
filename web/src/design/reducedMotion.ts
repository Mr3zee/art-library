let query: MediaQueryList | null = null
/** The choice of the user in the drawer of the desk, or `null` for the setting of the device. */
let choice: boolean | null = null

/** The media query is live, so one object is enough. An animation asks in each frame. */
export function prefersReducedMotion(): boolean {
  return choice ?? deviceQuery().matches
}

/** Sets the choice of the user. The style sheets read it from `data-motion` of the root element. */
export function chooseReducedMotion(value: boolean | null): () => void {
  choice = value
  const show = () => {
    document.documentElement.dataset['motion'] = prefersReducedMotion() ? 'reduced' : 'full'
  }
  show()
  const device = deviceQuery()
  device.addEventListener('change', show)
  return () => {
    device.removeEventListener('change', show)
  }
}

function deviceQuery(): MediaQueryList {
  query ??= window.matchMedia('(prefers-reduced-motion: reduce)')
  return query
}
