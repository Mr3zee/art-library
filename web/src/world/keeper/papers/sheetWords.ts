import type { WrittenLinkView } from 'art-library-client'

/** What a sheet says without its link, so the app can forget the link before the sheet is in its envelope. */
export interface SheetWords {
  /** Where the link leads, and its last letters. */
  short: string
  expiresAtMillis: number
  isCopied: boolean
  isCloseRefused: boolean
}

/** @returns `words` when nothing changed */
export function sheetWordsOf({ link, expiresAtMillis, isCopied, isCloseRefused }: Pick<WrittenLinkView, 'link' | 'expiresAtMillis' | 'isCopied' | 'isCloseRefused'>, words: SheetWords | null): SheetWords {
  const next = { short: `${link.replace(/^https?:\/\//, '').replace(/[/?#].*$/s, '')}/\u2026${link.slice(-4)}`, expiresAtMillis, isCopied, isCloseRefused }
  const isSame = words !== null && words.short === next.short && words.expiresAtMillis === expiresAtMillis && words.isCopied === isCopied && words.isCloseRefused === isCloseRefused
  return isSame ? words : next
}
