import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'
import type { Tokens } from './src/design/schema.ts'
import { parseDesign } from './src/design/validate.ts'
import { MATCH, PICTURES, SLATS } from './src/world/first/pictures.ts'
import { createRoom, type Room } from './src/world/room.ts'

/** The same as in `nightRoom.ts`. */
const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, cartBoardMm: 186 }
const NAMES = ['a', 'b', 'c'] as const

/**
 * Three prototypes of the first picture, for a choice by eye: `?first=a`, `b`, or `c`. They are only in a page with the
 * demo data, because the page of the gateway allows no script in the HTML. The chosen one needs no script there.
 */
export function firstPicture(): Plugin {
  const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('src/design/warm-study.design.json', import.meta.url), 'utf8')))
  let isDemo = false
  return {
    name: 'first-picture',
    configResolved: (config) => {
      const gateway: unknown = process.env['VITE_GATEWAY'] ?? config.env['VITE_GATEWAY']
      isDemo = gateway === 'demo' || (gateway === undefined && config.command === 'serve')
    },
    transformIndexHtml: (html) => (isDemo ? html.replace('<!-- first-picture -->', demo(tokens)) : html.replace(/\s*<!-- first-picture -->/, '')),
  }
}

/** The parts of the page for each prototype. */
export function drawFirst(tokens: Tokens): Record<(typeof NAMES)[number], string> {
  const room = createRoom(SHAPE, tokens)
  const base = baseStyles(room, tokens)
  return {
    a: `<style>${base}${lampStyles(room, tokens)}</style><div id="first" class="first-a" data-phase="load" aria-hidden="true"><i class="first-picture"></i><i class="first-lamp"><i class="first-halo"></i><i class="first-bulb"></i></i></div>`,
    b: `<style>${base}${shutterStyles(tokens)}</style><div id="first" class="first-b" data-phase="load" aria-hidden="true"><i class="first-shutter"><i class="first-leaks"></i>${plate(tokens)}<i class="first-rail">${pull(tokens)}</i></i></div>`,
    c: `<style>${base}${matchStyles(room, tokens)}</style><div id="first" class="first-c" data-phase="load" aria-hidden="true"><i class="first-picture"></i>${match(tokens)}</div>`,
  }
}

function demo(tokens: Tokens): string {
  const parts = drawFirst(tokens)
  return `${NAMES.map((name) => `<template id="first-${name}">${parts[name]}</template>`).join('')}<script>{
      const part = document.getElementById('first-' + new URLSearchParams(location.search).get('first'))
      if (part) {
        for (const night of document.querySelectorAll('.night')) night.remove()
        document.currentScript.after(part.content.cloneNode(true))
      }
    }</script>`
}

const image = (name: string) => `url(data:image/webp;base64,${readFileSync(new URL(`src/world/first/${name}.webp`, import.meta.url)).toString('base64')})`
const round = (value: number) => String(Math.round(value * 100) / 100)

/**
 * The style sheet does the same as `frameRoom`: `--s` is one millimeter of the bookcase front, and `--x` and `--y` are the
 * left and the upper edge of the room in the window.
 */
function baseStyles(room: Room, tokens: Tokens): string {
  const side = tokens['size.stile'] + tokens['size.margin']
  const readable = (tokens['scene.min-spine-text'] / tokens['size.spine-text.min']) * room.width
  return `
      #first, #first i { position: absolute; display: block; }
      #first { position: fixed; inset: 0; z-index: 5; overflow: clip; pointer-events: none; container-type: size; }
      #first > * {
        --s: min(100cqh / ${round(room.height)}, 100cqw / ${round(room.width)});
        --x: calc(50cqw - ${round(room.width / 2)} * var(--s));
        --y: calc((100cqh - ${round(room.height)} * var(--s)) * 0.64);
      }
      ${narrow(room, readable)} {
        #first > * { --s: min(100cqh / ${round(room.height)}, 100cqw / ${round(room.bayWidth + 2 * side)}); --x: 0px; }
      }`
}

const narrow = (room: Room, readable: number) => `@media (max-width: ${round(readable)}px) and (max-aspect-ratio: ${round(room.width)}/${round(room.height)})`
const narrowOf = (room: Room, tokens: Tokens) => narrow(room, (tokens['scene.min-spine-text'] / tokens['size.spine-text.min']) * room.width)

function pictureStyles(room: Room, tokens: Tokens, light: 'night' | 'match'): string {
  const place = (kind: 'wide' | 'narrow') => {
    const { left, right, bottom, top } = PICTURES[kind].area
    return `left: calc(var(--x) + ${round(left)} * var(--s)); top: calc(var(--y) + ${round(room.height - top)} * var(--s)); width: calc(${round(right - left)} * var(--s)); height: calc(${round(top - bottom)} * var(--s)); background-image: ${image(`${light}-${kind}`)};`
  }
  return `
      .first-picture { background-size: 100% 100%; ${place('wide')} }
      ${narrowOf(room, tokens)} { .first-picture { ${place('narrow')} } }`
}

function lampStyles(room: Room, tokens: Tokens): string {
  // The lower edge of the shade, see `LampObject`.
  const y = 74 + 3
  return `${pictureStyles(room, tokens, 'night')}
      html { background: #0a2126; }
      .first-picture { transition: opacity 0.6s ease-in-out; }
      .first-lamp { left: calc(var(--x) + ${round(room.lamp.x)} * var(--s)); top: calc(var(--y) + ${round(y)} * var(--s)); opacity: 0.6; transition: opacity 1.4s ease-out; }
      .first-halo { width: calc(900 * var(--s)); height: calc(900 * var(--s)); left: calc(-450 * var(--s)); top: calc(-430 * var(--s)); background: radial-gradient(closest-side, #ffb96a80, #ffad5c4d 12%, #ff9f4a26 32%, #ff96400f 62%, #ff964000); animation: first-breath 2.6s ease-in-out infinite alternate; }
      .first-bulb { width: calc(116 * var(--s)); height: calc(22 * var(--s)); left: calc(-58 * var(--s)); top: calc(-13 * var(--s)); background: radial-gradient(closest-side, #fff3da, #ffc97f 22%, #f09a48cc 50%, #b8561800); animation: first-breath 2.6s ease-in-out infinite alternate; }
      @keyframes first-breath { from { opacity: 0.4; } to { opacity: 1; } }
      ${narrowOf(room, tokens)} { .first-lamp { left: 100cqw; } .first-bulb { display: none; } .first-halo { scale: 1.5; } }
      [data-phase='room'] .first-lamp { opacity: 1; }
      :is([data-phase='room'], [data-phase='lit'], [data-phase='desk'], [data-phase='dark'], [data-phase='list']) .first-picture { opacity: 0; }
      [data-phase='lit'] .first-lamp { animation: first-catch 0.8s ease-out forwards; }
      [data-phase='lit'] .first-picture { transition-duration: 0.45s; }
      @keyframes first-catch { 28% { opacity: 1; } to { opacity: 0; } }
      :is([data-phase='desk'], [data-phase='dark'], [data-phase='list']) .first-lamp { opacity: 0; transition-duration: 0.35s; }
      ${calm("#first :is(.first-halo, .first-bulb) { animation: none; opacity: 0.6; } #first[data-phase='lit'] .first-lamp { animation: none; opacity: 0; transition-duration: 0.4s; } .first-picture { transition-duration: 0.4s; }")}`
}

/** The setting of the system, and "Calm" in the drawer as soon as the script knows it. */
const calm = (rules: string) => `@media (prefers-reduced-motion: reduce) { html:not([data-motion='full']) { ${rules} } }
      html[data-motion='reduced'] { ${rules} }`

function shutterStyles(tokens: Tokens): string {
  const slat = SLATS.height
  const tile = `${String(SLATS.width)}px ${String(SLATS.count * slat)}px`
  const wood = image('slats')
  const dark = tokens['color.shadow']
  // From above: the gap, the lit upper edge, the round front, and the shade before the next gap.
  const form = `repeating-linear-gradient(to top, #050201 0, #050201 2px, ${dark}e6 3px, ${dark}99 9px, ${dark}40 18px, ${dark}14 25px, #ffdca81f 30px, #ffe6bf59 32px, ${dark}66 33.2px, #050201 ${String(slat)}px)`
  return `
      html { background: #0c0704; }
      .first-shutter { inset: -60px 0 0; background: radial-gradient(120% 90% at 62% 30%, #0a04002e 0, #0a040073 55%, #080300cc 100%), ${form} 0 100% / 100% auto, ${wood} 50% 100% / ${tile}; background-blend-mode: normal, normal, normal; padding-bottom: 0; box-shadow: 0 26px 60px 10px #000c; will-change: transform; }
      .first-leaks { inset: 0; background: repeating-linear-gradient(to top, #ffce8a 0, #ffdca6 1.4px, #ff9f45b0 2.4px, #ff9a3c4d 5px, #ff9a3c1f 11px, #0000 19px, #0000 29px, #ff9a3c40 32px, #ffb35c ${String(slat)}px); mask: radial-gradient(70% 80% at 60% 42%, #000, #0006 45%, #0000 100%); opacity: 0.3; transition: opacity 1.4s ease-out; animation: first-leak 3s ease-in-out infinite alternate; }
      @keyframes first-leak { from { filter: opacity(0.55); } to { filter: opacity(1); } }
      [data-phase='room'] .first-leaks { opacity: 1; }
      .first-plate { position: absolute; left: 50%; top: 47%; width: max(250px, 15cqw); aspect-ratio: 250 / 74; translate: -50% -50%; filter: drop-shadow(0 3px 3px #000b); }
      .first-rail { inset: auto 0 0; height: max(58px, 3.4cqw); background: linear-gradient(#050201 0, #ffe2b566 2px, #ffdca820 6px, ${dark}22 40%, ${dark}a6 90%, #050201), ${wood} 30% 0 / ${tile}; box-shadow: 0 -3px 6px #000a; }
      .first-pull { position: absolute; left: 50%; top: 24%; width: max(132px, 7.7cqw); aspect-ratio: 132 / 34; translate: -50% 0; filter: drop-shadow(0 4px 3px #000a); }
      :is([data-phase='lit'], [data-phase='desk'], [data-phase='dark']) .first-shutter { animation: first-lift 0.95s forwards; }
      @keyframes first-lift { 0% { transform: none; animation-timing-function: ease-out; } 9% { transform: translateY(5px); animation-timing-function: cubic-bezier(0.5, 0, 0.35, 1); } 100% { transform: translateY(calc(-100% - 80px)); } }
      .first-shutter { transition: opacity 0.4s; }
      [data-phase='list'] .first-shutter { opacity: 0; }
      ${calm("#first .first-leaks { animation: none; } #first:not([data-phase='load'], [data-phase='room']) .first-shutter { animation: none; opacity: 0; }")}`
}

function brass(id: string, tokens: Tokens): string {
  return `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="#e8c67c"/><stop offset=".18" stop-color="${tokens['color.brass.base']}"/><stop offset=".55" stop-color="#8f6728"/><stop offset=".8" stop-color="#a97e36"/><stop offset="1" stop-color="${tokens['color.brass.dark']}"/></linearGradient>`
}

function plate(tokens: Tokens): string {
  const screws = [14, 236].map((x) => `<circle cx="${String(x)}" cy="37" r="4.2" fill="#c99b4b" stroke="#4d3510"/><path d="M${String(x - 3)} 35l6 4" stroke="#3a260a" stroke-width="1.4"/>`).join('')
  const text = (y: number, fill: string) => `<text x="125" y="${String(y)}" text-anchor="middle" font-family="Georgia,serif" font-size="25" letter-spacing="2" fill="${fill}">Art Library</text>`
  return `<svg class="first-plate" viewBox="0 0 250 74"><defs>${brass('first-brass', tokens)}</defs><rect x="1" y="1" width="248" height="72" rx="7" fill="url(#first-brass)" stroke="#3d290c"/><rect x="25.500" y="8.500" width="199" height="57" rx="3" fill="none" stroke="#4d3510" stroke-opacity=".7"/><path d="M26 66.500h198" stroke="#f3d998" stroke-opacity=".5"/>${screws}${text(47, '#f3d99899')}${text(46, '#2c1c07')}</svg>`
}

function pull(tokens: Tokens): string {
  return `<svg class="first-pull" viewBox="0 0 132 34"><defs>${brass('first-cup', tokens)}</defs><path d="M2 3q0-2 2-2h124q2 0 2 2v3q-4 26-40 27H42Q6 32 2 6z" fill="url(#first-cup)" stroke="#3d290c"/><path d="M8 7h116" stroke="#f6e0a8" stroke-opacity=".7"/><path d="M30 31q36 3 72 0" stroke="#2a1a05" stroke-width="3" stroke-opacity=".6" fill="none"/></svg>`
}

function matchStyles(room: Room, tokens: Tokens): string {
  /** The place on the plane of the bookcase front that is behind the flame. */
  const place = (kind: 'wide' | 'narrow') => {
    const { x, y, z } = MATCH[kind]
    const { width, height } = PICTURES[kind].window
    const view = kind === 'wide' ? { x: room.width / 2, height: room.height } : { x: Math.max(width / (width / 522) / 2, 261), height: (height / width) * 522 }
    const middle = view.height / 2 - (view.height - room.height) * 0.36
    const distance = view.height / 2 / Math.tan((tokens['scene.lens'] * Math.PI) / 360)
    const share = distance / (distance - z)
    return `left: calc(var(--x) + ${round(view.x + (x - view.x) * share)} * var(--s)); top: calc(var(--y) + ${round(room.height - (middle + (y - middle) * share))} * var(--s));`
  }
  return `${pictureStyles(room, tokens, 'match')}
      html { background: #020303; }
      .first-picture { transition: opacity 0.6s; animation: first-flare 0.7s ease-out; }
      @keyframes first-flare { from { opacity: 0.25; } 35% { opacity: 1; filter: brightness(1.7); } to { filter: none; } }
      .first-match { position: absolute; overflow: visible; width: 1px; height: 1px; ${place('wide')} }
      ${narrowOf(room, tokens)} { .first-match { ${place('narrow')} } }
      .first-fire { transform-origin: 0 6px; animation: first-flicker 1.7s ease-in-out infinite; transition: scale 0.16s ease-in, opacity 0.16s; }
      .first-shine { animation: first-shine 1.1s ease-in-out infinite alternate; }
      .first-stick { transition: opacity 0.7s 0.15s, translate 0.8s 0.1s ease-in; }
      .first-smoke { opacity: 0; }
      @keyframes first-flicker { 0%, 100% { transform: none; } 18% { transform: skewX(-3deg) scaleY(1.05); } 37% { transform: skewX(2deg) scale(0.97, 0.94); } 55% { transform: skewX(4deg) scaleY(1.08); } 78% { transform: skewX(-2deg) scale(1.03, 0.97); } }
      @keyframes first-shine { from { opacity: 0.75; } to { opacity: 1; } }
      @keyframes first-smoke { 0% { opacity: 0; transform: translateY(4px) scaleX(0.6); } 25% { opacity: 0.5; } 100% { opacity: 0; transform: translateY(-50px) scaleX(1.6); } }
      #first:not([data-phase='load']) .first-picture { opacity: 0; }
      :is([data-phase='lit'], [data-phase='desk'], [data-phase='dark'], [data-phase='list']) :is(.first-fire, .first-shine) { opacity: 0; scale: 0.3; animation: none; }
      :is([data-phase='lit'], [data-phase='desk'], [data-phase='dark'], [data-phase='list']) .first-stick { opacity: 0; translate: 6px 60px; }
      [data-phase='desk'] .first-stick { transition: opacity 0.2s; translate: none; }
      :is([data-phase='lit'], [data-phase='dark']) .first-smoke { animation: first-smoke 1.3s ease-out; }
      ${calm("#first :is(.first-picture, .first-fire, .first-shine, .first-smoke) { animation: none; scale: none; } #first .first-stick { translate: none; }")}`
}

function match(tokens: Tokens): string {
  const light = tokens['color.light']
  return `<svg class="first-match" viewBox="0 0 1 1"><defs><radialGradient id="first-shine"><stop stop-color="#ffc877" stop-opacity=".5"/><stop offset=".2" stop-color="#ff9d42" stop-opacity=".2"/><stop offset="1" stop-color="#ff8a2a" stop-opacity="0"/></radialGradient><linearGradient id="first-flame" x2="0" y2="1"><stop stop-color="#ff9a35" stop-opacity=".2"/><stop offset=".35" stop-color="#ffc564"/><stop offset=".72" stop-color="#fff2cf"/><stop offset=".92" stop-color="#ffb04e" stop-opacity=".8"/><stop offset="1" stop-color="#4f7fd0" stop-opacity=".5"/></linearGradient><linearGradient id="first-wood" x1="0" y1="0" x2=".3" y2="1"><stop stop-color="#17100b"/><stop offset=".13" stop-color="#2a1a10"/><stop offset=".2" stop-color="${light}"/><stop offset=".55" stop-color="#a8763f"/><stop offset="1" stop-color="#3a2210" stop-opacity="0"/></linearGradient></defs><circle class="first-shine" r="120" fill="url(#first-shine)"/><g class="first-stick"><path d="M-2.200 9.500L1.800 8L44 128l-4.500 1.500z" fill="url(#first-wood)"/><ellipse cy="8" rx="3.400" ry="4.600" fill="#1b110c" transform="rotate(-20 0 8)"/></g><path class="first-fire" d="M0-32C2-20 9.500-11 8.500 1C8 8.500 4 12 0 12S-8 8.500-8.500 1C-9-9-2-17 0-32z" fill="url(#first-flame)"/><path class="first-smoke" d="M0 2c-7-14 8-20 1-36s6-20 2-34" fill="none" stroke="#b9bcc2" stroke-width="3" stroke-linecap="round" stroke-opacity=".5"/></svg>`
}
