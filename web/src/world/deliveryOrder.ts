import type { DeliveryCardView, DeliveryView } from 'art-library-client'
import { t } from '../texts/texts.ts'
import type { Order, Porter } from './objects/Porter.ts'

/** The books that wait on the first list. */
export const waitingBooks = ({ slip }: DeliveryView): number => slip?.trips.reduce((sum, { bundles }) => sum + bundles.flat().length, 0) ?? 0

/**
 * What the reader wants from the trolley.
 *
 * @param count the number of books when the trolley came, for its label
 */
export const orderOf = (view: DeliveryView, count: number): Order => ({
  isCalled: view.isUnpacking,
  loads: waitingBooks(view) === 0 ? [] : (view.slip?.trips.map(({ bundles }) => bundles) ?? []),
  wordsOf: (trip, trips) => ({
    stencil: t('delivery.stencil'),
    label: count === 0 ? t('delivery.card.nothing')
      : trip > trips ? t('delivery.label.placed')
        : trips === 1 ? t('delivery.label.one-trip', { count })
          : t('delivery.label', { count, trip: String(trip), trips: String(trips) }),
  }),
})

/** Nothing is left on the slip. */
export const isListEmpty = (view: DeliveryView): boolean => !view.isChanging && waitingBooks(view) === 0 && !view.slip?.linesWithoutBook.length && !view.slip?.canBringBack

/**
 * The words of the card on the bookcase. After "All to …", the books are still on their way and can come back, so the card keeps its last words until then.
 *
 * @param last what this function returned before
 */
export const cardOf = (view: DeliveryView, last: DeliveryCardView | null): DeliveryCardView | null => (view.isUnpacking && (view.slip?.canBringBack ?? 0) > 0 ? last : (view.card ?? null))

/** The last book left the trolley. After "All to …", the trolley waits for "Bring them back". */
export const isUnpacked = (view: DeliveryView, porter: Porter | null): boolean =>
  view.isUnpacking && !view.isChanging && porter?.isEmpty === true && waitingBooks(view) === 0 && view.slip?.canBringBack === 0
