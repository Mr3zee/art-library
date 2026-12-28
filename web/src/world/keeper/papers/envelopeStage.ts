/**
 * Where an envelope is on its way.
 *
 * - A blank one: `coming` out of the rack, `opening`, `open` with its sheet, `folding`, and then `sealing` when a link is on the sheet.
 * - One with an open link: `coming` from behind the strip of its reader, `asking` with a first tear, and `tearing`.
 * - `leaving`: a blank one goes back to the rack, and a sealed one goes behind the strip.
 */
export type EnvelopeStage = 'coming' | 'opening' | 'open' | 'folding' | 'sealing' | 'asking' | 'tearing' | 'leaving'

/** What the envelope needs from `PasswordLinkViewModel`. It has no link: that is only on the sheet. */
export interface EnvelopeFacts {
  /** What the envelope is for. It stays the same until the envelope is gone. */
  action: 'WRITE' | 'CANCEL'
  /** The first motion still waits for the second one, or the second one runs. */
  isAsked: boolean
  isBusy: boolean
  /** A sheet with a link is open. */
  hasSheet: boolean
  /** The administrator wrote a link in this envelope. */
  isWritten: boolean
  /** The server has an open link for the reader. */
  hasLink: boolean
}

/** The stage after the facts changed. A motion always goes to its end first, so only a still envelope follows them. */
export function follow(stage: EnvelopeStage, { action, isAsked, isBusy, hasSheet, hasLink }: EnvelopeFacts): EnvelopeStage {
  if (isBusy) return stage
  if (stage === 'open' && !isAsked && !hasSheet) return 'folding'
  if (stage !== 'asking') return stage
  // The link is also gone when somebody used it, or when its hour is over.
  if (action === 'CANCEL' && !hasLink) return 'tearing'
  return isAsked ? stage : 'leaving'
}

/** The stage after the motion of this one ended, or `null` when the envelope is gone. */
export function after(stage: EnvelopeStage, { action, isWritten }: EnvelopeFacts): EnvelopeStage | null {
  switch (stage) {
    case 'coming': return action === 'WRITE' ? 'opening' : 'asking'
    case 'opening': return 'open'
    case 'folding': return isWritten ? 'sealing' : 'leaving'
    case 'sealing': return 'leaving'
    case 'tearing':
    case 'leaving': return null
    case 'open':
    case 'asking': return stage
  }
}
