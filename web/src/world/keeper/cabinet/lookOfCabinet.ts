import type { CabinetLook } from './KeyCabinet.ts'
import type { KeyCabinetControls } from './useKeyCabinet.ts'

/** What the 3D cabinet shows. */
export function lookOfCabinet({ view, offered, isReading }: Pick<KeyCabinetControls, 'view' | 'offered' | 'isReading'>): CabinetLook {
  const { key, isRefused } = view
  return { key: key ? { id: key.id, hasCopy: key.hasCopy, nextId: key.nextId ?? null } : null, isRefused, offered, isDocumentInHand: isReading }
}
