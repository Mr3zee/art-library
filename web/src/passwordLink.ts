/** The path of a link for a new password, see `PasswordLink` in `shared/domain`. */
const PATH = '/password'

/** The part of the link after its `#`. It is a secret: its holder can take over the account. */
let secret: string | null = null

/**
 * Takes the secret out of the address bar, before the page draws anything. After it, neither the address bar nor the history of this tab has it. This
 * module has the only copy, until the card at the desk takes it.
 */
export function takeLinkFromAddress(location: Pick<Location, 'pathname' | 'search' | 'hash'>, history: Pick<History, 'replaceState'>) {
  if (location.pathname !== PATH) return
  secret = location.hash
  history.replaceState(null, '', `/${location.search}`)
}

/** A link brought the reader here, and nobody used it yet. */
export const hasPasswordLink = (): boolean => secret !== null
/** For the view model of the card. */
export const readPasswordLink = (): string => secret ?? ''
/** The card is away. */
export function forgetPasswordLink() {
  secret = null
}
