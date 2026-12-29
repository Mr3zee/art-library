/**
 * The order of the letters in the rack, the front one first. The letters that nobody opened are in front, so the front one shows its shut flap. In each of
 * the two groups, the letters keep their order: the oldest one came first, and one that the reader puts back goes to the end.
 *
 * @param order the order until now
 * @param letters the letters of now, the oldest one first
 */
export function orderLetters(order: readonly string[], letters: readonly { id: string; isRead: boolean }[]): string[] {
  const now = new Map(letters.map((letter) => [letter.id, letter]))
  const all = [...order.filter((id) => now.has(id)), ...letters.map(({ id }) => id).filter((id) => !order.includes(id))]
  const isRead = (id: string) => now.get(id)?.isRead === true
  return [...all.filter((id) => !isRead(id)), ...all.filter(isRead)]
}

/** @property isSettled each letter keeps its place: all letters that waited at the start are there, or the reader moved one. */
export interface RackOrder { ids: readonly string[]; isSettled: boolean }

/**
 * Until all waiting letters are there, the order comes from their times alone. Otherwise, the first order depends on which answer of the server is the
 * fastest, and a letter has another place after each reload. After that, a letter keeps its place, and a new one goes behind.
 */
export function nextOrder(order: RackOrder, letters: readonly { id: string; isRead: boolean }[], isComplete: boolean): RackOrder {
  // Without a letter, for example after the end of the session, the next letters are the first ones again.
  return { ids: orderLetters(order.isSettled ? order.ids : [], letters), isSettled: isComplete || (order.isSettled && letters.length > 0) }
}
