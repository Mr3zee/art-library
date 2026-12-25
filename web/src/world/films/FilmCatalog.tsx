import type { RecordCardView, RecordCatalogView, RecordCatalogViewModel } from 'art-library-client'
import { useMemo, useState, type KeyboardEvent } from 'react'
import { playSound } from '../../sound/player.ts'
import { formats, say, t } from '../../texts/texts.ts'
import { lettersOf } from '../objects/drawerLetters.ts'
import type { CatalogCardsProps } from '../papers/CatalogCard.tsx'
import { DEPTH } from '../papers/catalogRect.ts'
import type { PrintLook } from '../papers/CoverPrint.tsx'
import { CardHead, FoundSide, SearchLine, ShelfSide, type CommonProps } from '../papers/FindSide.tsx'
import { GuideCards } from '../papers/GuideCards.tsx'
import { HandActions } from '../papers/HandActions.tsx'
import { HandLines, Picture, type LineForm } from '../papers/HandParts.tsx'
import { IndexCard } from '../papers/IndexCard.tsx'
import { ResultCards } from '../papers/ResultCards.tsx'
import { nextPage, pageText, stripsOf, useResultPage, type ResultPage } from '../papers/resultPages.ts'
import { POSTER } from './canForm.ts'
import { drawLabel } from './paintBand.ts'
import { SeasonLines } from './SeasonLines.tsx'
import './filmCatalog.css'

type Model = RecordCatalogViewModel
type FilmKind = 'FILM' | 'SERIES'

const KINDS: readonly FilmKind[] = ['FILM', 'SERIES']
/** The label on the lid, until the poster is there. */
const PRINT: PrintLook = { sizeOf: () => POSTER, paint: drawLabel }

const isSeries = (kind: string) => kind === 'SERIES'

/** The index cards of an open drawer in the room of the films: to find one of the own films and series, and to write or correct one by hand. */
export function FilmCatalog({ engine, catalog, state, view, model, shelves, place, count, onShow }: CatalogCardsProps<RecordCatalogView, Model>) {
  const { isCardOut, kind, isTurned, drawer } = catalog
  const isForNew = drawer === count - 1
  const common = { catalog, names: shelves.labels.map(({ shelfId, name }) => ({ id: shelfId, name })), letters: isForNew ? '' : lettersOf(drawer, count - 1) }
  const card = { engine, drawer, place, onEscape: () => { catalog.back(true) }, onGone: catalog.onCardGone }
  const { hand } = state
  const { manual } = view
  const isWriting = kind === 'hand'
  const both = useMemo(() => ({ view, state }), [view, state])
  const hasResults = isCardOut && !isWriting && !hand && state.cards.length > 0
  const [page, setPage] = useResultPage(state.cards)
  const here = isWriting && manual ? manual.kind : view.kind
  const tabs = KINDS.map((each) => ({
    name: t(isSeries(each) ? 'films.tab.series' : 'films.tab.film'),
    isHere: !hand && here === each,
    // A film that is in the room stays a film.
    isOff: isWriting && !!manual?.recordId && here !== each,
    onTurn: () => {
      if (hand) {
        model.putAway()
        model.chooseKind(each)
        catalog.turnTo(isForNew ? 'hand' : 'find')
      } else if (isWriting) {
        catalog.turn(false)
        model.chooseCardKind(each)
      } else model.chooseKind(each)
    },
  }))
  return (
    <>
      <GuideCards engine={engine} drawer={drawer} isOpen={isCardOut} place={place} tabs={tabs} rise={hasResults ? stripsOf(state.cards) : 0} />
      <ResultCards
        engine={engine}
        isOpen={hasResults}
        label={t(isSeries(view.kind) ? 'films.catalog.series' : 'films.catalog.films')}
        catalog={state}
        model={model}
        place={place}
        drawer={drawer}
        page={page}
      />
      <IndexCard {...card} view={both} isOut={isCardOut && !isWriting} face={!hand ? 'find' : isTurned ? 'shelves' : `found ${hand.book.itemId}`} z={DEPTH.find}>
        {(shown, face) => {
          const found = shown.state.hand
          if (!found || face === 'find') return <FindFilm {...common} view={shown.view} model={model} page={page} onPage={setPage} />
          const isOne = isSeries(found.book.kind)
          return face === 'shelves' ? (
            <ShelfSide
              {...common}
              title={t('catalog.which-shelf')}
              label={t('catalog.shelves.spoken')}
              leaveText={t(isOne ? 'films.catalog.back.series' : 'films.catalog.back.film')}
              onChoose={(id) => { catalog.place(id) }}
            />
          ) : (
            <FoundSide
              {...common}
              hand={found}
              title={found.owned ? t(isOne ? 'films.catalog.own.series' : 'films.catalog.own.film') : t(isOne ? 'films.catalog.new.series' : 'films.catalog.new.film')}
              look={PRINT}
              places={{ cart: t('films.to-cart'), shelf: t('films.to-shelf') }}
              onShow={onShow}
              onCorrect={catalog.correct}
            />
          )
        }}
      </IndexCard>
      <IndexCard {...card} view={view} isOut={isCardOut && isWriting} face={`${here} ${isTurned ? 'back' : 'front'}`} z={DEPTH.hand}>
        {(shown, face) => shown.manual && <HandFilm {...common} model={model} card={shown.manual} canTryAgain={shown.canTryAgain} isBack={face.endsWith('back')} />}
      </IndexCard>
    </>
  )
}

interface FindFilmProps extends CommonProps {
  view: RecordCatalogView
  model: Model
  page: ResultPage
  onPage: (page: ResultPage) => void
}

/** The card on which the reader looks for one of their own films or series. */
function FindFilm({ catalog, model, letters, view, page, onPage }: FindFilmProps) {
  /** The pen left the line. Before that, a wrong text can be only unfinished. */
  const [isDone, setIsDone] = useState(false)
  const { textProblem, problem, isBusy, cards, sourceNote, text } = view
  const isOne = isSeries(view.kind)
  const isRefused = !!problem || (isDone && !!textProblem)
  const usual = () => {
    if (letters === '' || text) return t(isOne ? 'films.catalog.search.series' : 'films.catalog.search.film')
    if (cards.length === 0) return t(isOne ? 'films.catalog.none.series' : 'films.catalog.none.film')
    return t(isOne ? 'films.catalog.count.series' : 'films.catalog.count.film', { count: cards.length })
  }
  const note = say(problem?.message) ?? (isBusy ? t('films.catalog.looking') : (say(textProblem) ?? say(sourceNote) ?? usual()))
  const more = pageText(page)
  return (
    <>
      <CardHead letters={letters}>{t(isOne ? 'films.catalog.series' : 'films.catalog.films')}</CardHead>
      <SearchLine
        label={t(isOne ? 'films.catalog.title.series' : 'films.catalog.title.film')}
        noteId="catalog-note"
        text={text}
        isRefused={isRefused}
        onType={(next) => { model.type(next) }}
        onSubmit={() => { model.submit() }}
        onDone={setIsDone}
      />
      <p id="catalog-note" className="card-note" aria-live="polite" data-problem={isRefused}>
        {note}
      </p>
      {cards.length > 0 && more !== null && (
        <button type="button" className="paper-word" onClick={() => { playSound('paper'); onPage(nextPage(page)) }}>
          {more}
        </button>
      )}
      {problem && problem.kind !== 'NOT_FOUND' && (
        <button type="button" className="paper-word" onClick={() => { model.submit() }}>
          {t('catalog.look-again')}
        </button>
      )}
      <button type="button" className="paper-word" onClick={() => { catalog.turnTo('hand') }}>
        {t('catalog.by-hand')}
      </button>
    </>
  )
}

/** The lines on the first side, in the order of the card. A picture is beside them. */
const linesOf = (kind: string): Record<string, LineForm> => ({
  TITLE: { name: t('films.card.title'), columns: '1 / 10' },
  PEOPLE: { name: t(isSeries(kind) ? 'films.card.creators' : 'films.card.directors'), columns: '1 / 10', hint: t('films.card.names.hint') },
  ORIGINAL_TITLE: { name: t('films.card.original'), columns: '1 / 10', spoken: t('films.card.original.spoken') },
  YEAR: { name: t('films.card.year'), columns: '1 / 5', isNumber: true },
  ...(isSeries(kind) ? {} : { RUNTIME: { name: t('films.card.minutes'), columns: '5 / 10', isNumber: true } }),
})

interface HandFilmProps extends CommonProps {
  model: Model
  card: RecordCardView
  /** The slip says why the card isn't saved. */
  canTryAgain: boolean
  isBack: boolean
}

/** The card of a film or of a series that the reader writes or corrects by hand. The seasons are on its other side. */
function HandFilm({ catalog, model, letters, card, canTryAgain, isBack }: HandFilmProps) {
  const [active, setActive] = useState<string | null>(null)
  const { kind, fields, seasons, isSaving, recordId } = card
  const isOne = isSeries(kind)
  const forms = linesOf(kind)
  const lines = Object.entries(forms).flatMap(([field, form]) => {
    const value = fields.find((each) => each.field === field)
    return value ? [{ ...form, field, text: value.text, problem: say(value.problem) }] : []
  })
  const focused = lines.find(({ field }) => field === active)
  const wrong = focused?.problem ? focused : lines.find(({ problem }) => !!problem)
  const wrongSeason = seasons.flatMap(({ fields: values }) => values.flatMap(({ problem }) => problem ? [t('films.season.problem', { number: values[0]?.text ?? '', problem: say(problem) })] : [])).at(0)
  const ofLine = wrong ? (wrong === focused ? wrong.problem : t('films.card.problem', { line: wrong.name, problem: wrong.problem ?? '' })) : null
  const problem = (isBack ? (wrongSeason ?? ofLine) : (ofLine ?? wrongSeason)) ?? (canTryAgain ? null : say(card.problem?.message)) ?? say(card.coverProblem)
  const save = () => {
    playSound('pen')
    model.saveManual()
    const refused = model.getSnapshot().manual
    if (!refused || !isOne) return
    // The reason is beside its line.
    const isWrongInFront = refused.fields.some((field) => !!field.problem)
    const isWrongBehind = refused.seasons.some((season) => season.fields.some((field) => !!field.problem))
    if (isBack ? !isWrongBehind && isWrongInFront : !isWrongInFront && isWrongBehind) catalog.turn(!isBack)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.defaultPrevented || event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return
    event.preventDefault()
    save()
  }
  const people = card.people.length > 1 && active === 'PEOPLE' ? `= ${formats().list(card.people)}` : null
  const hint = () => people ?? (focused && !focused.text.trim() ? focused.hint : null) ?? t(isBack ? 'films.season.hint' : 'films.card.hint')
  const title = () => {
    if (isBack) return t('films.season.title')
    if (recordId) return t(isOne ? 'films.card.correct.series' : 'films.card.correct.film')
    return t(isOne ? 'films.card.new.series' : 'films.card.new.film')
  }
  return (
    <>
      <CardHead letters={letters}>{title()}</CardHead>
      {isBack ? (
        <SeasonLines seasons={seasons} model={model} isSaving={isSaving} noteId="hand-note" onKeyDown={onKeyDown} />
      ) : (
        <div className="catalog-fields" onKeyDown={onKeyDown}>
          <HandLines
            lines={lines}
            isSaving={isSaving}
            noteId="hand-note"
            onType={(field, text) => { model.typeField(field, text) }}
            onActive={setActive}
            onFinish={(field) => { model.finishField(field) }}
          >
            {isOne && (
              <button type="button" className="paper-word film-seasons-word" onClick={() => { catalog.turn(true) }}>
                {seasons.length === 0 ? t('films.season.none') : t('films.season.count', { count: seasons.length })}
              </button>
            )}
            <Picture
              cover={{ state: card.coverState, coverUrl: card.coverUrl, canRetry: card.canRetryCover }}
              isSaving={isSaving}
              words={{ add: t('films.picture.add.spoken'), there: t('films.picture.there.spoken') }}
              onGlue={(content, type) => { model.addCover(content, type) }}
              onRetry={() => { model.retryCover() }}
              onRemove={() => { model.removeCover() }}
            />
          </HandLines>
        </div>
      )}
      <p id="hand-note" className="card-note" data-lines={isBack ? 1 : 2} data-problem={!!problem} aria-live="polite">
        {problem ?? (isSaving ? t('catalog.saving') : hint())}
      </p>
      <HandActions
        isSaving={isSaving}
        isCorrection={!!recordId}
        saveLabel={recordId ? t('catalog.correct.save.spoken') : t(isOne ? 'films.card.save.series' : 'films.card.save.film')}
        {...(isOne ? { onTurn: () => { catalog.turn(!isBack) } } : {})}
        onSave={save}
        onCancel={() => { model.cancelManual() }}
      />
    </>
  )
}
