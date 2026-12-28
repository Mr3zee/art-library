import { createLateScript } from '../lateScript.ts'

/** The papers of an open film can. Nobody needs them before the first can opens. */
export const filmScript = createLateScript(() => import('./filmPapers.ts'))

/** The light table as a plain page. Only a browser without WebGL needs it, when the reader wants to move a picture. */
export const lightScript = createLateScript(() => import('./LightTable.tsx'))
