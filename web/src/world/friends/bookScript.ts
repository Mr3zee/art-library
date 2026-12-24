import { createLateScript } from '../lateScript.ts'

/** Everything that only the open address book needs: its pages, the cards, and their styles. */
export const bookScript = createLateScript(() => import('./BookPages.tsx'))
