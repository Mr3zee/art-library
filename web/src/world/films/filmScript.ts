import { createLateScript } from '../lateScript.ts'

/** The papers of an open film can. Nobody needs them before the first can opens. */
export const filmScript = createLateScript(() => import('./filmPapers.ts'))

/** The words and the window of the light table. Nobody needs them before a reader wants to move a picture. */
export const lightScript = createLateScript(() => import('./lightPapers.ts'))
