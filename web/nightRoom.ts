import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'
import type { Tokens } from './src/design/schema.ts'
import { parseDesign } from './src/design/validate.ts'
import { createRoom } from './src/world/room.ts'

/** The default of `BookcaseShape` in `shared/client`. A wrong copy is only a small jump when the 3D room appears. */
const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, cartBoardMm: 186 }

/**
 * Puts a picture of the dark room into the page: the furniture as shapes, and a lamp that warms up. It is there with
 * the first paint, before the scripts, and the 3D room appears over it at the same place.
 */
export function nightRoom(): Plugin {
  // The values go into the HTML of the page, so only a valid design is safe.
  const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('src/design/warm-study.design.json', import.meta.url), 'utf8')))
  return {
    name: 'night-room',
    transformIndexHtml: (html) => html.replace('<!-- night-room -->', `${styles(tokens)}\n    ${picture(tokens, 'wide')}\n    ${picture(tokens, 'narrow')}`),
  }
}

function styles(tokens: Tokens): string {
  const breath = `${String(tokens['motion.lamp'] / 2)}ms`
  return `<style>
      html { background: ${tokens['color.night']}; }
      .night { position: fixed; inset: 0; width: 100%; height: 100%; }
      .night-narrow { display: none; }
      .night-lamp { animation: night-lamp ${breath} ease-in-out infinite alternate; }
      @keyframes night-lamp { from { opacity: 0.12; } to { opacity: 0.5; } }
      @media (max-aspect-ratio: 5/4) { .night-wide { display: none; } .night-narrow { display: block; } }
      @media (prefers-reduced-motion: reduce) { .night-lamp { animation: none; opacity: 0.3; } }
    </style>`
}

function picture(tokens: Tokens, kind: 'wide' | 'narrow'): string {
  const room = createRoom(SHAPE, tokens)
  const y = (value: number) => room.height - value
  const box = (left: number, bottom: number, right: number, top: number, opacity: number) =>
    `<rect x="${left.toFixed(0)}" y="${y(top).toFixed(0)}" width="${(right - left).toFixed(0)}" height="${(top - bottom).toFixed(0)}" fill-opacity="${String(opacity)}"/>`
  const { bookcase, opening, cart, lamp } = room
  const boards = room.bays.flatMap(({ left, right }) =>
    Array.from({ length: room.visibleRows }, (_, row) => box(left, opening.bottom + row * room.row + room.plank, right, opening.bottom + (row + 1) * room.row, 0.55)),
  )
  const cartTop = room.floor + 36 + cart.rows * room.row
  const posts = [cart.left, cart.right - 13].map((x) => box(x, room.floor, x + 13, cartTop, 0.5))
  const decks = Array.from({ length: cart.rows }, (_, row) => box(cart.left, room.floor + 36 + row * room.row, cart.right, room.floor + 36 + row * room.row + room.plank, 0.5))
  const shade = y(room.height - 74)
  return `<svg class="night night-${kind}" viewBox="0 0 ${room.width.toFixed(0)} ${room.height.toFixed(0)}" preserveAspectRatio="${kind === 'wide' ? 'xMidYMid meet' : 'xMinYMid slice'}" fill="${tokens['color.shadow']}" aria-hidden="true"><defs><radialGradient id="glow-${kind}"><stop offset="0" stop-color="${tokens['color.light']}" stop-opacity="0.75"/><stop offset="1" stop-color="${tokens['color.light']}" stop-opacity="0"/></radialGradient></defs>${box(-3000, -900, 4500, room.floor, 0.55)}${box(-3000, room.floor, 4500, room.floor + 300, 0.3)}${box(bookcase.left, bookcase.bottom, bookcase.right, bookcase.top, 0.42)}${boards.join('')}${posts.join('')}${decks.join('')}<circle class="night-lamp" cx="${lamp.x.toFixed(0)}" cy="${shade.toFixed(0)}" r="190" fill="url(#glow-${kind})" fill-opacity="1"/><path d="M${(lamp.x - 60).toFixed(0)} ${shade.toFixed(0)}q14-42 47-44h26q33 2 47 44z" fill-opacity="0.8"/></svg>`
}
