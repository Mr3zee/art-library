import { useEffect, useRef } from 'react'
import { t } from '../texts/texts.ts'
import { useLatest } from '../useLatest.ts'
import type { CardState, CardWords } from './papers/cardKind.ts'
import { describeWriting, linesOfCard, linesOfNote, type Writing } from './papers/writing.ts'
import { dateText } from './books/text.ts'

/** Tells a user with a screen reader what changed in the open item. A problem has its own text. */
export function useItemNews(card: CardState | null, words: CardWords, announce: (text: string) => void) {
  const last = useRef(card)
  const latest = useLatest({ announce })
  useEffect(() => {
    const before = last.current
    last.current = card
    const text = before && card && newsOf(before, card, words)
    if (text) latest.announce(text)
  }, [card, words, latest])
}

/** What a screen reader says, or `null` when nothing changed for the reader. */
export function newsOf(before: CardState, now: CardState, words: CardWords): string | null {
  const { item, entry, notesDraft, privateNotes, hasProblem } = now
  const old = before.item
  if (now.rubbingId && now.rubbingId !== before.rubbingId) return t('card.crossed.news.first-press.spoken')
  if (old.itemId !== item.itemId || before.season !== now.season || hasProblem) return null
  if (before.entry?.isSaving && !entry) {
    if (before.entry.isOpinion) return item.opinion ? words.news.opinion() : null
    const { lineId, understoodDate } = before.entry
    const read = item.reads.find(({ id }) => id === lineId) ?? item.reads.find(({ id }) => !old.reads.some((each) => each.id === id && !each.isSaving))
    return words.news.line(read?.date ? dateText(read.date) : read ? null : understoodDate)
  }
  if (before.notesDraft?.isSaving && !notesDraft && privateNotes) return words.news.note()
  const crossed = newsOfLines(before, now, words)
  if (crossed) return crossed
  const status = words.statusOf(item)
  if (status !== words.statusOf(old)) return words.news.status(status)
  return words.news.other(old, item)
}

/** What happened to the crossed-out lines. The ID of a line changes when the user crosses it out, so the texts are compared. */
function newsOfLines(before: CardState, now: CardState, words: CardWords): string | null {
  const [old, lines] = [linesOf(before), linesOf(now)]
  const fresh = lines.filter(({ isCrossed, content }) => isCrossed && count(lines, content, true) > count(old, content, true))[0]
  if (fresh) {
    return count(old, fresh.content, false) > count(lines, fresh.content, false)
      ? t('card.crossed.news.crossed.spoken', { line: describeWriting(fresh, words) })
      : t('card.crossed.news.other-device.spoken', { line: describeWriting(fresh, words) })
  }
  const gone = old.filter(({ isCrossed, content }) => isCrossed && count(lines, content, true) < count(old, content, true))[0]
  if (!gone) return null
  return count(lines, gone.content, false) > count(old, gone.content, false) ? t('card.crossed.news.again.spoken', { line: describeWriting(gone, words) }) : t('card.crossed.news.rubbed-out.spoken')
}

const linesOf = ({ item, privateNotes, crossedOutNotes }: CardState): Writing[] => [...linesOfCard(item, false), ...linesOfNote(privateNotes, crossedOutNotes)]
const count = (lines: readonly Writing[], content: string, isCrossed: boolean) => lines.filter((line) => line.isCrossed === isCrossed && line.content === content).length
