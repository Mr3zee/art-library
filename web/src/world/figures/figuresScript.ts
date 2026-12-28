import { createLateScript } from '../lateScript.ts'

/** The figures of the rooms on the front desk. The room loads them after the shutter is gone, and only when the reader has a choice of rooms. */
export const figuresScript = createLateScript(() => import('./figuresRoom.ts'))
