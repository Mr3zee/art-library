import type { TableScript } from '../../../films/roomTable.ts'
import { createLateScript } from '../../../lateScript.ts'

/** The light table of the film room. Nobody needs it before a reader wants to move a picture. */
export const tableScript: TableScript = createLateScript(() => import('./roomLightTable.ts'))
