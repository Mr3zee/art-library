/** What the card knows when it has no problem to show. */
export interface HintState {
  kind: string
  isFirstRun: boolean
  isExpired: boolean
  /** The name on the card was written before the session ended, and it isn't saved. */
  hasLostName: boolean
  /** The account of the demo data, or `null` with a real gateway. */
  demo: { userName: string; password: string } | null
}

/** The pencil line of the desk, while there is no problem. */
export function hintOf({ kind, isFirstRun, isExpired, hasLostName, demo }: HintState): string {
  if (isFirstRun) return 'The first card of this library. Its reader keeps the keys.'
  if (hasLostName) return 'This name isn’t written down yet.'
  if (kind === 'SIGN_IN' && isExpired) return 'Your card has run out. Hand it in again.'
  if (kind === 'SIGN_IN' && demo) return `To look around: ${demo.userName}, ${demo.password}`
  if (kind === 'REGISTER') return 'The user name has small letters, without spaces.'
  return ''
}

/** The printed instruction at the foot of each card, as on a form. */
export const PRINTED: Record<string, string> = {
  SIGN_IN: 'Write on the lines, then push the card down into the slot.',
  REGISTER: 'Write on the lines, then push the card down into the slot.',
  DISPLAY_NAME: 'Write your new name, then push the card into the slot.',
  PASSWORD: 'Push the card into the slot. Empty lines change nothing.',
  ACCOUNT: 'Write on a line to change it. Push the card down to put it back.',
}
export const PRINTED_LEAVE = 'To leave the library, pull the card up out of the slot.'
