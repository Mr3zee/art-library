import type { Tokens } from './src/design/schema.ts'
import { FOLDS, OVERLAP, PIVOT } from './src/world/first/curtain.ts'
import { SHUTTERS } from './src/world/first/looks.ts'

const TITLE = { width: 330, height: 74 }

/** A drawing in the style sheet. Only the signs that end an address or a style are encoded, because each byte is in the first page. */
const inline = (picture: string) => `url("data:image/svg+xml,${picture.replaceAll('"', "'").replace(/[%#<>():]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`)}")`

/** The form of the letters. The gold comes from the fold behind them, see `.first-words i i`. */
function title(): string {
  const picture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(TITLE.width)} ${String(TITLE.height)}"><text x="165" y="50" text-anchor="middle" font-family="Georgia,serif" font-size="46" letter-spacing="2">Art Library</text></svg>`
  return inline(picture)
}

/** The pile of the velvet: short fibers that lie in soft patches, some with the light and some against it. */
function pile(): string {
  const noise = (id: string, frequency: string, alpha: string) => `<filter id="${id}" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .08 0 0 0 0 0 0 0 0 0 .01 ${alpha}"/></filter>`
  const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300">${noise('a', '.7 .16', '0 0 0 1.5 -.55')}${noise('b', '.022 .008', '0 0 0 1.9 -.72')}<rect width="300" height="300" filter="url(#a)"/><rect width="300" height="300" filter="url(#b)"/></svg>`
  return inline(picture)
}

/** The dark air between two folds. */
const VALLEY = '#1e0409'

/**
 * The light on a fold of velvet. The ends of the fibers catch the light where the cloth turns away, so velvet is bright at the sides of a fold and deep in
 * its middle, and it has no line of light, as satin has. Each fold hangs in its own way, and some have a small fold in their front.
 */
function velvet(index: number): string {
  const chance = (salt: number) => Math.abs(Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453) % 1
  const [left, round, right] = [17 + chance(2) * 10, 42 + chance(1) * 16, 73 + chance(3) * 9]
  const stops: [string, number][] = [[VALLEY, 0], ['#4d0b14', left * 0.4], ['#8a1b26', left], ['#76151f', left + 9], ['#64101a', round], ['#7c1721', right - 7], ['#8a1c26', right], ['#4a0a13', right + 13], [VALLEY, 100]]
  if (chance(4) > 0.45) stops.splice(4, 1, ['#500c14', round], ['#741520', round + 6])
  return `linear-gradient(90deg,${stops.map(([color, at]) => `${color} ${at.toFixed(0)}%`).join()})`
}

/** The red velvet curtain of a cinema (P-164, P-169). It is in the page beside the slats, and the ID of the room chooses between them. */
export function curtainStyles(tokens: Tokens): string {
  const rooms = Object.entries(SHUTTERS).filter(([, look]) => look === 'curtain').map(([room]) => `html[data-room='${room}']`)
  const chosen = `:is(${rooms.join(', ')})`
  const folds = Array.from({ length: FOLDS }, (_, index) => `.first-fold:nth-child(${String(index + 1)}) { --i: ${String(index)}; --cloth: ${velvet(index)}; }`).join(' ')
  const dark = tokens['color.shadow']
  return `
    @property --lit { syntax: '<number>'; inherits: true; initial-value: 0; }
    .first-curtain { display: none; }
    ${chosen} .first-curtain { display: block; }
    ${chosen} #first :is(.first-band, .first-shade) { display: none; }
    .first-curtain { --lit: var(--first-progress); --fold: calc(100cqw / ${String(FOLDS)}); --more: calc(${String(OVERLAP.height * 100)}cqh + ${String(OVERLAP.width * 100)}cqw + ${String(OVERLAP.pixels)}px); --hem: calc(46 * var(--u)); --pile: ${pile()}; --title-top: calc(${String(PIVOT * 100)}cqh - ${String(TITLE.height / 2)} * var(--u)); --pelmet: calc(44 * var(--u)); position: absolute; inset: 0; pointer-events: auto; touch-action: none; }
    html[data-motion='full'] .first-curtain { transition: --lit 0.6s cubic-bezier(0.35, 0, 0.2, 1); }
    ${folds}
    .first-fold { top: 0; bottom: 0; --x: calc(var(--i) * var(--fold) - var(--more)); left: var(--x); width: calc(var(--fold) + 2 * var(--more)); transform-origin: 50% ${String(PIVOT * 100)}%; }
    .first-velvet { inset: 0; background: linear-gradient(#0000 55%, #12020480), var(--pile) calc(var(--i) * -71px) calc(var(--i) * 113px), radial-gradient(75cqw 90cqh at calc(50cqw - var(--x)) 40cqh, #0000 30%, #0c010299 100%), var(--cloth) 0 0 / calc(100% - 2 * var(--more)) 100% no-repeat ${VALLEY}; }
    .first-words, .first-words i i { inset: 0; }
    .first-words > .first-fold { filter: drop-shadow(0 1.4px 0 #1c0305) drop-shadow(0 2px 2px #0008); }
    .first-words i i { clip-path: inset(0 calc(var(--more) - 0.4px)); background: linear-gradient(90deg, #2a12044d, #2a120426 22%, #fff3c814 44%, #fff3c814 60%, #2a120426 80%, #2a12044d), linear-gradient(#f3d998, #d0a24e 50%, #8f6728) 0 var(--title-top) / 100% calc(${String(TITLE.height)} * var(--u)) no-repeat; mask: ${title()} calc(50cqw - ${String(TITLE.width / 2)} * var(--u) - var(--x)) var(--title-top) / calc(${String(TITLE.width)} * var(--u)) auto no-repeat; }
    .first-hem { inset: auto 0 0; height: var(--hem); background:
      linear-gradient(90deg, #1a0d02d9, #1a0d0266 14%, #fff0c02e 44%, #1a0d0240 72%, #1a0d02d9),
      repeating-linear-gradient(115deg, #0000 0 2px, #5f421766 2px 3px),
      linear-gradient(#5f4217, #e8c67c 5%, #b98d3e 12%, #5f4217 16%, #a97e36 20%, #c99b4b 45%, #8f6728 80%, #5f4217 84%, #d5ab58 90%, #5f4217); box-shadow: 0 -2px 4px #0009; }
    .first-hem::after { content: ''; position: absolute; inset: 100% 0 auto; height: 40px; background: linear-gradient(#0009, #0000); }
    .first-glow { inset: auto 0 0; height: calc(var(--hem) + 190 * var(--u)); background: radial-gradient(62% 84% at 50% calc(100% - var(--hem) / 2), #ffb45ca6, #ff8a3c4d 40%, #ff8a3c14 74%, #0000); opacity: clamp(0, var(--lit) * ${String(FOLDS)} - var(--i), 1); mix-blend-mode: screen; mask: linear-gradient(90deg, #0000, #000 30%, #000 70%, #0000); }
    .first-lamp { left: 50%; bottom: calc(var(--hem) / 2); width: calc(18 * var(--u)); aspect-ratio: 1; translate: -50% 50%; border-radius: 50%; background: radial-gradient(circle at 40% 34%, #d9b98c, #6b4a26 40%, #2c1a0a 78%); box-shadow: 0 0 0 calc(3 * var(--u)) #8f6728, 0 0 0 calc(4 * var(--u)) #3d290c, 0 3px 5px calc(3 * var(--u)) #0008; }
    .first-lamp::after { content: ''; position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle at 46% 42%, #fff, #fff3cf 34%, #ffcf7d 70%, #f0a040); box-shadow: 0 0 calc(12 * var(--u)) calc(3 * var(--u)) #ffb45ccc; opacity: clamp(0, var(--lit) * ${String(FOLDS)} - var(--i), 1); }
    .first-pelmet { inset: 0 0 auto; height: var(--pelmet); background: linear-gradient(#050201cc, #0000 30%, #0000 70%, #050201b3), linear-gradient(#3a1408a6, #3a1408a6), var(--wood) 40% 0 / calc(1300 * var(--u)) calc(506 * var(--u)); }
    .first-pelmet::before { content: ''; position: absolute; inset: auto 0 0; height: calc(5 * var(--u)); background: linear-gradient(#f3d998, #b98d3e 40%, #5f4217); }
    .first-pelmet::after { content: ''; position: absolute; inset: 100% 0 auto; height: calc(46 * var(--u)); background: linear-gradient(${dark}e6, ${dark}66 40%, #0000); }`
}

export const curtain = () =>
  `<div class="first-curtain" aria-hidden="true">${'<i class="first-fold"><i class="first-velvet"></i><i class="first-hem"></i><i class="first-glow"></i><i class="first-lamp"></i></i>'.repeat(FOLDS)}<i class="first-words">${'<i class="first-fold"><i></i></i>'.repeat(FOLDS)}</i><i class="first-pelmet"></i></div>`
