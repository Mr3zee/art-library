import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useLateScript } from '../lateScript.ts'
import type { BookPagesProps } from './BookPages.tsx'
import { planBook } from './bookPlan.ts'
import { bookScript } from './bookScript.ts'

/** The address book that is out of its rack. Its pages have their own script, and the book waits for it in front of the reader. */
export function OpenBook(props: BookPagesProps) {
  const script = useLateScript(bookScript)
  const [wasReady] = useState(script.phase === 'ready')
  const [isWaiting, setIsWaiting] = useState(false)
  // The pages are a lot of work, so they don't come while the book is on its way.
  if (script.phase === 'ready' && (wasReady || isWaiting || !props.engine)) return <script.module.BookPages {...props} />
  return <ShutBook {...props} onWait={() => { setIsWaiting(true) }} />
}

/** The way of the book without its pages. The cover stays shut. */
function ShutBook({ engine, book, screen, onWait }: BookPagesProps & { onWait: () => void }) {
  const body = engine?.objects.addressBook
  const { isOpen, onHome } = book
  const plan = useMemo(() => planBook(screen.width, screen.height), [screen.width, screen.height])
  useLayoutEffect(() => {
    body?.setPlan(plan)
  }, [body, plan])
  useLayoutEffect(() => body?.listen({ onPlace: () => undefined, onOpen: () => undefined, onHome, onWait }))
  useEffect(() => {
    if (isOpen) body?.open()
    else body?.close()
  }, [body, isOpen])
  return null
}
