import { isDemo } from '../../demo.ts'
import { roomFor } from './looks.ts'

/** The closed room that the address of the demo asks for. */
export const askedRoom = roomFor(isDemo, document.documentElement.dataset['room'])
