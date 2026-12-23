import type { SettingsView } from 'art-library-client'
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

/** The printed card at the back of the drawer: what lies in front of it, and the version of the app. */
export function DrawerList({ engine, plan, desk, settings, onMotion }: DrawerListProps) {
  if (!engine && !desk.isDrawerOpen) return null
  const speeds = [['REDUCED', 'Calm'], ['SYSTEM', 'As this device'], ['FULL', 'Lively']] as const
  return (
    <DeskPaper engine={engine} name="list" className="drawer-list" size={DESK.list} unit={plan.listUnit} isInert={!desk.isDrawerOpen}>
      {/* The bell and the slide have their own elements in the mirror of the room. */}
      <section aria-hidden={!!engine}>
        <h3>Sounds</h3>
        <button key={String(settings.isSoundOn)} type="button" tabIndex={engine ? -1 : 0} onClick={desk.toggleSound}>
          {settings.isSoundOn ? 'The bell is free' : 'The bell has its cap on'}
        </button>
      </section>
      <section aria-hidden={!!engine}>
        <h3>Motion</h3>
        <div>
          {speeds.map(([motion, name]) => (
            <button key={motion} type="button" tabIndex={engine ? -1 : 0} data-chosen={settings.motion === motion} onClick={() => { onMotion(motion) }}>
              {name}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h3>Art Library{typeof VERSION === 'string' && ` ${VERSION}`}</h3>
        <a className="paper-word" href={RELEASES} target="_blank" rel="noreferrer">
          What is new
        </a>
      </section>
    </DeskPaper>
  )
}
