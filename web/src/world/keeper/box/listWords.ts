import type { AdministrationProblemView, KnownInstanceView, RuleView } from 'art-library-client'
import { formats, t, writeDate } from '../../../texts/keeperTexts.ts'
import type { Steps } from './openSteps.ts'

export type ListName = 'BLOCK' | 'ALLOW'
export const LISTS: readonly ListName[] = ['BLOCK', 'ALLOW']

export const rulesLabel = (): string => t('keeper.box.rules')
export const knownLabel = (): string => t('keeper.box.known')
export const knownHint = (): string => t('keeper.box.known.hint')
export const noKnownText = (): string => t('keeper.box.known.none')
export const blockWord = (): string => t('keeper.box.known.block')
export const blockedWord = (): string => t('keeper.box.rules.blocked')
export const blockSpoken = (domain: string): string => t('keeper.box.known.block.spoken', { domain })
export const writeWord = (): string => t('keeper.box.rules.write')
export const formHint = (): string => t('keeper.box.rules.form')
export const strikeSpoken = (domain: string): string => t('keeper.box.rules.strike.spoken', { domain })
export const knownTongue = (): string => t('keeper.box.known.tongue')

export const listName = (list: ListName): string => (list === 'BLOCK' ? blockedWord() : t('keeper.box.rules.allowed'))
/** What an entry of the list does. */
export const listText = (list: ListName): string => (list === 'BLOCK' ? t('keeper.box.rules.blocked.text') : t('keeper.box.rules.allowed.text'))
export const listField = (list: ListName): string => (list === 'BLOCK' ? t('keeper.box.rules.blocked.field') : t('keeper.box.rules.allowed.field'))

/** Why a list didn't change. */
export function listProblem({ kind, code, reason }: Pick<AdministrationProblemView, 'kind' | 'code' | 'reason'>): string {
  if (reason === 'OWN_DOMAIN') return t('keeper.box.rules.own')
  if (reason === 'RULES_FULL') return t('keeper.box.rules.full')
  if (code === 'BAD_REQUEST') return t('keeper.box.rules.wrong')
  return kind === 'UNCONFIRMED' ? t('keeper.box.rules.unconfirmed') : t('keeper.box.rules.failed')
}

/** The server knows domains only in small letters and without spaces. */
export const patternOf = (text: string): string => text.trim().toLowerCase()

/** An entry `*.b.example` is for this domain and all names under it. */
export const isInList = (domain: string, rules: readonly Pick<RuleView, 'pattern'>[]): boolean =>
  rules.some(({ pattern }) => (pattern.startsWith('*.') ? domain === pattern.slice(2) || domain.endsWith(pattern.slice(1)) : domain === pattern))

export function reachabilityWord(reachability: string): string {
  switch (reachability) {
    case 'REACHABLE': return t('keeper.box.known.answers')
    case 'NOT_REACHABLE': return t('keeper.box.known.silent')
    default: return t('keeper.box.known.unknown')
  }
}

function errorText(error: string): string {
  switch (error) {
    case 'NO_CONNECTION': return t('keeper.box.known.error.no-connection')
    case 'NO_DOCUMENT': return t('keeper.box.known.error.no-document')
    case 'NO_VALID_SIGNATURE': return t('keeper.box.known.error.signature')
    case 'CLOCK_SKEW': return t('keeper.box.known.error.clock')
    case 'NOT_ALLOWED': return t('keeper.box.known.error.not-allowed')
    case 'INCOMPATIBLE': return t('keeper.box.known.error.incompatible')
    default: return t('keeper.box.known.error.unknown')
  }
}

/** The lines below the name of a known library. */
export function knownTexts({ error, errorDay, hasNewLock }: Pick<KnownInstanceView, 'error' | 'errorDay' | 'hasNewLock'>): string[] {
  const text = error == null ? [] : [errorDay == null ? errorText(error) : t('keeper.box.known.error', { day: writeDate(errorDay, 'short'), error: errorText(error) })]
  return hasNewLock ? [...text, t('keeper.box.known.new-lock')] : text
}

/** The steps for a new domain, in their order. */
export function stepLines({ hasKeyCopy, isTested, isOpen, isTestedAgain }: Steps): { text: string; isDone: boolean }[] {
  return [
    { text: t('keeper.box.steps.copy'), isDone: hasKeyCopy },
    { text: t('keeper.box.steps.test'), isDone: isTested },
    { text: t('keeper.box.steps.lever'), isDone: isOpen },
    { text: t('keeper.box.steps.again'), isDone: isTestedAgain },
  ]
}

/** `2 of 4 steps` */
export function stepsStatus(steps: Steps): string {
  const lines = stepLines(steps)
  const number = formats().number
  return t('keeper.box.steps.status', { done: number(lines.filter(({ isDone }) => isDone).length), all: number(lines.length) })
}
export const stepsTitle = (): string => t('keeper.box.steps')
export const stepsNote = (): string => t('keeper.box.steps.note')
export const doneSpoken = (step: string): string => t('keeper.box.steps.done.spoken', { step })
