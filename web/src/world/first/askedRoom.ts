/**
 * The room that this browser showed last (P-164), or `undefined` on a first visit. The script in `firstPicture.ts` put it on the page. The account can be
 * without this room, see `useRooms.ts`.
 */
export const askedRoom = document.documentElement.dataset['room']
