import { useState } from 'react'
import { tokens } from '../../design/design.ts'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { PaperLayer } from '../papers/PaperLayer.tsx'
import { createPaperSheet } from '../papers/Sheet3D.ts'

const UNIT = tokens['size.slip-grain']
const SIZE = { width: 270, height: 132 }
const Z = 330

const build = (materials: Materials) => createPaperSheet(materials, SIZE.width / UNIT, SIZE.height / UNIT)

/** The slip at the closed clasp: the friends didn't load. */
export function ClaspSlip({ engine, isOpen, screen, onAgain, onLeave }: { engine: Engine | null; isOpen: boolean; screen: { width: number; height: number }; onAgain: () => void; onLeave: () => void }) {
  const [home] = useState(() => (scene: Engine) => {
    const { box } = scene.objects.friendsRack.hotspot
    return { ...scene.project((box.min.x + box.max.x) / 2, box.min.y + 20, box.max.z), scale: 0.15, angle: -0.1, z: box.max.z + 4 }
  })
  const rect = { ...SIZE, left: Math.round((screen.width - SIZE.width) / 2), top: Math.round(screen.height * 0.2) }
  return (
    <PaperLayer engine={engine} className="slip clasp-slip" isOpen={isOpen} rect={rect} unit={UNIT} z={Z} home={home} build={build}>
      <div className="slip-text" role="group" aria-label={t('friends.clasp.spoken')}>
        <p role="alert">{t('friends.clasp.text')}</p>
        <div className="slip-actions">
          <button type="button" className="paper-word" autoFocus onClick={onAgain}>{t('friends.clasp.again')}</button>
          <button type="button" className="paper-word" data-quiet onClick={onLeave}>{t('friends.clasp.leave')}</button>
        </div>
      </div>
    </PaperLayer>
  )
}
