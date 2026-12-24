// Sketch code, not product code. The marks of the platforms: a code of 1 to 4 characters. No code is used twice.
import * as P from './paint.js'

/** The groups have one color each. `c` is the plate, and `ink` is the code. */
export const GROUPS = {
  play: { name: 'PlayStation', c: '#1650b0', ink: '#ffffff' }, xbox: { name: 'Xbox', c: '#1c7a22', ink: '#ffffff' }, home: { name: 'Nintendo, at the television', c: '#c4141f', ink: '#ffffff' },
  hand: { name: 'Nintendo, in the hand', c: '#6a3fa0', ink: '#ffffff' }, pc: { name: 'PC and its stores', c: '#2c2f35', ink: '#f2c84a' }, phone: { name: 'Phone stores', c: '#0d6f78', ink: '#ffffff' }, other: { name: 'Other: the user writes 2 or 3', c: '#f0e8d4', ink: '#2a1c12' },
}
/** The set: [code, name, group]. */
export const CODES = [
  ['PS1', 'PlayStation', 'play'], ['PS2', 'PlayStation 2', 'play'], ['PS3', 'PlayStation 3', 'play'], ['PS4', 'PlayStation 4', 'play'], ['PS5', 'PlayStation 5', 'play'], ['PSP', 'PSP', 'play'], ['PSV', 'PS Vita', 'play'],
  ['X', 'Xbox', 'xbox'], ['X360', 'Xbox 360', 'xbox'], ['X1', 'Xbox One', 'xbox'], ['XS', 'Xbox Series', 'xbox'],
  ['NES', 'NES', 'home'], ['SNES', 'Super NES', 'home'], ['N64', 'Nintendo 64', 'home'], ['GC', 'GameCube', 'home'], ['WII', 'Wii', 'home'], ['WIIU', 'Wii U', 'home'], ['NS', 'Switch', 'home'], ['NS2', 'Switch 2', 'home'],
  ['GB', 'Game Boy', 'hand'], ['GBC', 'Game Boy Color', 'hand'], ['GBA', 'Game Boy Advance', 'hand'], ['DS', 'Nintendo DS', 'hand'], ['3DS', 'Nintendo 3DS', 'hand'],
  ['PC', 'PC, no store', 'pc'], ['STM', 'Steam', 'pc'], ['GOG', 'GOG', 'pc'], ['EPIC', 'Epic Games', 'pc'], ['ITCH', 'itch.io', 'pc'], ['BNET', 'Battle.net', 'pc'], ['UBI', 'Ubisoft', 'pc'], ['EA', 'EA app', 'pc'], ['MS', 'Microsoft Store', 'pc'],
  ['IOS', 'App Store', 'phone'], ['GPL', 'Google Play', 'phone'],
]
if (new Set(CODES.map(([c]) => c)).size !== CODES.length) throw new Error('A code is used twice')
/** The code that the room proposes for a platform of the user: the first free one of 2 or 3 characters from its name. */
export function propose(name, taken = CODES.map(([c]) => c)) {
  const t = [...name.toUpperCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)); const tries = [t.slice(0, 3).join(''), t.slice(0, 2).join('')]
  for (let i = 2; i < t.length; i++) tries.push(t[0] + t[1] + t[i]); for (let i = 2; i < 10; i++) tries.push(`${t[0] ?? 'O'}${i}`)
  return tries.find((c) => c.length >= 2 && !taken.includes(c))
}
export const FACE = 'Avenir Next Condensed'
/** Characters of 14.2 mm are more than 11 px in a window of 1150 × 650, also on a shelf that is 88 mm behind the front of the room. */
export const SIZE = 14.2
const LINE = SIZE * 0.79
export const plateLength = (code) => code.length * LINE + 4.4
const plate = (x, w, h, g) => { x.fillStyle = g.c; x.beginPath(); x.roundRect(0.15, 0.15, w - 0.3, h - 0.3, 2); x.fill(); x.strokeStyle = g.c === '#f0e8d4' ? '#8a7a5e' : 'rgba(255,255,255,.55)'; x.lineWidth = 0.35; x.beginPath(); x.roundRect(0.6, 0.6, w - 1.2, h - 1.2, 1.6); x.stroke() }
/** A character keeps its height. A wide one becomes narrower, so it stays inside the plate. */
const letter = (x, c, a, b, room, size, ink) => { x.font = `700 ${size}px "${FACE}"`; const w = x.measureText(c).width; x.save(); x.translate(a, b); x.scale(Math.min(1, room / w), 1); P.text(x, c, 0, size * 0.05, size, FACE, ink, 'center', 700); x.restore() }
/** The mark of a standing case: the characters are upright, and each one is below the one before. */
export function stacked(x, code, group, w) { const g = GROUPS[group]; const h = plateLength(code); plate(x, w, h, g); [...code].forEach((c, i) => letter(x, c, w / 2, 2.2 + (i + 0.5) * LINE, w - 1.7, SIZE, g.ink)); return h }
/** The other test: the code goes along the spine, so the thickness of the case limits the size of the characters. */
export function along(x, code, group, w) { const g = GROUPS[group]; const size = Math.min(SIZE, (w - 1.8) / 0.72); const h = code.length * size * 0.5 + 6; plate(x, w, h, g); x.save(); x.translate(w / 2, h / 2); x.rotate(Math.PI / 2); P.text(x, code, 0, size * 0.05, size, FACE, g.ink, 'center', 700, size * 0.02); x.restore(); return h }
/** The mark of a lying case, of a front, and of a card: one line. `h` is the height of the plate. It returns the width. */
export function inline(x, code, group, a, b, h, size = Math.min(SIZE, h * 1.28)) { const g = GROUPS[group]; x.font = `700 ${size}px "${FACE}"`; const w = x.measureText(code).width + size * 0.5; x.save(); x.translate(a, b); plate(x, w, h, g); P.text(x, code, w / 2, h / 2 + size * 0.04, size, FACE, g.ink, 'center', 700); x.restore(); return w }
/** The codes of the platforms of the sketches. */
export const CODE_OF = { ps1: ['PS1', 'play'], ps2: ['PS2', 'play'], ps3: ['PS3', 'play'], ps4: ['PS4', 'play'], ps5: ['PS5', 'play'], psp: ['PSP', 'play'], xbox: ['X', 'xbox'], x360: ['X360', 'xbox'], xone: ['X1', 'xbox'], cube: ['GC', 'home'], wii: ['WII', 'home'], wiiu: ['WIIU', 'home'], switch: ['NS', 'home'], switch2: ['NS2', 'home'], ds: ['DS', 'hand'], pocket: ['GB', 'hand'], cart: ['SNES', 'home'], pc: ['PC', 'pc'], pcbox: ['PC', 'pc'], steam: ['STM', 'pc'], other: [propose('Amiga'), 'other'] }
