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
