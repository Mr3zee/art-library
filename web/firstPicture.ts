import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'
import { curtain, curtainStyles } from './firstCurtain.ts'
import type { Tokens } from './src/design/schema.ts'
import { parseDesign } from './src/design/validate.ts'
import { SHUTTERS } from './src/world/first/looks.ts'
import { STAGES } from './src/world/first/progress.ts'
import { ABOVE, BANDS, placeCloth } from './src/world/first/roll.ts'

/** The wood of the shutter in `slats.webp`. One picture has the length of one tile of the grain, so it repeats without a seam. */
export const SLATS = { count: 11, width: 1300, height: 34, pixels: { width: 640, height: 374 } }

/** Each time the picture comes again above itself, it starts at another place, so no knot is above its own twin. */
const SHIFTS = [0, 437, 871]
const slats = [
  ...SHIFTS.map((shift, index) => `var(--wood) ${String(shift)}px calc(100% - ${String(index * SLATS.count * SLATS.height)}px) / ${String(SLATS.width)}px ${String(SLATS.count * SLATS.height)}px repeat-x`),
  `var(--wood) 50% 100% / ${String(SLATS.width)}px ${String(SLATS.count * SLATS.height)}px`,
].join(', ')

/** The shade of the drum goes so far below it, in pixels. It is higher than the rail, so the rail gets dark from its upper edge down. */
const SHADE = 170

/**
 * The fibers of the rail. The browser draws them in the size of the screen, so they are sharp beside the brass on each screen. The picture of the wood is
 * so much larger there that it has only the soft figure.
 */
const FIBERS = '<svg width="100%" height="100%"><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".006 .6" numOctaves="3"/><feColorMatrix values="0 0 0 0 .01 0 0 0 0 0 0 0 0 0 0 1.5 0 0 0 -.62"/></filter><rect width="100%" height="100%" filter="url(#grain)"/></svg>'

/** Without the app, the paper with the link to try again comes after this time. */
const LIMIT_S = 20

/**
 * The only script before the first paint (P-164). It tells the style sheet which room this browser showed last, so the page has the shutter of this room at
 * once. It is a file, because the policy of the gateway allows no script in the page. It reads one value, and it puts only the ID of a known room
 * on the page. `SettingsStore` of `shared/client` writes the value.
 */
export const ROOM_SCRIPT = `let room = null
try {
  room = localStorage.getItem('art-library.room')
} catch {
  // The user blocks the data of the site.
}
if (${JSON.stringify(Object.keys(SHUTTERS))}.includes(room)) document.documentElement.dataset.room = room
`

/**
 * The choices of a page with demo data:
 * - `?bar=slats`: the light between the slats shows the progress, and not the knob on the rail.
 * - `?room=films`: the page starts with this room and its shutter, and not with the last room of the browser.
 */
const CHOICE_SCRIPT = `const asked = new URLSearchParams(location.search)
if (asked.get('bar') === 'slats') document.documentElement.dataset.bar = 'slats'
if (/^\\w+$/.test(asked.get('room') ?? '')) document.documentElement.dataset.room = asked.get('room')
`

/**
 * The first picture of the page (P-102): a shutter of oak slats with a sign of progress. It is there with the first paint,
 * before the app. It is only HTML and CSS without `style` attributes, because the policy of the gateway allows none.
 * `src/world/first/shutter.ts` moves it.
 */
export function firstPicture(): Plugin {
  // The values go into the HTML of the page, so only a valid design is safe.
  const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('src/design/warm-study.design.json', import.meta.url), 'utf8')))
  let isDemo = false
  const script = () => (isDemo ? ROOM_SCRIPT + CHOICE_SCRIPT : ROOM_SCRIPT)
  // The name changes with the content, so a browser can keep the file as long as the other ones.
  const address = () => `assets/first-room-${createHash('sha256').update(script()).digest('hex').slice(0, 8)}.js`
  return {
    name: 'first-picture',
    configResolved: (config) => {
      const gateway: unknown = process.env['VITE_GATEWAY'] ?? config.env['VITE_GATEWAY']
      isDemo = gateway === 'demo' || (gateway === undefined && config.command === 'serve')
    },
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace('<!-- first-picture -->', () => `<script src="/${address()}"></script>${drawShutter(tokens, isDemo)}`),
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: address(), source: script() })
    },
    configureServer: (server) => {
      server.middlewares.use(`/${address()}`, (_, response) => {
        response.setHeader('Content-Type', 'text/javascript')
        response.end(script())
      })
    },
  }
}

/** @param hasChoice the page knows both signs of progress */
export function drawShutter(tokens: Tokens, hasChoice: boolean): string {
  const slats = '<i class="first-slats"><i class="first-leaks"><i></i></i></i>'
  const things = `${plate()}<i class="first-rail">${FIBERS}<i class="first-gauge"><i class="first-run"><i class="first-slot"><i class="first-fill"></i></i><i class="first-knob"></i></i></i>${pull()}</i>`
  const bands = BANDS.map((_, index) => `<i class="first-band"><i class="first-cloth">${slats}${index === 0 ? things : ''}</i></i>`).join('')
  return `<style>${(styles(tokens) + (hasChoice ? SLATS_CHOICE : '') + curtainStyles(tokens)).replace(/\s*\n\s*/g, '').replace(/([:;,{]) +/g, '$1').replace(/;? *}/g, '}').replace(/ \/ /g, '/').replace(/([ (,:-])0\./g, '$1.')}</style><div id="first"><p class="first-status" role="status"></p><div aria-hidden="true">${bands}<i class="first-shade"></i></div>${curtain()}${note()}</div>`
}

const px = (value: number) => `${String(value)}px`

function styles(tokens: Tokens): string {
  const slat = px(SLATS.height)
  const dark = tokens['color.shadow']
  const wood = `url(data:image/webp;base64,${readFileSync(new URL('src/world/first/slats.webp', import.meta.url)).toString('base64')})`
  // The fill of the slot and the knob have the same way and the same transition, so they are one motion.
  // From below: the gap, the shade under the round front, the lit upper edge, and the shade before the next gap.
  const form = `repeating-linear-gradient(to top, #050201 0, #050201 2px, ${dark}e6 3px, ${dark}99 9px, ${dark}40 18px, ${dark}14 25px, #ffdca81f 30px, #ffe6bf59 32px, ${dark}66 33.2px, #050201 ${slat})`
  const brass = `#e8c67c, ${tokens['color.brass.base']} 18%, #8f6728 55%, #a97e36 80%, ${tokens['color.brass.dark']}`
  let sum = 0
  const marks = Object.values(STAGES).slice(0, -1).map((share) => `linear-gradient(90deg, #2c1c07 1px, #ffe6b0a0 1px) ${String((sum += share))}% 0 / 2px 100% no-repeat`)
  const bands = BANDS.map((band, index) => `
    .first-band:nth-child(${String(index + 1)}) { top: ${px(band.top)}; ${band.height === null ? 'bottom: 0' : `height: ${px(band.height)}`}; }
    .first-band:nth-child(${String(index + 1)}) > .first-cloth { top: ${px(-ABOVE - band.top)}; transform: ${placeCloth(band, 0)}; }`)
  return `
    html { background: #0c0704; }
    #first { --wood: ${wood}; --first-progress: 0; --u: max(1px, 0.06cqw); --rail: calc(88 * var(--u)); position: fixed; inset: 0; z-index: 5; overflow: clip; container-type: size; pointer-events: none; }
    #first i, .first-plate, .first-pull { position: absolute; display: block; }
    .first-status { position: absolute; width: 1px; height: 1px; margin: 0; overflow: clip; clip-path: inset(50%); white-space: nowrap; }
    .first-band { left: 0; right: 0; overflow: clip; }
    .first-cloth { left: 0; right: 0; height: calc(100cqh + ${px(ABOVE)}); transform-origin: 0 ${px(ABOVE)}; pointer-events: auto; touch-action: none; }
    ${bands.join('')}
    .first-slats { inset: 0 0 var(--rail); background: radial-gradient(120% 90% at 62% 30%, #0a04002e, #0a040073 55%, #080300cc), ${form}, ${slats}; }
    .first-leaks { inset: 0; opacity: calc(0.15 + 0.6 * var(--first-progress)); }
    .first-leaks > i { inset: 0; background: repeating-linear-gradient(to top, #ffce8a 0, #ffdca6 1.4px, #ff9f45b0 2.4px, #ff9a3c4d 5px, #ff9a3c1f 11px, #0000 19px, #0000 29px, #ff9a3c40 32px, #ffb35c ${slat}); mask: radial-gradient(70% 80% at 60% 42%, #000, #0006 45%, #0000); opacity: 0.8; }
    .first-shade { inset: 0 0 auto; height: ${px((BANDS[0]?.top ?? 0) + SHADE)}; background: linear-gradient(#050201f5, #050201c7 14%, #0502018c 30%, #0502014d 50%, #0502011f 74%, #0000); }
    .first-plate { left: 50%; top: calc(${px(ABOVE)} + 46cqh); width: calc(250 * var(--u)); translate: -50% -50%; filter: drop-shadow(0 3px 3px #000b); }
    .first-rail { inset: auto 0 0; height: var(--rail); background: linear-gradient(#050201, #ffe2b566 2px, #ffdca820 6px, ${dark}22 40%, ${dark}a6 92%, #050201), var(--wood) 30% 0 / calc(1300 * var(--u)) calc(${String(SLATS.count * 57)} * var(--u)); box-shadow: 0 -3px 6px #000a, 0 14px 40px 8px #000a; }
    .first-gauge { left: 50%; top: calc(13 * var(--u)); width: min(calc(360 * var(--u)), calc(100cqw - 48px)); height: calc(19 * var(--u)); translate: -50% 0; border-radius: 3px; background:
      radial-gradient(circle at calc(8 * var(--u)) 50%, #3a260a 0 1px, #c99b4b 1.5px calc(3.2 * var(--u)), #3a260a calc(3.6 * var(--u)), #0000 calc(4 * var(--u))),
      radial-gradient(circle at calc(100% - 8 * var(--u)) 50%, #3a260a 0 1px, #c99b4b 1.5px calc(3.2 * var(--u)), #3a260a calc(3.6 * var(--u)), #0000 calc(4 * var(--u))),
      linear-gradient(${brass}); box-shadow: 0 0 0 1px #3d290c, 0 1px 0 1px #ffe2b540; }
    .first-run { inset: 0 calc(26 * var(--u)); }
    .first-slot { inset: 32% calc(-9 * var(--u)) 34%; overflow: clip; border-radius: 9px; background: #0b0502; box-shadow: 0 1px 0 #f3d99880; }
    .first-fill { inset: 0 calc(9 * var(--u)); }
    .first-fill::before { content: ''; position: absolute; inset: 0 0 0 calc(-9 * var(--u)); background: linear-gradient(#e8862c, #ffd48a 30%, #fff0c8 52%, #ffb35c 82%, #d9771f); }
    .first-run::after { content: ''; position: absolute; inset: 0; background: ${marks.join(', ')}; }
    .first-knob { inset: 0; z-index: 1; transform: translateX(calc(100% * var(--first-progress))); }
    .first-fill { transform: translateX(calc(100% * (var(--first-progress) - 1))); }
    .first-knob::after { content: ''; position: absolute; top: 50%; width: calc(24 * var(--u)); aspect-ratio: 1; translate: -50% -50%; border-radius: 50%; background: radial-gradient(circle at 42% 34%, #fff0c0, #e8c67c 16%, #b98d3e 40%, #8f6728 46%, #d5ab58 52%, #a97e36 72%, #5f4217); box-shadow: 0 0 0 1px #3d290c, 0 4px 5px #000b; }
    .first-pull { left: 50%; bottom: calc(9 * var(--u)); width: calc(132 * var(--u)); translate: -50% 0; filter: drop-shadow(0 4px 3px #000a); }
    .first-note { position: absolute; left: 50%; top: calc(46cqh + 60 * var(--u)); width: 236px; padding: 26px 18px 18px; translate: -50% 0; rotate: -1.6deg; box-sizing: border-box; pointer-events: auto; text-align: center; font: 17px/1.4 Georgia, serif; color: ${tokens['color.ink.print']}; background: linear-gradient(100deg, ${tokens['color.paper.light']}, ${tokens['color.paper.base']} 70%, ${tokens['color.paper.dark']}); box-shadow: 0 1px 1px #0008, 0 7px 12px #0009; visibility: hidden; animation: first-late 0.4s ${String(LIMIT_S)}s both; }
    .first-note::before { content: ''; position: absolute; left: 50%; top: 7px; width: 12px; height: 12px; margin-left: -6px; border-radius: 50%; background: radial-gradient(circle at 38% 32%, #fff0c0, #d5ab58 30%, #8f6728 75%, #5f4217); box-shadow: 0 3px 3px #0007; }
    .first-note p { margin: 0 0 6px; }
    .first-note a { color: ${tokens['color.ink.pen']}; }
    @media (max-height: 520px) { .first-note { left: calc(50% + 125 * var(--u) + 124px); top: 26cqh; } }
    @keyframes first-late { from { visibility: hidden; opacity: 0; } to { visibility: visible; opacity: 1; } }
    #first[data-phase] .first-note { animation: none; }
    #first[data-phase='failed'] .first-note { animation: first-late 0.4s both; }
    #first ~ #root .room { transition: none; }
    @keyframes first-breath { from { opacity: 0.45; } to { opacity: 1; } }
    html[data-motion='full'] #first:not([data-phase='failed']) .first-leaks > i { animation: first-breath 2.8s ease-in-out infinite alternate; }
    html[data-motion='full'] .first-leaks { transition: opacity 0.8s, clip-path 0.7s ease-out; }
    html[data-motion='full'] :is(.first-knob, .first-fill) { transition: transform 0.6s cubic-bezier(0.35, 0, 0.2, 1); }`
}

/** The light comes up from the rail, slat by slat. Without progress, all gaps are dark. */
const SLATS_CHOICE = `
    html[data-bar='slats'] #first .first-gauge { display: none; }
    html[data-bar='slats'] .first-leaks { opacity: 1; clip-path: inset(calc(100% - round(100% * var(--first-progress), ${px(SLATS.height)})) 0 0); }
    html[data-bar='slats'] .first-leaks > i { mask: radial-gradient(90% 130% at 50% 60%, #000, #000c 50%, #0005); }`

const brassOf = (id: string) => `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="#e8c67c"/><stop offset=".18" stop-color="#b98d3e"/><stop offset=".55" stop-color="#8f6728"/><stop offset=".8" stop-color="#a97e36"/><stop offset="1" stop-color="#5f4217"/></linearGradient>`

function plate(): string {
  const screws = [14, 236].map((x) => `<circle cx="${String(x)}" cy="37" r="4.2" fill="#c99b4b" stroke="#4d3510"/><path d="M${String(x - 3)} 35l6 4" stroke="#3a260a" stroke-width="1.4"/>`).join('')
  const text = (y: number, fill: string) => `<text x="125" y="${String(y)}" fill="${fill}">Art Library</text>`
  return `<svg class="first-plate" viewBox="0 0 250 74"><defs>${brassOf('first-brass')}</defs><rect x="1" y="1" width="248" height="72" rx="7" fill="url(#first-brass)" stroke="#3d290c"/><rect x="25.5" y="8.5" width="199" height="57" rx="3" fill="none" stroke="#4d3510b3"/><path d="M26 66.5h198" stroke="#f3d99880"/>${screws}<g text-anchor="middle" font-family="Georgia,serif" font-size="25" letter-spacing="2">${text(47, '#f3d99899')}${text(46, '#2c1c07')}</g></svg>`
}

const pull = () =>
  `<svg class="first-pull" viewBox="0 0 132 34"><defs><path id="cup" d="M16 4q50-5 100 0 4 14-9 23-41 6-82 0Q12 18 16 4z"/><linearGradient id="first-cup" x2="0" y2="1"><stop stop-color="#7a5620"/><stop offset=".16" stop-color="#d9b25e"/><stop offset=".3" stop-color="#fff1c4"/><stop offset=".4" stop-color="#cf9f48"/><stop offset=".72" stop-color="#7d5822"/><stop offset="1" stop-color="#3d290c"/></linearGradient><linearGradient id="first-turn"><stop stop-color="#2a1a05" stop-opacity=".75"/><stop offset=".2" stop-color="#2a1a05" stop-opacity="0"/><stop offset=".8" stop-color="#2a1a05" stop-opacity="0"/><stop offset="1" stop-color="#2a1a05" stop-opacity=".8"/></linearGradient></defs><rect x="1" y="1" width="130" height="9" rx="2.5" fill="url(#first-brass)" stroke="#3d290c"/>${[8, 124].map((x) => `<circle cx="${String(x)}" cy="5.5" r="2.6" fill="#d5ab58" stroke="#4d3510"/><path d="M${String(x - 2)} 6.500l4-2" stroke="#3a260a"/>`).join('')}<use href="#cup" fill="url(#first-cup)" stroke="#3d290c"/><use href="#cup" fill="url(#first-turn)"/><path d="M25 27q41 6 82 0-6 5-14 5.5-27 2-54 0Q31 32 25 27z" fill="#120901"/><path d="M26 27.500q40 5.5 80 0" stroke="#f0cf86" stroke-width="1.2" fill="none"/></svg>`

/** A link to the page itself loads it again, also without a script. */
const note = () =>
  `<div class="first-note"><p>The library didn’t open.</p><noscript><style>#first .first-note { visibility: visible; animation: none; }</style><p>It needs JavaScript.</p></noscript><a href="">Try again</a></div>`
