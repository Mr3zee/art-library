import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'

interface HandActionsProps {
  isSaving: boolean
  /** The card corrects an item in the room. */
  isCorrection: boolean
  saveLabel: string
  onSave: () => void
  /** The card has another side. */
  onTurn?: () => void
  onCancel: () => void
}

/** The last line of a card by hand. */
export function HandActions({ isSaving, isCorrection, saveLabel, onSave, onTurn, onCancel }: HandActionsProps) {
  return (
    <div className="card-row">
      <button type="button" className="paper-word" aria-label={saveLabel} aria-disabled={isSaving} onClick={onSave}>
        {t('catalog.save')}
      </button>
      {onTurn && (
        <button type="button" className="paper-word" onClick={onTurn}>
          {t('catalog.turn')}
        </button>
      )}
      <button
        type="button"
        className="paper-word"
        data-quiet
        aria-label={t(isCorrection ? 'catalog.correct.leave.spoken' : 'catalog.tear.spoken')}
        aria-disabled={isSaving}
        onClick={() => {
          playSound('paper')
          onCancel()
        }}
      >
        {t(isCorrection ? 'catalog.correct.leave' : 'catalog.tear')}
      </button>
    </div>
  )
}
