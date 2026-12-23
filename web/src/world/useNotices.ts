import type { BookcaseView, createBookcaseViewModel } from 'art-library-client'
import { useEffect } from 'react'
import { tokens } from '../design/design.ts'
import { playSound } from '../sound/player.ts'
import type { Engine } from './Engine.ts'

/** The messages of the cart: they go away after some time, and the cart pushes a refused book back. */
export function useNotices(engine: Engine | null, view: BookcaseView, model: ReturnType<typeof createBookcaseViewModel>) {
  const isCartNotice = view.notice?.isFromCart === true
  useEffect(() => {
    if (!isCartNotice) return
    const timer = setTimeout(() => {
      model.dismissNotice()
    }, tokens['motion.sign'])
    return () => {
      clearTimeout(timer)
    }
  }, [isCartNotice, model])
  const { isRefused } = view
  useEffect(() => {
    if (!isRefused) return
    playSound('refusal')
    engine?.field.refuse()
  }, [engine, isRefused])
}
