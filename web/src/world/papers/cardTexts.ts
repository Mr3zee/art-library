import { t, type PlainName } from '../../texts/texts.ts'

/** What the card knows when it has no problem to show. */
export interface HintState {
  kind: string
  isFirstRun: boolean
  isExpired: boolean
  /** The name on the card was written before the session ended, and it isn't saved. */
  hasLostName: boolean
  /** A link just set a new password, and the reader signs in with it now. */
  isPasswordSet: boolean
  /** The account of the demo data, or `null` with a real gateway. */
  demo: { userName: string; password: string } | null
}

/** The pencil line of the desk, while there is no problem. */
export function hintOf({ kind, isFirstRun, isExpired, hasLostName, isPasswordSet, demo }: HintState): string {
  if (isFirstRun) return t('desk.card.hint.first-run')
  if (hasLostName) return t('desk.card.hint.lost-name')
  if (kind === 'SIGN_IN' && isPasswordSet) return t('desk.link.set.sign-in')
  if (kind === 'SIGN_IN' && isExpired) return t('desk.card.hint.expired')
  if (kind === 'SIGN_IN' && demo) return t('desk.card.hint.demo', demo)
  if (kind === 'REGISTER') return t('desk.card.hint.register')
  return ''
}

/** The printed instruction at the foot of each card, as on a form. */
export const PRINTED = {
  SIGN_IN: 'desk.card.print.write',
  REGISTER: 'desk.card.print.write',
  DISPLAY_NAME: 'desk.card.print.display-name',
  PASSWORD: 'desk.card.print.password',
} as const satisfies Record<string, PlainName>

/** The printed word before each line. */
export const LABELS = {
  USER_NAME: 'desk.card.field.user-name',
  PASSWORD: 'desk.card.field.password',
  DISPLAY_NAME: 'desk.card.field.display-name',
  INVITE_CODE: 'desk.card.field.invite',
  CURRENT_PASSWORD: 'desk.card.field.old-password',
  NEW_PASSWORD: 'desk.card.field.new-password',
} as const satisfies Record<string, PlainName>
