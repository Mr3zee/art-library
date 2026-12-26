import { createLateScript } from '../lateScript.ts'

/** The objects of the keeper's side. The room loads them only for an administrator, after the shutter is gone. */
export const keeperScript = createLateScript(() => import('./keeperRoom.ts'))
