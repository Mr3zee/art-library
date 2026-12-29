import type { DeliveryView } from 'art-library-client'

/** The card of the list shows the search of the lists, or why it stopped. Without it, the card is empty and waits for the next list. */
export const hasListWork = ({ searches, unsent, searchProblem }: DeliveryView): boolean => searches.length > 0 || !!unsent || !!searchProblem

/** The lines of all lists that the app looks for. */
export const sumOf = (searches: DeliveryView['searches']) =>
  searches.reduce((sum, { done, total }) => ({ done: sum.done + done, total: sum.total + total }), { done: 0, total: 0 })
