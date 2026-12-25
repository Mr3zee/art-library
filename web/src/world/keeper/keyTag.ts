export type KeyTag = 'KEY_REFUSED' | 'NO_KEY_COPY' | 'PROXY_PROBLEM' | 'NOTHING'

/** What the brass key shows: the shape of `BrassKeyView` of the client. */
export interface BrassKeyFacts {
  /** The known instances refuse the key of this library. */
  isKeyRefused: boolean
  /** Nobody confirmed a copy of the key. */
  isCopyMissing: boolean
  /** The state of the proxy in front of this library. */
  proxy: 'NO_PROBLEM' | 'NOT_TRUSTED' | 'CLIENT_NOT_NAMED' | 'UNKNOWN'
}

/** The tag names one cause only: the first one in this order. */
export function tagOf({ isKeyRefused, isCopyMissing, proxy }: BrassKeyFacts): KeyTag {
  if (isKeyRefused) return 'KEY_REFUSED'
  if (isCopyMissing) return 'NO_KEY_COPY'
  return proxy === 'NOT_TRUSTED' || proxy === 'CLIENT_NOT_NAMED' ? 'PROXY_PROBLEM' : 'NOTHING'
}
