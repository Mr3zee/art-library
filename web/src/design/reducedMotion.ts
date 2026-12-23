let query: MediaQueryList | null = null

/** The media query is live, so one object is enough. An animation asks in each frame. */
export function prefersReducedMotion(): boolean {
  query ??= window.matchMedia('(prefers-reduced-motion: reduce)')
  return query.matches
}
