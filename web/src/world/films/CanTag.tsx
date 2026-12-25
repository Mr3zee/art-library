import type { BookView } from 'art-library-client'
import { useEffect, useRef } from 'react'
import { t } from '../../texts/texts.ts'
import '../page.css'
import './can.css'
import { handPlace } from './tagForm.ts'

interface CanTagProps {
  film: BookView
  /** The name for a screen reader. */
  label: string
  /** The 3D scene has the paper tag with the words. Without it, this element shows them. */
  hasScene: boolean
  screen: { width: number; height: number }
  isClosing: boolean
  onClose: () => void
}

/**
 * The film can in front of the reader, for the keyboard and for screen readers. The words are on the paper tag of the 3D scene, see `PulledCan`. The
 * pages with the notes come when the can opens.
 */
export function CanTag({ film, label, hasScene, screen, isClosing, onClose }: CanTagProps) {
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    back.current?.focus({ preventScroll: true })
    // The button is the only stop, so the focus stays here.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      back.current?.focus({ preventScroll: true })
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])
  const { scale, middle } = handPlace(film.heightMm, screen.width, screen.height)
  const size = film.heightMm * scale
  return (
    <div className="can-tag" role="dialog" aria-label={label} data-plain={!hasScene} style={hasScene ? { left: (screen.width - size) / 2, top: middle - size / 2, width: size, height: size } : {}}>
      <p className={hasScene ? 'visually-hidden' : ''} dir="auto">{film.year === null || film.year === undefined ? film.title : t('film.title-year.spoken', { title: film.title, year: String(film.year) })}</p>
      <button ref={back} type="button" className="page-back" inert={isClosing} onClick={onClose}>
        {t('page.put-back')}
      </button>
    </div>
  )
}
