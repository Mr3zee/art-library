/** What the tag of the brass key needs to know. */
export interface KeyFacts {
  /** Another library has another key for this one, so it refuses ours. */
  isKeyRefused: boolean
  /** Nobody confirmed a copy of the key. */
  isCopyMissing: boolean
  /** The proxy in front of this library hides its callers. */
  hasProxyProblem: boolean
}

export type KeyTag = 'KEY_REFUSED' | 'NO_KEY_COPY' | 'PROXY_PROBLEM' | 'NOTHING'

/** The tag names one cause only: the first one in this order. */
export function tagOf({ isKeyRefused, isCopyMissing, hasProxyProblem }: KeyFacts): KeyTag {
  if (isKeyRefused) return 'KEY_REFUSED'
  if (isCopyMissing) return 'NO_KEY_COPY'
  return hasProxyProblem ? 'PROXY_PROBLEM' : 'NOTHING'
}
