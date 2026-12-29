import { t } from '../../../texts/keeperTexts.ts'
import type { CabinetAction } from './cabinetAction.ts'

export const hookLabel = (hook: 'IN_USE' | 'COPY'): string => (hook === 'IN_USE' ? t('keeper.cabinet.in-use') : t('keeper.cabinet.copy'))
export const documentTitle = (): string => t('keeper.cabinet.document')
export const waitingTag = (): string => t('keeper.cabinet.waits')
export const cabinetLabel = (): string => t('keeper.cabinet')

/** The ID of a key in groups of four characters, so that two people can compare it by phone. */
export const inGroups = (id: string): string => id.match(/.{1,4}/g)?.join(' ') ?? id

export const keySpoken = (id: string): string => t('keeper.cabinet.key.spoken', { id: inGroups(id) })
export const copySpoken = (): string => t('keeper.cabinet.copy.spoken')
export const nextSpoken = (): string => t('keeper.cabinet.next.spoken')
export const documentSpoken = (): string => t('keeper.cabinet.document.spoken')
export const cabinetSlipLabel = (): string => t('keeper.cabinet.slip.spoken')
export const documentText = (): string => t('keeper.cabinet.document.text')
export const documentSelect = (): string => t('keeper.cabinet.document.select')

/** What hangs in the cabinet, for a screen reader. */
export function cabinetStatus({ id, hasCopy, nextId }: { id: string; hasCopy: boolean; nextId?: string | null | undefined }): string {
  if (nextId != null) return t('keeper.cabinet.waits.spoken', { id: inGroups(id) })
  return t('keeper.cabinet.status.spoken', { id: inGroups(id), copy: hasCopy ? 'there' : 'other' })
}

/** The words of the first motion of an action, and the word of the second one. */
export function actionWords(action: CabinetAction): { text: string; confirm: string } {
  switch (action) {
    case 'CONFIRM_COPY': return { text: t('keeper.cabinet.copy.text'), confirm: t('keeper.cabinet.copy.confirm') }
    case 'REPLACE': return { text: t('keeper.cabinet.new.text'), confirm: t('keeper.cabinet.new.confirm') }
    case 'FINISH_REPLACEMENT': return { text: t('keeper.cabinet.finish.text'), confirm: t('keeper.cabinet.finish.confirm') }
  }
}
export const refusedText = (): string => t('keeper.cabinet.refused')
export const leaveWord = (): string => t('keeper.cabinet.back')

/** Why an action changed nothing. A reason of a newer server gets the general words. */
export function cabinetProblem({ kind, reason }: { kind: string; reason?: string | null | undefined }): string {
  if (kind === 'UNCONFIRMED') return t('keeper.cabinet.problem.unconfirmed')
  switch (reason) {
    case 'KEY_CHANGED': return t('keeper.cabinet.problem.changed')
    case 'MODE_OFF': return t('keeper.cabinet.problem.mode-off')
    case 'DOCUMENT_NOT_LOADED': return t('keeper.cabinet.problem.not-loaded')
    case 'DOCUMENT_HAS_OTHER_KEY': return t('keeper.cabinet.problem.other-key')
    case 'KEY_FILE_WRONG': return t('keeper.cabinet.problem.key-file')
    case 'NO_ROTATION': return t('keeper.cabinet.problem.no-rotation')
    default: return t('keeper.cabinet.problem')
  }
}
