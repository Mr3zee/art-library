import { createLateScript } from '../lateScript.ts'

/** The delivery card, the porter's trolley, and the packing slip. The room loads them after the shutter is gone. When a delivery waits already, the shutter waits for them. */
export const trolleyScript = createLateScript(() => import('./trolleyRoom.ts'))
export type TrolleyScript = typeof import('./trolleyRoom.ts')
