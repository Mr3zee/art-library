import design from '../../web/src/design/warm-study.design.json' with { type: 'json' }

/** The colors of the room. The site takes all of its colors from them, so a change of the design changes the site too. */
const tokens = design.tokens
type Rgb = [number, number, number]

const parse = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb
const format = (color: Rgb) => `#${color.map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`
/** @param share how much of the second color, from 0 to 1 */
const mix = (one: string, two: string, share: number) => {
  const [a, b] = [parse(one), parse(two)]
  return format(a.map((part, index) => part + ((b[index] ?? 0) - part) * share) as Rgb)
}

export interface Palette {
  /** The page */
  paper: string
  /** An index card on the page */
  card: string
  /** Behind code */
  code: string
  ink: string
  faded: string
  /** Links, the tab of the current page */
  accent: string
  /** The text on the accent */
  onAccent: string
  brass: string
  warning: string
  /** The thin blue lines and the red line of an index card. They are decoration. */
  rule: string
  margin: string
  edge: string
  focus: string
}

export const light: Palette = {
  paper: tokens['color.paper.light'],
  card: mix(tokens['color.paper.card'], '#ffffff', 0.45),
  code: mix(tokens['color.paper.light'], tokens['color.paper.base'], 0.75),
  ink: tokens['color.ink.print'],
  faded: tokens['color.ink.pencil'],
  accent: tokens['color.shade.base'],
  onAccent: tokens['color.paper.light'],
  brass: tokens['color.brass.dark'],
  warning: tokens['color.ink.stamp'],
  rule: tokens['color.paper.rule'],
  margin: tokens['color.paper.margin'],
  edge: tokens['color.paper.dark'],
  focus: tokens['color.brass.dark'],
}

/** The lamp is off: the night of the room, and the paper is only the color of the words. */
const night = mix(tokens['color.night'], tokens['color.shadow'], 0.55)
export const dark: Palette = {
  paper: night,
  card: mix(night, tokens['color.night'], 0.45),
  code: mix(night, tokens['color.shadow'], 0.45),
  ink: tokens['color.paper.base'],
  faded: tokens['color.paper.dark'],
  accent: tokens['color.ink.gold'],
  onAccent: tokens['color.night-ink.print'],
  brass: tokens['color.ink.gold'],
  warning: mix(tokens['color.paper.margin'], '#ffffff', 0.35),
  rule: mix(night, tokens['color.night-paper.rule'], 0.6),
  margin: tokens['color.night-paper.margin'],
  edge: mix(night, tokens['color.night-paper.rule'], 0.45),
  focus: tokens['color.focus'],
}

/** The pairs of a text and its background, with the lowest contrast of WCAG 2. */
export const PAIRS: [keyof Palette, keyof Palette, number][] = [
  ['ink', 'paper', 7], ['ink', 'card', 7], ['ink', 'code', 7],
  ['faded', 'paper', 4.5], ['faded', 'card', 4.5], ['faded', 'code', 4.5],
  ['accent', 'paper', 4.5], ['accent', 'card', 4.5], ['accent', 'code', 4.5],
  ['brass', 'paper', 4.5], ['brass', 'card', 4.5],
  ['warning', 'paper', 4.5], ['warning', 'card', 4.5],
  ['onAccent', 'accent', 4.5],
  // The mark of the keyboard isn't a text.
  ['focus', 'paper', 3], ['focus', 'card', 3],
]

function luminance(hex: string) {
  const [red = 0, green = 0, blue = 0] = parse(hex).map((part) => {
    const share = part / 255
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

export function contrast(one: string, two: string) {
  const [low = 0, high = 0] = [luminance(one), luminance(two)].sort((a, b) => a - b)
  return (high + 0.05) / (low + 0.05)
}

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
const variables = (palette: Palette) => Object.entries(palette).map(([name, color]) => `--${kebab(name)}: ${String(color)};`).join(' ')

export const paletteCss = `:root { color-scheme: light dark; ${variables(light)} }
@media (prefers-color-scheme: dark) { :root { ${variables(dark)} } }
@media print { :root { ${variables({ ...light, paper: '#ffffff', card: '#ffffff', code: '#ffffff', ink: '#000000' })} } }
`
