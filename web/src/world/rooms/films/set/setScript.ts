import { createLateScript } from '../../../lateScript.ts'

/** Everything that only the near view of the television set needs: the words of the cartridges and their styles. */
export const setScript = createLateScript(() => import('./SetPapers.tsx'))
