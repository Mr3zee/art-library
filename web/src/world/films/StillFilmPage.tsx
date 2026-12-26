import type { BookView, CrossedOutLineView } from 'art-library-client'
import type { Ref } from 'react'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import { Bookplate } from '../papers/Bookplate.tsx'
import { CardWordsContext, FILM_WORDS } from '../papers/cardKind.ts'
import { partAround } from '../papers/partAround.ts'
import { PrivateNote } from '../papers/PrivateNote.tsx'
import { StillLines } from '../papers/StillLines.tsx'
import type { PageHandle } from '../usePages.ts'
import { CARD, planCan } from './canPlan.ts'
import { CopyStamps, FilmHead } from './FilmHead.tsx'
import { FILM_PRINT } from './filmLabel.ts'
import { at, filmLayer } from './filmLayer.ts'
import { FILM_FOOT, filmNote, LABEL_PLACE } from './filmSheets.ts'
import { filmStatus } from './filmText.ts'
import { useStillPages } from './useStillPages.ts'
import '../page.css'
import './film.css'

interface StillFilmPageProps {
  ref: Ref<PageHandle>
  engine: Engine | null
  film: BookView
  privateNotes: string | null
  crossedOutNotes: readonly CrossedOutLineView[]
  hasScene: boolean
  screen: { width: number; height: number }
  pixelRatio: number
  isReading: boolean
  isClosing: boolean
  onClose: () => void
}

/** The papers of a film that lies in the crate (P-124). They get no view model, so no later change can bring a control in here. */
export function StillFilmPage({ ref, engine, film, privateNotes, crossedOutNotes, hasScene, screen, pixelRatio, isReading, isClosing, onClose }: StillFilmPageProps) {
  const status = filmStatus(film)
  const plan = planCan(screen.width, screen.height)
  const sheets = filmNote(plan)
  const {
    refs: { root, ink, card, list, label, note }, isNight, lines, folded, setFolded, openLine, isNoteOut, setIsNoteOut, noteState, setNoteState, long, toggle, isCovered,
  } = useStillPages({ ref, engine, item: film, hasScene, place: `${String(screen.width)} ${String(screen.height)}`, pixelRatio })
  const isUnderNote = noteState !== 'in' && sheets.open.left >= 0
  return (
    <CardWordsContext value={FILM_WORDS}>
      <div ref={root} className="page film-page" role="dialog" aria-label={t('film.crated.spoken', { title: film.title })} data-scale data-ready={isReading || !hasScene} data-night={isNight} data-plain={!hasScene} style={filmLayer(plan)}>
        <div className="page-text">
          <div ref={ink} className="page-ink" inert={isClosing}>
            <div
              ref={card}
              className="page-card film-card"
              tabIndex={0}
              role="group"
              aria-label={t('film.card.name.spoken')}
              inert={isUnderNote}
              style={{ ...at({ left: 0, top: 0, width: CARD.width, height: FILM_FOOT.top }), visibility: isUnderNote && hasScene && noteState === 'out' ? 'hidden' : undefined }}
            >
              <FilmHead film={film} hasLabel={hasScene}>{film.media.length > 0 && <CopyStamps media={film.media} onStamp={null} />}</FilmHead>
              {status && <p className="visually-hidden">{t('film.card.on-leader.spoken', { status })}</p>}
              <StillLines lines={lines} list={list} openLine={openLine} onToggle={toggle} folded={folded} onUnfold={() => { setFolded(new Set()) }} long={long} hasShortRating />
            </div>
          </div>
        </div>
        <Bookplate
          ref={label}
          engine={hasScene ? engine : null}
          item={film}
          print={FILM_PRINT}
          page={CARD}
          place={LABEL_PLACE}
          scale={plan.unit}
          pixelRatio={pixelRatio}
          isNight={isNight}
          isInert={isClosing || isUnderNote}
          isCovered={isCovered || isClosing}
          clipPath={hasScene && noteState !== 'in' ? partAround(sheets.open) : undefined}
        />
        <PrivateNote
          ref={note}
          engine={hasScene ? engine : null}
          view={{ notesDraft: isNoteOut && !isClosing ? { text: privateNotes ?? '', isSaving: false, problem: null, remaining: null } : null, privateNotes, crossedOutNotes }}
          model={null}
          onOpen={() => { setIsNoteOut(true) }}
          onFold={() => { setIsNoteOut(false) }}
          sheets={sheets}
          corner={sheets.folded.height}
          at={at}
          pixelRatio={pixelRatio}
          canOpen={(isReading || !hasScene) && !isClosing}
          isClosing={isClosing}
          isToolBusy={false}
          isRubberAway
          crossed={null}
          openKey={openLine}
          onToggle={toggle}
          isInert={isClosing}
          isCovered={isCovered}
          onState={setNoteState}
        />
        <button type="button" className="page-back" inert={isClosing} onClick={onClose}>
          {t('page.put-back')}
        </button>
      </div>
    </CardWordsContext>
  )
}
