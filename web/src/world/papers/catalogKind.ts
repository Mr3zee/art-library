import type { BookView, CardCatalogView, CardCatalogViewModel, IsbnListView, RecordCatalogView, RecordCatalogViewModel } from 'art-library-client'
import { formats, say, t } from '../../texts/texts.ts'
import type { LetterRange } from '../objects/drawerLetters.ts'

/** A card behind the first one: something that the search found, or something in the drawer. */
export interface FoundCard {
  title: string
  /** The people, the year, and the place in the room. */
  facts: string
  /** Two searches with the same IDs have the same cards. */
  id: string
}

/** What came out of the drawer. */
export interface CatalogHand {
  /** The item as the room will show it. */
  book: BookView
  /** The room has it already. */
  owned: { itemId: string; text: string } | null
  isPlacing: boolean
  /** The reason why it isn't in the room, when the reader must choose something else. */
  problem: string | null
  facts: string
  /** The reader wrote the record of this item, so they can correct it here. */
  canCorrect: boolean
}

/** A failure that the slip of paper shows. */
export interface CatalogProblem {
  text: string
  canTryAgain: boolean
}

/**
 * The state of the card catalog of a room. The view models of the books and of the other kinds differ in their names, and a book has texts where the
 * other kinds have messages of the catalog. The drawers, the cards that stand in them, and the way of a new item read only this form.
 */
export interface CatalogState {
  text: string
  isBusy: boolean
  cards: readonly FoundCard[]
  /** The reader has an unfinished card by hand. */
  hasManual: boolean
  /** The item in the room that this card corrects, or `null`. */
  correctedId: string | null
  hand: CatalogHand | null
  /** The number is different for each new item. */
  lastPlaced: { itemId: string; number: number } | null
  list: IsbnListView | null
  listText: string
  /** A failure for the slip. The card shows the other ones. */
  problem: CatalogProblem | null
}

/** What the drawers and the common cards do with a catalog. */
export interface CatalogModel extends Pick<CardCatalogViewModel, 'type' | 'choose' | 'putAway' | 'placeOnShelf' | 'placeOnCart' | 'writeByHand' | 'forgetList' | 'addList'> {
  subscribe: (onChange: () => void) => () => void
  /** The newest value, also before the next render. */
  lastPlaced: () => CatalogState['lastPlaced']
  /** Opens the filled card of an item in the room. */
  correct: (itemId: string) => void
  /** The reader looks through the drawer with these letters. `null`: the drawer has none, or it is closed. */
  look: (letters: LetterRange | null) => void
  tryAgain: () => void
  dismissProblem: () => void
}

const factsOf = (parts: readonly (string | number | null | undefined)[], separator: string) => parts.filter((part) => !!part).join(separator)

export function catalogOfBooks({ text, isBusy, cards, manual, inHand, lastPlaced, list, listText }: CardCatalogView): CatalogState {
  return {
    text,
    isBusy,
    cards: cards.map((each) => ({ title: each.title, facts: factsOf([each.authors.join(', '), each.publishYear, each.owned?.text], ' · '), id: each.isbn13 ?? '' })),
    hasManual: !!manual,
    correctedId: manual?.itemId ?? null,
    hand: inHand ? {
      book: inHand.book,
      owned: inHand.owned ?? null,
      isPlacing: inHand.isPlacing,
      problem: inHand.problem?.text ?? null,
      facts: factsOf([inHand.book.publisher, inHand.book.publishDate?.slice(0, 4), inHand.book.pageCount ? t('book.pages', { count: inHand.book.pageCount }) : null], ', '),
      canCorrect: false,
    } : null,
    lastPlaced: lastPlaced ?? null,
    list: list ?? null,
    listText,
    problem: null,
  }
}

const nothing = () => undefined

/** The card of the books shows all problems itself, and its drawers have no letters of their own. */
export const modelOfBooks = (model: CardCatalogViewModel): CatalogModel => ({
  subscribe: (onChange) => model.subscribe(onChange),
  lastPlaced: () => model.getSnapshot().lastPlaced ?? null,
  type: (text) => { model.type(text) },
  choose: (index) => { model.choose(index) },
  putAway: () => { model.putAway() },
  placeOnShelf: (id) => { model.placeOnShelf(id) },
  placeOnCart: () => { model.placeOnCart() },
  writeByHand: () => { model.writeByHand() },
  forgetList: () => { model.forgetList() },
  addList: (text, rowId) => { model.addList(text, rowId) },
  correct: (itemId) => { model.correctManual(itemId) },
  look: nothing,
  tryAgain: nothing,
  dismissProblem: nothing,
})

export function catalogOfRecords({ text, isBusy, cards, manual, inHand, lastPlaced, canTryAgain }: RecordCatalogView): CatalogState {
  // The slip has each problem that a second try can solve. The card says what the reader must change.
  const failed = canTryAgain ? (manual?.problem ?? inHand?.problem) : null
  const book = inHand?.book
  return {
    text,
    isBusy,
    cards: cards.map(({ record, owned }) => ({ title: record.title, facts: factsOf([formats().list(record.people), record.year, owned && say(owned.text)], ' · '), id: record.id })),
    hasManual: !!manual,
    correctedId: manual?.itemId ?? null,
    hand: inHand && book ? {
      book,
      owned: inHand.owned ? { itemId: inHand.owned.itemId, text: say(inHand.owned.text) } : null,
      isPlacing: inHand.isPlacing,
      problem: inHand.problem && !canTryAgain ? say(inHand.problem.message) : null,
      facts: factsOf([book.year, book.runtimeMinutes ? t('film.minutes.spoken', { count: book.runtimeMinutes }) : null], ', '),
      canCorrect: !!inHand.owned && inHand.record.isManual,
    } : null,
    lastPlaced: lastPlaced ?? null,
    list: null,
    listText: '',
    problem: failed ? { text: say(failed.message), canTryAgain } : null,
  }
}

export const modelOfRecords = (model: RecordCatalogViewModel): CatalogModel => ({
  subscribe: (onChange) => model.subscribe(onChange),
  lastPlaced: () => model.getSnapshot().lastPlaced ?? null,
  type: (text) => { model.type(text) },
  choose: (index) => { model.choose(index) },
  putAway: () => { model.putAway() },
  placeOnShelf: (id) => { model.placeOnShelf(id) },
  placeOnCart: () => { model.placeOnCart() },
  writeByHand: () => { model.writeByHand() },
  // Only the books have a number that a list can name.
  forgetList: nothing,
  addList: nothing,
  correct: (itemId) => { model.openCard(itemId) },
  look: (letters) => {
    // Another drawer has its own cards, and not the ones of the last search. A new film stays in the hand until it has a place.
    if (model.getSnapshot().inHand?.owned) model.putAway()
    if (letters) {
      if (model.getSnapshot().text) model.type('')
      model.chooseLetters(...letters)
    } else model.forgetLetters()
  },
  tryAgain: () => { model.tryAgain() },
  dismissProblem: () => { model.dismissProblem() },
})
