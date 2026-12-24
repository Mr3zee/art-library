import type { SettingsView } from 'art-library-client'
import { t } from '../../texts/texts.ts'
import { DESK, type DeskPlan } from '../deskPlan.ts'
import type { Engine } from '../Engine.ts'
import type { DeskControls } from '../useDesk.ts'
import { DeskPaper } from './DeskPaper.tsx'

const RELEASES = 'https://github.com/Mr3zee/art-library/releases'
const VERSION: unknown = import.meta.env['VITE_APP_VERSION']

interface DrawerListProps {
  engine: Engine | null
  plan: DeskPlan
  desk: DeskControls
  settings: SettingsView
  onMotion: (motion: string) => void
}

/** The small printed card in the drawer: the version of the app. Without the 3D scene, it has the settings too. */
export function DrawerList({ engine, plan, desk, settings, onMotion }: DrawerListProps) {
  if (!engine && !desk.isDrawerOpen) return null
  const speeds = [['REDUCED', 'desk.motion.calm'], ['SYSTEM', 'desk.motion.device'], ['FULL', 'desk.motion.lively']] as const
  return (
    <DeskPaper engine={engine} name="list" className="drawer-list" size={DESK.list} unit={plan.listUnit} isInert={!desk.isDrawerOpen}>
      {!engine && (
        <div>
          <button type="button" onClick={desk.toggleSound}>{t(settings.isSoundOn ? 'desk.sounds.on' : 'desk.sounds.off')}</button>
          {speeds.map(([motion, name]) => (
            <button key={motion} type="button" data-chosen={settings.motion === motion} onClick={() => { onMotion(motion) }}>
              {t(name)}
            </button>
          ))}
        </div>
      )}
      <h3>{t('desk.version', { version: typeof VERSION === 'string' ? VERSION : '' })}</h3>
      <a className="paper-word" href={RELEASES} target="_blank" rel="noopener noreferrer">
        {t('desk.news')}
      </a>
    </DeskPaper>
  )
}
