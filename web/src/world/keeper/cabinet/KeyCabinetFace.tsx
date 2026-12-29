import { useEffect, useRef, type CSSProperties, type MouseEvent } from 'react'
import type { Engine } from '../../Engine.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { unitOfPlace } from '../nearPlace.ts'
import { onlyOnce } from '../papers/onlyOnce.ts'
import { AREAS, onCabinet } from './cabinetAreas.ts'
import { NEAR_CABINET } from './cabinetPlan.ts'
import { CabinetSlip } from './CabinetSlip.tsx'
import { cabinetLabel, cabinetStatus, copySpoken, documentSpoken, keySpoken, nextSpoken } from './cabinetWords.ts'
import { DocumentInHand } from './DocumentInHand.tsx'
import type { KeyCabinetControls } from './useKeyCabinet.ts'
import '../box/box.css'

/** What the reader does with the key cabinet from near. The 3D scene draws the cabinet, and these areas lie over its parts. Without the scene, they are a plain page. */
export function KeyCabinetFace({ engine, side, cabinet, isStill, screen, announce }: { engine: Engine | null; side: KeeperSide | null; cabinet: KeyCabinetControls; isStill: boolean; screen: { width: number; height: number }; announce: (text: string) => void }) {
  const { view, isNear, isCovered, isReading, hasSlip } = cabinet
  const { key } = view
  const group = useRef<HTMLDivElement>(null)
  /** The part that brought the slip or the document. It gets the focus back, and after an action, the first part that is left. */
  const last = useRef<string | null>(null)
  const isFree = isNear && !isCovered && !isReading && !hasSlip && key != null
  useEffect(() => {
    if (!isFree) return
    const parts = group.current?.querySelectorAll('button')
    const part = [...parts ?? []].find(({ dataset }) => dataset['part'] === last.current) ?? parts?.[0]
    part?.focus({ preventScroll: true })
  }, [isFree])
  if (!isNear) return null
  const onPress = ({ target }: MouseEvent) => { last.current = (target as Element).closest('button')?.dataset['part'] ?? null }
  const part = (name: keyof typeof AREAS, label: string, act: () => void) => (
    <button
      key={name} type="button" data-part={name} onKeyDown={onlyOnce}
      style={engine ? onCabinet(AREAS[name], screen) : undefined}
      onClick={act}
    >
      <span className={engine ? 'visually-hidden' : undefined}>{label}</span>
    </button>
  )
  return (
    <>
      <div ref={group} className="signal-box" data-layer data-plain={!engine} data-still={isStill} role="group" aria-label={cabinetLabel()} onClickCapture={onPress} style={{ '--mm': `${String(unitOfPlace(NEAR_CABINET, screen))}px` } as CSSProperties}>
        {!engine && <h2>{cabinetLabel()}</h2>}
        <p role="status" className={engine ? 'visually-hidden' : undefined}>{key && !isCovered ? cabinetStatus(key) : ''}</p>
        {key && !isCovered && (
          <>
            {key.nextId == null && part('IN_USE', keySpoken(key.id), () => { cabinet.offer('REPLACE') })}
            {!key.hasCopy && part('COPY', copySpoken(), () => { cabinet.offer('CONFIRM_COPY') })}
            {key.nextId != null && part('NEXT', nextSpoken(), () => { cabinet.offer('FINISH_REPLACEMENT') })}
            {part('DOCUMENT', documentSpoken(), cabinet.read)}
          </>
        )}
      </div>
      <CabinetSlip engine={engine} side={side} cabinet={cabinet} screen={screen} />
      <DocumentInHand engine={engine} side={side} cabinet={cabinet} screen={screen} announce={announce} />
    </>
  )
}
