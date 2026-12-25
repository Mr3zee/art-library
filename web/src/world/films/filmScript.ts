import { createLateScript } from '../lateScript.ts'

/** The papers of an open film can. Nobody needs them before the first can opens. */
export const filmScript = createLateScript(() => import('./filmPapers.ts'))
