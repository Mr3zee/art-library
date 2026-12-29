import type { ReaderStripView } from 'art-library-client'
import { useEffect, useMemo, useState } from 'react'
import { useLatest } from '../../../useLatest.ts'

/** The clocks of the computer and of the server are a little different, so the question comes so much after the end of a link, in milliseconds. */
const LATE = 1000
/** When the server still has the link then, one more question follows after this time. */
const AGAIN = 60_000

type Reader = Pick<ReaderStripView, 'id' | 'state' | 'linkExpiresAtMillis'>

/**
 * The readers whose links ended while the administrator had the ledger open, each with the end of the link.
 *
 * @param due the ends of the links whose time is over by the clock of the computer
 */
export const oldLinks = (readers: readonly Reader[], due: ReadonlyMap<string, number>): ReadonlyMap<string, number> =>
  new Map(readers.flatMap(({ id, state, linkExpiresAtMillis }) => {
    const end = due.get(id)
    return end !== undefined && state === 'ACTIVE' && linkExpiresAtMillis == null ? [[id, end] as const] : []
  }))

/**
 * Asks the server again when a link for a new password ends. The clock of the computer can be wrong, so only the answer of the server says that a link is
 * too old. One timer waits for the next end, and nothing counts the time down.
 *
 * @param isSeen the pages are open
 */
export function useOldLinks(readers: readonly ReaderStripView[], isSeen: boolean, refresh: () => void): ReadonlyMap<string, number> {
  const [due, setDue] = useState<ReadonlyMap<string, number>>(new Map())
  // A new link has a time of its own.
  const isReplaced = ({ id, linkExpiresAtMillis }: Reader) => linkExpiresAtMillis != null && due.has(id) && due.get(id) !== linkExpiresAtMillis
  if (readers.some(isReplaced)) setDue(new Map([...due].filter(([id]) => !readers.some((reader) => reader.id === id && isReplaced(reader)))))
  const waiting = readers.flatMap(({ id, linkExpiresAtMillis }) => (linkExpiresAtMillis != null && !due.has(id) ? [linkExpiresAtMillis] : []))
  const next = waiting.length === 0 ? null : Math.min(...waiting)
  const isStillThere = readers.some(({ id, linkExpiresAtMillis }) => linkExpiresAtMillis != null && due.has(id))
  const latest = useLatest({
    end: () => {
      const now = Date.now()
      const ended = readers.flatMap(({ id, linkExpiresAtMillis }) => (linkExpiresAtMillis != null && linkExpiresAtMillis + LATE <= now ? [[id, linkExpiresAtMillis] as const] : []))
      setDue(new Map([...due, ...ended]))
      refresh()
    },
    refresh,
  })
  useEffect(() => {
    if (!isSeen || next === null) return
    let timer = 0
    const wait = () => {
      window.clearTimeout(timer)
      const left = next + LATE - Date.now()
      timer = window.setTimeout(() => { if (Date.now() >= next + LATE) latest.end(); else wait() }, Math.max(0, left))
    }
    wait()
    // The timer of a computer that slept is late.
    document.addEventListener('visibilitychange', wait)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', wait)
    }
  }, [isSeen, next, latest])
  useEffect(() => {
    if (!isSeen || !isStillThere) return
    const timer = window.setTimeout(latest.refresh, AGAIN)
    return () => { window.clearTimeout(timer) }
  }, [isSeen, isStillThere, latest])
  return useMemo(() => oldLinks(readers, due), [readers, due])
}
