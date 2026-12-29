import type { AdministrationProblemView, InviteSlipView, ReaderStripView } from 'art-library-client'
import { formats, t, writeDate } from '../../texts/keeperTexts.ts'
import type { KeyTag } from './keyTag.ts'
import type { Half, Mode } from './signTurn.ts'

/** The words on the tag of the brass key. */
export function tagText(tag: KeyTag): string {
  switch (tag) {
    case 'KEY_REFUSED': return t('keeper.tag.refused')
    case 'NO_KEY_COPY': return t('keeper.tag.no-copy')
    case 'PROXY_PROBLEM': return t('keeper.tag.proxy')
    case 'NOTHING': return t('keeper.tag')
  }
}

/** The name of the key for a screen reader: where it leads, and what needs attention. */
export function keyLabel(tag: KeyTag, isAtKeeper: boolean): string {
  if (tag === 'NOTHING') return isAtKeeper ? t('keeper.key.back.spoken') : t('keeper.key.spoken')
  const cause = tagText(tag)
  return isAtKeeper ? t('keeper.key.back.cause.spoken', { cause }) : t('keeper.key.cause.spoken', { cause })
}

/** The label on the cover of the ledger. */
export const ledgerTitle = (): string => t('keeper.ledger')
export const sideLabel = (): string => t('keeper.side.spoken')
/** The name of the closed ledger for a screen reader. */
export const ledgerSpoken = (): string => t('keeper.ledger.spoken')
export const speakReaders = (count: number): string => t('keeper.ledger.list.spoken', { count: formats().number(count) })
export const pageNumber = (page: number): string => t('keeper.ledger.page', { page: formats().number(page) })
export const nextWord = (): string => t('keeper.ledger.next')
export const previousWord = (): string => t('keeper.ledger.previous')
export const closeWord = (): string => t('keeper.ledger.close')

/** The day of the registration, with its year. */
export function dayOf(millis: number): string {
  const date = new Date(millis)
  return writeDate([date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-'), 'short')
}

type Marked = Pick<ReaderStripView, 'isOwn' | 'state' | 'linkExpiresAtMillis' | 'isNew'>

/** The words on a strip that aren't the usual ones. @param oldEnd the end of a link that is too old. The pen strikes this line through, so it has only the link. */
export function stateWord(strip: Marked, oldEnd?: number): string | null {
  const word = accountWord(strip, oldEnd ?? strip.linkExpiresAtMillis)
  return strip.isNew && oldEnd === undefined ? withNew(word) : word
}

function accountWord({ isOwn, state }: Marked, end: number | null | undefined): string | null {
  if (isOwn) return t('desk.card.stamp.keeper')
  if (state !== 'ACTIVE') return state === 'OFF' ? t('keeper.strip.off') : t('keeper.strip.unknown')
  // The server cancels the link of an account that is off.
  return end == null ? null : t('keeper.strip.link', { time: timeOf(end) })
}

const withNew = (word: string | null) => (word === null ? t('keeper.strip.new') : t('keeper.strip.new.state', { state: word }))

/** A strip for a screen reader: `ann, Ann Lee, since May 3, 2026, Off`. @param hasOldLink the pen struck the end of a link through */
export function speakStrip(reader: ReaderStripView, hasOldLink = false): string {
  const parts = { user: reader.userName, name: reader.displayName, day: dayOf(reader.createdAtMillis) }
  const old = t('keeper.strip.old-link.spoken')
  const state = !hasOldLink ? stateWord(reader) : reader.isNew ? withNew(old) : old
  return state === null ? t('keeper.strip.spoken', parts) : t('keeper.strip.state.spoken', { ...parts, state })
}

/** The number of readers who came after the administrator last looked into the ledger. */
export const newReaders = (count: number): string => t('keeper.ledger.new', { count: formats().number(count) })
export const speakTab = (letter: string): string => t('keeper.ledger.tab.spoken', { letter })
export const invitesTab = (): string => t('keeper.ledger.tab.invites')

/** The words on the slip when the list of the readers doesn't load. */
export const slipText = (): string => t('keeper.ledger.failed')
export const slipAgain = (): string => t('keeper.ledger.again')
export const slipLeave = (): string => t('keeper.ledger.leave')
export const slipSpoken = (): string => t('keeper.ledger.failed.spoken')

/** The words on a strip in the hand. */
export const cardSpoken = (user: string): string => t('keeper.strip.card.spoken', { user })
export const putBackWord = (): string => t('keeper.strip.put-back')
export const turnOffWord = (): string => t('keeper.strip.turn-off')
export const turnOffText = (user: string): string => t('keeper.strip.turn-off.text', { user })
export const turnOffConfirm = (user: string): string => t('keeper.strip.turn-off.confirm', { user })
export const turnOnWord = (): string => t('keeper.strip.turn-on')
export const turnOnText = (user: string): string => t('keeper.strip.turn-on.text', { user })
export const deleteWord = (): string => t('keeper.strip.delete')
export const deleteText = (user: string): string => t('keeper.strip.delete.text', { user })
export const deleteConfirm = (user: string): string => t('keeper.strip.delete.confirm', { user })
export const contactsWord = (): string => t('keeper.strip.contacts')
export const contactsText = (user: string, isOn: boolean): string => (isOn ? t('keeper.strip.contacts.text', { user }) : t('keeper.strip.contacts.paused', { user }))
export const speakAction = (word: string, text: string): string => t('keeper.strip.action.spoken', { word, text })
/** The words for a change that didn't work. Nobody knows if a change without an answer is stored. */
export function stepProblem({ kind, reason }: Pick<AdministrationProblemView, 'kind' | 'reason'>, user = ''): string {
  if (kind === 'UNCONFIRMED') return t('keeper.strip.unconfirmed')
  return reason === 'ACCOUNT_IS_ACTIVE' ? t('keeper.strip.on-again', { user }) : t('keeper.strip.failed')
}
export const onlyReader = (): string => t('keeper.ledger.alone')
export const unfinishedText = (count: number): string => t('keeper.ledger.unfinished', { count })

/** The words on the slip of an open invite. */
export const inviteWord = (): string => t('keeper.invite')
export const inviteUntil = ({ expiresAtMillis }: InviteSlipView): string => t('keeper.invite.until', { day: dayOf(expiresAtMillis) })
export const inviteMaker = ({ createdBy }: InviteSlipView): string | null => (createdBy == null ? null : t('keeper.invite.maker', { user: createdBy }))
export const inviteText = (): string => t('keeper.invite.text')
export const inviteConfirm = (): string => t('keeper.invite.confirm')
export const inviteCardSpoken = (): string => t('keeper.invite.card.spoken')
export const inviteGone = (): string => t('keeper.invite.gone.spoken')
export const invitesFailed = (): string => t('keeper.invite.failed')
export const speakInvites = (count: number): string => t('keeper.invite.list.spoken', { count: formats().number(count) })
export function speakInvite({ expiresAtMillis, createdBy }: InviteSlipView): string {
  const day = dayOf(expiresAtMillis)
  return createdBy == null ? t('keeper.invite.spoken', { day }) : t('keeper.invite.maker.spoken', { day, user: createdBy })
}

/** The words of the envelope with the link for a new password. None of them has the link. */
export const timeOf = (millis: number): string => formats().time(millis)
export const envelopeWord = (): string => t('keeper.envelope')
export const envelopeText = (user: string): string => t('keeper.envelope.text', { user })
export const replacesText = (): string => t('keeper.envelope.replaces')
export const writeLinkWord = (): string => t('keeper.envelope.write')
export const onceText = (millis: number): string => t('keeper.envelope.once', { time: timeOf(millis) })
export const sendText = (): string => t('keeper.envelope.send')
export const copyWord = (): string => t('keeper.envelope.copy')
export const copiedWord = (): string => t('keeper.envelope.copied')
export const selectText = (): string => t('keeper.envelope.select')
export const linkSpoken = (): string => t('keeper.envelope.link.spoken')
export const notCopiedText = (): string => t('keeper.envelope.not-copied')
export const sealWord = (): string => t('keeper.envelope.seal')
export const sealUntil = (millis: number): string => t('keeper.envelope.until', { time: timeOf(millis) })
export const openLinkText = (millis: number): string => t('keeper.envelope.open', { time: timeOf(millis) })
export const oldLinkText = (user: string): string => t('keeper.envelope.old', { user })
export const cancelLinkWord = (): string => t('keeper.envelope.cancel')
export const cancelLinkText = (): string => t('keeper.envelope.cancel.text')
export const cancelLinkConfirm = (): string => t('keeper.envelope.cancel.confirm')
export const envelopeSpoken = (user: string): string => t('keeper.envelope.spoken', { user })
export const sealedSpoken = (): string => t('keeper.envelope.sealed.spoken')
export const linkGoneSpoken = (): string => t('keeper.envelope.gone.spoken')

/** The card of the library behind the sign. */
export const versionText = (version: string): string => t('desk.version', { version })
export const librarySpoken = (): string => t('keeper.card')
export const libraryTake = (name: string): string => t('keeper.card.take.spoken', { name })
export const cardEndpoint = (endpoint: string, number: number): string => t('keeper.card.endpoint', { endpoint, number: formats().number(number) })
/** @param proxy a name of `ProxyState`, or `null` while the server doesn't say it */
export function cardProxy(proxy: string | null): string | null {
  if (proxy === 'NOT_TRUSTED') return t('keeper.card.proxy.not-trusted')
  return proxy === 'CLIENT_NOT_NAMED' ? t('keeper.card.proxy.not-named') : null
}
export const cardOwnAddress = (address: string): string => t('keeper.card.own-address', { address })
export const cardCopy = (): string => t('keeper.card.copy')
export const cardCopied = (): string => t('keeper.card.copied')
export const cardSelect = (): string => t('keeper.card.select')

/** The words on a side of the sign "New readers". @param mode `null` before the first answer of the server */
export function signText(mode: Mode | null): string {
  switch (mode) {
    case 'OPEN': return t('keeper.sign.open')
    case 'INVITE': return t('keeper.sign.invite')
    case 'CLOSED': return t('keeper.sign.closed')
    case null: return t('keeper.sign')
  }
}
/** What the mode means, before the second motion. */
export function signWarning(mode: Mode, accountsEachDay: number): string {
  switch (mode) {
    case 'OPEN': return t('keeper.sign.open.text', { count: formats().number(accountsEachDay) })
    case 'INVITE': return t('keeper.sign.invite.text')
    case 'CLOSED': return t('keeper.sign.closed.text')
  }
}
export const signConfirm = (): string => t('keeper.sign.confirm')
export const signBack = (): string => t('keeper.sign.back')
export const signFailed = (): string => t('keeper.sign.failed')
/** Why the second motion didn't turn the sign. */
export const signProblem = (problem: Pick<AdministrationProblemView, 'kind' | 'reason'>): string => (problem.kind === 'UNCONFIRMED' ? t('keeper.sign.unconfirmed') : stepProblem(problem))
export const signAgain = (): string => t('keeper.ledger.again')
export const signSlipSpoken = (): string => t('keeper.sign.slip.spoken')
/** The name of a half of the sign for a screen reader: what holds now, and what a press offers. @param next `null` before the first answer of the server */
export const speakHalf = (mode: Mode | null, next: Mode | null, half: Half): string =>
  mode === null || next === null ? t(half === 'left' ? 'keeper.sign.left.spoken' : 'keeper.sign.right.spoken') : t('keeper.sign.turn.spoken', { now: signText(mode), next: signText(next) })

/** What a screen reader says after the strip changed. */
export function speakChange(user: string, state: string | null): string {
  if (state === null) return t('keeper.strip.deleted.spoken', { user })
  return state === 'OFF' ? t('keeper.strip.is-off.spoken', { user }) : t('keeper.strip.is-on.spoken', { user })
}
