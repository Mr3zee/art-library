import type { Tokens } from './src/design/schema.ts'
import { FOLDS, OVERLAP } from './src/world/first/curtain.ts'
import { SHUTTERS } from './src/world/first/looks.ts'

const TITLE = { width: 330, height: 74 }

/** Gold letters on the cloth. Each fold shows its own slice of the same picture, so the letters move with the folds. */
function title(): string {
  const text = (y: number, fill: string) => `<text x="165" y="${String(y)}" text-anchor="middle" font-family="Georgia,serif" font-size="46" letter-spacing="2" fill="${fill}">Art Library</text>`
  const picture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(TITLE.width)} ${String(TITLE.height)}"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#f3d998"/><stop offset=".5" stop-color="#d0a24e"/><stop offset="1" stop-color="#8f6728"/></linearGradient></defs>${text(47.4, '#1c0305')}${text(46, 'url(#g)')}</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(picture)}")`
}

/** The red velvet curtain of a cinema (P-164, P-169). It is in the page beside the slats, and the ID of the room chooses between them. */
export function curtainStyles(tokens: Tokens): string {
  const rooms = Object.entries(SHUTTERS).filter(([, look]) => look === 'curtain').map(([room]) => `html[data-room='${room}']`)
  const chosen = `:is(${rooms.join(', ')})`
  const folds = Array.from({ length: FOLDS }, (_, index) => `.first-fold:nth-child(${String(index + 1)}) { --i: ${String(index)}; }`).join(' ')
  const dark = tokens['color.shadow']
  return `
    @property --lit { syntax: '<number>'; inherits: true; initial-value: 0; }
    .first-curtain { display: none; }
    ${chosen} .first-curtain { display: block; }
    ${chosen} #first :is(.first-band, .first-shade) { display: none; }
    .first-curtain { --lit: var(--first-progress); --fold: calc(100cqw / ${String(FOLDS)}); --more: calc(${String(OVERLAP.height * 100)}cqh + ${String(OVERLAP.width * 100)}cqw + ${String(OVERLAP.pixels)}px); --hem: calc(46 * var(--u)); --pelmet: calc(44 * var(--u)); position: absolute; inset: 0; pointer-events: auto; touch-action: none; }
    html[data-motion='full'] .first-curtain { transition: --lit 0.6s cubic-bezier(0.35, 0, 0.2, 1); }
    ${folds}
    .first-fold { top: 0; bottom: 0; --x: calc(var(--i) * var(--fold) - var(--more)); left: var(--x); width: calc(var(--fold) + 2 * var(--more)); }
    .first-velvet { --title: ${title()}; inset: 0; background:
      linear-gradient(90deg, #1b030699, #1b03064d 12%, #0000 30%, #0000 58%, #1b03064d 80%, #1b0306b3),
      var(--title) calc(50cqw - ${String(TITLE.width / 2)} * var(--u) - var(--x)) 40cqh / calc(${String(TITLE.width)} * var(--u)) auto no-repeat,
      radial-gradient(75cqw 90cqh at calc(50cqw - var(--x)) 40cqh, #0000 30%, #0c010299 100%),
      linear-gradient(90deg, #1b0306, #4d0b12 12%, #8d1a24 34%, #a92631 46%, #8a1822 57%, #560d15 74%, #2c060a 90%, #1b0306); }
    .first-fold:nth-child(2n) > .first-velvet { background:
      linear-gradient(90deg, #1b030699, #1b03064d 14%, #0000 24%, #1b030633 38%, #0000 54%, #0000 68%, #1b03064d 84%, #1b0306b3),
      var(--title) calc(50cqw - ${String(TITLE.width / 2)} * var(--u) - var(--x)) 40cqh / calc(${String(TITLE.width)} * var(--u)) auto no-repeat,
      radial-gradient(75cqw 90cqh at calc(50cqw - var(--x)) 40cqh, #0000 30%, #0c010299 100%),
      linear-gradient(90deg, #1b0306, #3f0910 10%, #74131c 26%, #5d0e16 38%, #8f1b25 56%, #a3232e 66%, #6d111a 80%, #2c060a 93%, #1b0306); }
    .first-sheen { inset: 0; background: linear-gradient(90deg, #e0202e00 18%, #e0202e40 34%, #ff5a5042 43%, #e0202e40 52%, #e0202e00 68%); mask: linear-gradient(#0000 4%, #000 24%, #000 70%, #0009); }
    .first-fold:nth-child(2n) > .first-sheen { background-image: linear-gradient(90deg, #e0202e00 46%, #e0202e40 58%, #ff5a5042 65%, #e0202e40 71%, #e0202e00 82%); }
    .first-hem { inset: auto 0 0; height: var(--hem); background:
      linear-gradient(90deg, #1a0d02d9, #1a0d0266 14%, #fff0c02e 44%, #1a0d0240 72%, #1a0d02d9),
      repeating-linear-gradient(115deg, #0000 0 2px, #5f421766 2px 3px),
      linear-gradient(#5f4217, #e8c67c 5%, #b98d3e 12%, #5f4217 16%, #a97e36 20%, #c99b4b 45%, #8f6728 80%, #5f4217 84%, #d5ab58 90%, #5f4217); box-shadow: 0 -2px 4px #0009; }
    .first-hem::after { content: ''; position: absolute; inset: 100% 0 auto; height: 40px; background: linear-gradient(#0009, #0000); }
    .first-glow { inset: auto 0 0; height: calc(var(--hem) + 190 * var(--u)); background: radial-gradient(62% 84% at 50% calc(100% - var(--hem) / 2), #ffb45ca6, #ff8a3c4d 40%, #ff8a3c14 74%, #0000); opacity: clamp(0, var(--lit) * ${String(FOLDS)} - var(--i), 1); mix-blend-mode: screen; }
    .first-lamp { left: 50%; bottom: calc(var(--hem) / 2); width: calc(18 * var(--u)); aspect-ratio: 1; translate: -50% 50%; border-radius: 50%; background: radial-gradient(circle at 40% 34%, #d9b98c, #6b4a26 40%, #2c1a0a 78%); box-shadow: 0 0 0 calc(3 * var(--u)) #8f6728, 0 0 0 calc(4 * var(--u)) #3d290c, 0 3px 5px calc(3 * var(--u)) #0008; }
    .first-lamp::after { content: ''; position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle at 46% 42%, #fff, #fff3cf 34%, #ffcf7d 70%, #f0a040); box-shadow: 0 0 calc(12 * var(--u)) calc(3 * var(--u)) #ffb45ccc; opacity: clamp(0, var(--lit) * ${String(FOLDS)} - var(--i), 1); }
    .first-pelmet { inset: 0 0 auto; height: var(--pelmet); background: linear-gradient(#050201cc, #0000 30%, #0000 70%, #050201b3), linear-gradient(#3a1408a6, #3a1408a6), var(--wood) 40% 0 / 1300px 204px; }
    .first-pelmet::before { content: ''; position: absolute; inset: auto 0 0; height: calc(5 * var(--u)); background: linear-gradient(#f3d998, #b98d3e 40%, #5f4217); }
    .first-pelmet::after { content: ''; position: absolute; inset: 100% 0 auto; height: calc(46 * var(--u)); background: linear-gradient(${dark}e6, ${dark}66 40%, #0000); }`
}

export const curtain = () =>
  `<div class="first-curtain" aria-hidden="true">${'<i class="first-fold"><i class="first-velvet"></i><i class="first-sheen"></i><i class="first-hem"></i><i class="first-glow"></i><i class="first-lamp"></i></i>'.repeat(FOLDS)}<i class="first-pelmet"></i></div>`
