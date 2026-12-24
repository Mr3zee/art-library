import { useEffect } from 'react'
import { t } from '../texts/texts.ts'
import { openShutter } from '../world/first/shutter.ts'
import './noCard.css'

const HELP = 'https://mr3zee.github.io/art-library/run/troubleshooting.html#the-library-needs-a-graphics-card'

/** The page in place of the room in a browser that draws without a graphics card (P-122). It has no 3D. */
export default function NoCard() {
  useEffect(() => {
    void openShutter(false)
  }, [])
  return (
    <main className="no-card">
      <article>
        <h1>{t('no-card.title')}</h1>
        <p>{t('no-card.reason')}</p>
        <p>{t('no-card.books')}</p>
        <h2>{t('no-card.steps')}</h2>
        <dl>
          <dt>{t('no-card.chrome')}</dt>
          <dd>{t('no-card.chrome.steps')}</dd>
          <dt>{t('no-card.firefox')}</dt>
          <dd>{t('no-card.firefox.steps')}</dd>
          <dt>{t('no-card.safari')}</dt>
          <dd>{t('no-card.safari.steps')}</dd>
        </dl>
        <p>{t('no-card.remote')}</p>
        <p className="no-card-links">
          {/* A link to the page itself loads it again. */}
          <a href="">{t('no-card.again')}</a>
          <a href={HELP} target="_blank" rel="noopener noreferrer">
            {t('no-card.help')}
          </a>
        </p>
      </article>
    </main>
  )
}
