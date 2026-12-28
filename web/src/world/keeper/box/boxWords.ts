import type { AdministrationProblemView, LampView } from 'art-library-client'
import { formats, t } from '../../../texts/keeperTexts.ts'
import type { FlapForm } from './boxForm.ts'
import type { LeverMode } from './boxPlan.ts'
import type { LampLook, Light } from './boxLook.ts'

/** The checks of the self-test, in the order of the lamps. */
export const CHECKS = ['DNS', 'DOCUMENT', 'CERTIFICATE', 'HTTP2', 'SIGNED_CALL', 'INTERNAL_PORT_CLOSED', 'SOURCE_ADDRESS', 'CLOCK', 'CAA_RECORD', 'WEB_APP_PRIVATE'] as const
export type Check = (typeof CHECKS)[number]

/** The words below the lamps. */
export function checkName(check: Check): string {
  switch (check) {
    case 'DNS': return t('keeper.box.check.dns')
    case 'DOCUMENT': return t('keeper.box.check.document')
    case 'CERTIFICATE': return t('keeper.box.check.certificate')
    case 'HTTP2': return t('keeper.box.check.http2')
    case 'SIGNED_CALL': return t('keeper.box.check.signed-call')
    case 'INTERNAL_PORT_CLOSED': return t('keeper.box.check.inner-doors')
    case 'SOURCE_ADDRESS': return t('keeper.box.check.callers')
    case 'CLOCK': return t('keeper.box.check.clock')
    case 'CAA_RECORD': return t('keeper.box.check.caa')
    case 'WEB_APP_PRIVATE': return t('keeper.box.check.web-app')
  }
}

/** The words beside the lever. */
export function modeName(mode: LeverMode): string {
  switch (mode) {
    case 'OFF': return t('keeper.box.mode.none')
    case 'ALLOWLIST': return t('keeper.box.mode.listed')
    case 'OPEN': return t('keeper.box.mode.all')
  }
}

/** What the mode means, before the second motion. */
export function modeText(mode: LeverMode, isListEmpty: boolean): string {
  switch (mode) {
    case 'OFF': return t('keeper.box.mode.none.text')
    case 'ALLOWLIST': return isListEmpty ? t('keeper.box.mode.listed.empty') : t('keeper.box.mode.listed.text')
    case 'OPEN': return t('keeper.box.mode.all.text')
  }
}

const OUTCOMES = ['OK', 'WARNING', 'FAILED', 'NOT_CHECKED', 'PRIVATE_ADDRESS'] as const
type Outcome = (typeof OUTCOMES)[number] | 'UNKNOWN'
/** A value of a newer server is unknown, and never a success. */
const outcomeOf = (outcome: string): Outcome => OUTCOMES.find((known) => known === outcome) ?? 'UNKNOWN'

/** The word on a flap, and its form for a reader who doesn't see the color of the lamp. */
export function flapOf(outcome: string): { word: string; form: FlapForm } {
  switch (outcomeOf(outcome)) {
    case 'OK': return { word: t('keeper.box.flap.good'), form: 'ROUND' }
    case 'WARNING': return { word: t('keeper.box.flap.look'), form: 'CORNER' }
    case 'FAILED': return { word: t('keeper.box.flap.fault'), form: 'SQUARE' }
    case 'NOT_CHECKED': return { word: t('keeper.box.flap.not-seen'), form: 'PAPER' }
    case 'PRIVATE_ADDRESS': return { word: t('keeper.box.flap.only-inside'), form: 'PAPER' }
    case 'UNKNOWN': return { word: t('keeper.box.flap.update'), form: 'PAPER' }
  }
}

/** Each word that a flap can have. */
export const flapWords = (): string[] => [...OUTCOMES, 'UNKNOWN'].map((outcome) => flapOf(outcome).word)

export const lookOfLamp = ({ light, outcome }: Pick<LampView, 'light' | 'outcome'>): LampLook => ({ light: light as Light, flap: outcome == null ? null : flapOf(outcome) })

/** What a reason means, and what to do. The meaning is in `SelfTestReason` of `shared/api`. `null` for a reason of a newer server */
export function reasonText(reason: string): string | null {
  switch (reason) {
    case 'NO_ADDRESS': return t('keeper.box.reason.no-address')
    case 'FORBIDDEN_ADDRESS': return t('keeper.box.reason.forbidden-address')
    case 'TOO_MANY_ADDRESSES': return t('keeper.box.reason.too-many-addresses')
    case 'NO_CONNECTION': return t('keeper.box.reason.no-connection')
    case 'TIMEOUT': return t('keeper.box.reason.timeout')
    case 'DNS_NOT_OK': return t('keeper.box.reason.dns-not-ok')
    case 'MODE_OFF': return t('keeper.box.reason.mode-off')
    case 'HTTP_STATUS': return t('keeper.box.reason.http-status')
    case 'DOCUMENT_NOT_VALID': return t('keeper.box.reason.document-not-valid')
    case 'OTHER_KEY': return t('keeper.box.reason.other-key')
    case 'OTHER_ENDPOINT': return t('keeper.box.reason.other-endpoint')
    case 'ENDPOINT_NOT_SIGNED': return t('keeper.box.reason.endpoint-not-signed')
    case 'CERTIFICATE_EXPIRED': return t('keeper.box.reason.certificate-expired')
    case 'CERTIFICATE_NOT_VALID': return t('keeper.box.reason.certificate-not-valid')
    case 'TLS_FAILED': return t('keeper.box.reason.tls-failed')
    case 'NO_HTTP2': return t('keeper.box.reason.no-http2')
    case 'WRONG_SERVICE': return t('keeper.box.reason.wrong-service')
    case 'ANSWER_NOT_SIGNED': return t('keeper.box.reason.answer-not-signed')
    case 'INTERNAL_INTERFACE_PUBLIC': return t('keeper.box.reason.internal-public')
    case 'PROXY_NOT_TRUSTED': return t('keeper.box.reason.proxy-not-trusted')
    case 'CLIENT_NOT_NAMED': return t('keeper.box.reason.client-not-named')
    case 'SHARED_SOURCE': return t('keeper.box.reason.shared-source')
    case 'SOURCE_LIMITS_OFF': return t('keeper.box.reason.source-limits-off')
    case 'CLOCK_SKEW': return t('keeper.box.reason.clock-skew')
    case 'NO_CAA_RECORD': return t('keeper.box.reason.no-caa')
    case 'CAA_WITHOUT_ACCOUNT': return t('keeper.box.reason.caa-without-account')
    case 'WEB_APP_PUBLIC': return t('keeper.box.reason.web-app-public')
    case 'REQUEST_REJECTED': return t('keeper.box.reason.request-rejected')
    default: return null
  }
}

/** One entry of the printed strip. */
export interface StripEntry {
  name: string
  flap: string
  text: string
}

const textOf = (outcome: string, reason: string | null): string =>
  outcomeOf(outcome) === 'PRIVATE_ADDRESS' ? t('keeper.box.reason.private-address')
    : outcomeOf(outcome) === 'UNKNOWN' ? t('keeper.box.reason.unknown')
      : reason === null ? t('keeper.box.reason.none') : (reasonText(reason) ?? t('keeper.box.reason.unknown'))

/** The entries of the strip: each lamp that isn't green, and each check that this app doesn't know. */
export function stripEntries(lamps: readonly Pick<LampView, 'check' | 'outcome' | 'reason'>[], unknown: readonly { outcome: string; reason?: string | null | undefined }[]): StripEntry[] {
  const entry = (name: string, outcome: string, reason: string | null | undefined): StripEntry => ({ name, flap: flapOf(outcome).word, text: textOf(outcome, reason ?? null) })
  return [
    ...lamps.flatMap(({ check, outcome, reason }) => (outcome == null || outcome === 'OK' ? [] : [entry(checkName(check as Check), outcome, reason)])),
    // Nobody knows what an unknown check means, so it can be good and still isn't a success here.
    ...unknown.map(({ outcome, reason }) => entry(t('keeper.box.check.unknown'), outcome === 'OK' ? 'UNKNOWN' : outcome, reason)),
  ]
}

/** The first line of the strip. In the mode "None", a lamp can be green, and still no library reaches this one. */
export function stripHead(mode: LeverMode | null): string {
  if (mode === null) return t('keeper.box.mode.unknown')
  return mode === 'OFF' ? t('keeper.box.strip.none') : t('keeper.box.strip.mode', { mode: modeName(mode) })
}

/** `9 good, 1 to look at` */
export function testStatus(lamps: readonly Pick<LampView, 'outcome'>[]): string {
  const good = lamps.filter(({ outcome }) => outcome === 'OK').length
  const number = formats().number
  return good === lamps.length ? t('keeper.box.status.good', { good: number(good) }) : t('keeper.box.status', { good: number(good), other: number(lamps.length - good) })
}

export const lampSpoken = ({ check, outcome }: Pick<LampView, 'check' | 'outcome'>): string =>
  t('keeper.box.lamp.spoken', { check: checkName(check as Check), state: outcome == null ? t('keeper.box.flap.none.spoken') : flapOf(outcome).word })

/** Why the test gave no results. */
export function testProblem({ kind }: Pick<AdministrationProblemView, 'kind'>): string {
  return kind === 'TOO_MANY_REQUESTS' ? t('keeper.box.test.rest') : t('keeper.box.test.failed')
}
/** Why the lever didn't move. */
export const leverProblem = ({ kind }: Pick<AdministrationProblemView, 'kind'>): string => (kind === 'UNCONFIRMED' ? t('keeper.box.lever.unconfirmed') : t('keeper.box.lever.failed'))

/** The place of the lever for a screen reader. */
export function leverSpoken(mode: LeverMode | null, offered: LeverMode | null): string {
  if (offered !== null) return t('keeper.box.lever.offered.spoken', { mode: modeName(offered) })
  return mode === null ? t('keeper.box.mode.unknown') : modeName(mode)
}

export const boxLabel = (): string => t('keeper.box')
export const boxSpoken = (): string => t('keeper.box.spoken')
export const leverLabel = (): string => t('keeper.box.lever.spoken')
export const testWord = (): string => t('keeper.box.test')
export const lampsLabel = (): string => t('keeper.box.lamps.spoken')
export const slowText = (): string => t('keeper.box.test.slow')
export const askingText = (): string => t('keeper.box.test.asking')
export const readStripWord = (): string => t('keeper.box.strip.read')
export const stripLabel = (): string => t('keeper.box.strip.spoken')
export const outsideText = (): string => t('keeper.box.strip.outside')
export const copyWord = (): string => t('keeper.envelope.copy')
export const copiedWord = (): string => t('keeper.envelope.copied')
export const selectText = (): string => t('keeper.box.strip.select')
export const putAwayWord = (): string => t('keeper.strip.put-back')
export const leverConfirm = (): string => t('keeper.box.lever.confirm')
export const leverBack = (): string => t('keeper.box.lever.back')
export const againWord = (): string => t('keeper.ledger.again')
export const noDomainText = (): string => t('keeper.box.no-domain')
export const failedText = (): string => t('keeper.box.failed')
export const slipLabel = (): string => t('keeper.box.slip.spoken')
