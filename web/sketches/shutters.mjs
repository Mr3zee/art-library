/* global process, console, URL */
// Sketch code, not product code. A shutter for each room. It draws the shutter of the product (`firstPicture.ts`) with other styles, so each option uses the same
// parts and the same motion: node sketches/shutters.mjs OUT.jpg BOOKS.jpg FILMS.jpg GAMES.jpg
import { readFileSync } from 'node:fs'
import { launch, prepare } from '../scale/silent.ts'
import { drawShutter } from '../firstPicture.ts'
import { parseDesign } from '../src/design/validate.ts'
import { BANDS, placeCloth } from '../src/world/first/roll.ts'

const [out, ...rooms] = process.argv.slice(2)
const picture = (path) => `url(data:image/jpeg;base64,${readFileSync(path).toString('base64')})`
const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('../src/design/warm-study.design.json', import.meta.url), 'utf8')))
const base = drawShutter(tokens, false)
const SHARE = 0.62
/** An SVG in a style, in place of the brass plate or the brass pull. */
const svg = (w, h, body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`)}") 50% 50% / contain no-repeat`
const swap = (name, w, h, body, u, more = '') => `#first .${name} { width: calc(${u} * var(--u)); aspect-ratio: ${w / h}; background: ${svg(w, h, body)}; ${more} } #first .${name} > * { display: none; }`
const metal = (id, a, b, c) => `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset=".5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>`
const SILVER = metal('m', '#f4f7f8', '#b4bbbf', '#838b90')
const BRASS = metal('m', '#f0d38a', '#b98d3e', '#6f4f1c')
const gauge = (plate, slot, fill, knob) => `#first .first-gauge { background: ${plate}; box-shadow: 0 0 0 1px #0008, 0 1px 0 1px #fff3; } #first .first-slot { background: ${slot}; } #first .first-fill::before { background: ${fill}; } #first .first-knob::after { background: ${knob}; }`
const folds = (() => { let x = 0; const stops = []; for (let i = 0; i < 9; i++) { const w = [62, 44, 71, 52, 39, 66, 48, 58, 60][i]; for (const [p, c] of [[0, '#1c0407'], [0.16, '#4b0d14'], [0.42, '#8d2027'], [0.55, '#a93034'], [0.7, '#7a1a21'], [0.92, '#33080d'], [1, '#1c0407']]) stops.push(`${c} ${(x + p * w).toFixed(1)}px`); x += w } return `repeating-linear-gradient(90deg, ${stops.join(', ')})` })()
const lamps = Array.from({ length: 12 }, (_, i) => { const on = (i + 0.5) / 12 < SHARE; const at = `${((i + 0.5) / 12) * 100}%`; return `radial-gradient(ellipse calc(17 * var(--u)) calc(15 * var(--u)) at ${at} 62%, ${on ? '#fffbe8 0 26%, #ffc864 48%, #7a4a1a 74%, #120804 78%' : '#4a3420 0 30%, #2b1c11 60%, #6b5232 74%, #120804 78%'}, #0000 82%)` }).join(', ')
const beams = Array.from({ length: 12 }, (_, i) => (i + 0.5) / 12 < SHARE ? `radial-gradient(ellipse 7cqw 44cqh at ${((i + 0.5) / 12) * 100}% 102%, #ffcf7a66, #ffcf7a1f 55%, #0000 75%)` : '').filter(Boolean).join(', ')
/** Five vents, one on each slat, in two groups. */
const ventRow = (x) => `<rect x="${x}" y="13" width="150" height="6.5" rx="3.2" fill="#c4202f"/><path d="M${x + 3} 13.6h144" stroke="#ff9a94" stroke-width="1.2" stroke-linecap="round"/><path d="M${x + 2} 20.2h146" stroke="#160204" stroke-width="3.4" stroke-linecap="round"/>`
const vents = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="34">${ventRow(170)}${ventRow(680)}</svg>`)}")`
const OPTIONS = [
  { room: 0, name: 'Books: the shutter of today', line: 'Oak slats and a brass plate. The knob runs in the slot of the rail.', css: '' },
  { room: 1, name: 'Films A  Walnut tambour (recommended)', line: 'Thin round slats, as the doors of a cabinet of the 1960s. The orange knob runs in the slot of the rail.', css: `
    #first .first-slats { background: radial-gradient(120% 90% at 62% 30%, #0a040000, #0a040066 60%, #080300b0), repeating-linear-gradient(to top, #060201 0, #1c0c05e6 2px, #2a120699 5px, #ffc99022 11px, #ffd9a83d 13px, #1a0a0499 16px, #060201 17px), linear-gradient(#5d2d14d0, #5d2d14d0), var(--wood) 50% 100% / 1300px 204px; }
    #first .first-rail { background: linear-gradient(#050201, #ffd2a055 2px, #ffd0a01a 6px, #1a0a0422 40%, #1a0a04a6 92%, #050201), linear-gradient(#54280fd0, #54280fd0), var(--wood) 30% 0 / 1300px 204px; }
    ${swap('first-plate', 250, 74, `<defs>${BRASS}</defs><path d="M37 1h176a36 36 0 0 1 0 72H37a36 36 0 0 1 0-72z" fill="url(#m)" stroke="#3d290c"/><path d="M38 8h174a29 29 0 0 1 0 58H38a29 29 0 0 1 0-58z" fill="#2a120a"/><text x="125" y="46" text-anchor="middle" font-family="Futura,Avenir Next" font-size="25" letter-spacing="1" fill="#f3ddb0">Art Library</text>`, 260)}
    ${swap('first-pull', 200, 34, `<defs>${BRASS}</defs><path d="M20 4v10M180 4v10" stroke="#6f4f1c" stroke-width="9"/><rect x="2" y="12" width="196" height="14" rx="7" fill="url(#m)" stroke="#3d290c"/><path d="M10 15.5h180" stroke="#fff1c4" stroke-width="1.6"/>`, 200)}
    ${gauge('linear-gradient(#f0d38a, #b98d3e 50%, #6f4f1c)', '#0b0502', 'linear-gradient(#b8400d, #ff8a3c 45%, #c94c14)', 'radial-gradient(circle at 40% 32%, #ffd9bd, #f0702c 22%, #c94c14 62%, #7a2a08)')}` },
  { room: 1, name: 'Films B  Cinema curtain', line: 'Dark red velvet with a gold hem. Twelve lamps on the hem light up, one after the other.', css: `
    #first .first-slats { background: ${beams}, linear-gradient(#0006, #0000 40%, #0000 80%, #0005), ${folds}; } #first .first-leaks { display: none; }
    #first .first-rail { background: ${lamps}, linear-gradient(#f0d38a, #8f6728 6px, #2a0a0c 8px, #17060a 100%); }
    ${swap('first-plate', 250, 74, `<defs>${BRASS}</defs><text x="125" y="48" text-anchor="middle" font-family="Futura,Avenir Next" font-size="34" letter-spacing="1" fill="url(#m)" stroke="#2a0a0c" stroke-width=".6">Art Library</text><path d="M40 62h170" stroke="url(#m)" stroke-width="2"/>`, 330)}
    #first .first-gauge, #first .first-pull { display: none; }` },
  { room: 2, name: 'Games A  Red steel roller door (recommended)', line: 'The steel, the vents, and the lock of the cabinet. The clear blue knob runs in the slot of the silver rail.', css: `
    #first .first-slats { background: ${vents} 50% calc(38cqh) / 1000px 34px no-repeat, ${[1, 2, 3, 4].map((i) => `${vents} 50% calc(38cqh - ${i * 34}px) / 1000px 34px no-repeat`).join(', ')}, linear-gradient(100deg, #0000 58%, #fff1 60%, #fff1 66%, #0000 68%), repeating-linear-gradient(to top, #2b0308 0, #2b0308 1.6px, #b51226 2.6px, #a80c1e 6px, #a40c1d 27px, #b51529 31px, #ff7d78 32.4px, #7d0815 33.4px, #2b0308 34px); } #first .first-leaks { display: none; }
    #first .first-rail { background: linear-gradient(#22272a, #fdfefe 2px, #cfd5d8 5px, #b9c0c4 45%, #99a1a6 92%, #4a5156); }
    ${swap('first-plate', 250, 74, `<defs>${SILVER}</defs><rect x="1" y="9" width="248" height="56" rx="3" fill="url(#m)" stroke="#5a6266"/><rect x="8" y="16" width="234" height="42" fill="#f7f9f9"/><text x="125" y="47" text-anchor="middle" font-family="Avenir Next" font-weight="700" font-size="27" fill="#16262a">Art Library</text>`, 250)}
    ${swap('first-pull', 200, 40, `<defs>${SILVER}</defs><circle cx="100" cy="20" r="18" fill="url(#m)" stroke="#5a6266"/><circle cx="100" cy="20" r="12" fill="#d5dadd" stroke="#8b9296"/><path d="M95 13l10 14" stroke="#15181a" stroke-width="4"/><rect x="4" y="13" width="62" height="13" rx="6.5" fill="url(#m)" stroke="#5a6266"/><rect x="134" y="13" width="62" height="13" rx="6.5" fill="url(#m)" stroke="#5a6266"/>`, 190)}
    ${gauge('linear-gradient(#eef1f2, #aab2b6 50%, #7b8388)', '#15191b', 'linear-gradient(#0f7f8c, #5fe3f0 45%, #12909e)', 'radial-gradient(circle at 40% 32%, #eaffff, #35c3d3 24%, #17a9b8 62%, #0b5f69)')}` },
  { room: 2, name: 'Games B  White panel door', line: 'A white painted door in wide panels. The screen of the terminal in its middle fills with green blocks.', css: `
    #first .first-slats { background: linear-gradient(100deg, #0000 40%, #6f7f8a1c 80%), repeating-linear-gradient(to top, #6f7b83 0, #6f7b83 2px, #ffffff 3.5px, #e6eaec 8px, #eceff1 26px, #c3ccd1 27px, #dfe5e8 30px, #f1f4f5 32px, #eceff1 106px, #fafcfc 107px, #cfd7db 110px, #eceff1 112px, #e4e9eb 133px, #ffffff 135px, #6f7b83 136px); } #first .first-leaks { display: none; }
    #first .first-rail { background: linear-gradient(#6f7b83, #ffffff 2px, #e6eaec 6px, #d5dcdf 92%, #7d888f); }
    ${swap('first-plate', 250, 124, `<defs>${SILVER}</defs><rect x="1" y="1" width="248" height="122" rx="12" fill="url(#m)" stroke="#5a6266"/><rect x="9" y="9" width="232" height="106" rx="7" fill="#04140c"/><text x="125" y="40" text-anchor="middle" font-family="Menlo" font-weight="700" font-size="24" fill="#7dffa6">Art Library</text>${Array.from({ length: 12 }, (_, i) => `<rect x="${24 + i * 17.1}" y="66" width="13" height="26" fill="#7dffa6" opacity="${(i + 0.5) / 12 < SHARE ? 1 : 0.16}"/>`).join('')}`, 300)}
    ${swap('first-pull', 200, 34, `<defs>${SILVER}</defs><rect x="4" y="9" width="192" height="15" rx="7.5" fill="url(#m)" stroke="#5a6266"/><path d="M12 12.5h176" stroke="#fff" stroke-width="1.6"/>`, 200)}
    #first .first-gauge { display: none; }` },
]
/** The shutter at a moment. `up` is the part of its way, in pixels of the flat part. */
const frame = ({ css, room }, up) => { const moved = up ? BANDS.map((band, i) => `#first .first-band:nth-child(${i + 1}) > .first-cloth { transform: ${placeCloth(band, up)}; }`).join('') + '.first-shade { opacity: .6; }' : ''; const things = up ? base : base
  return `<!doctype html><html data-motion="calm"><style>body { margin: 0; } #room { position: fixed; inset: 0; background: ${picture(rooms[room])} 50% 50% / cover; }</style><div id="room"></div>${things}<style>#first { --first-progress: ${up ? 1 : SHARE}; } #first .first-note { display: none; } ${css} ${moved}</style></html>` }
const browser = await launch('chromium'); const context = await prepare(await browser.newContext({ viewport: { width: 1150, height: 650 }, deviceScaleFactor: 1 }))
const shot = async (html) => { const page = await context.newPage(); await page.setContent(html); await page.waitForTimeout(300); const b = await page.screenshot({ type: 'png' }); await page.close(); return `data:image/png;base64,${b.toString('base64')}` }
const cells = []; for (const o of OPTIONS) cells.push({ ...o, rest: await shot(frame(o, 0)), lift: await shot(frame(o, 330)) })
const note = '<h2>One mechanism</h2><p>All five have the same parts as the shutter of today: the slats, the plate in the middle, and the rail at the lower edge. They roll over the same drum with the same motion.</p><p>Only the styles, the plate, and the pull differ. The large pictures show the load at 62%. The small ones show the lift.</p>'
const cell = (c) => `<div><img class="a" src="${c.rest}"><div class="b"><img src="${c.lift}"><div><h2>${c.name}</h2><p>${c.line}</p></div></div></div>`
const sheet = await context.newPage(); await sheet.setViewportSize({ width: 1400, height: 836 })
await sheet.setContent(`<style>body { margin: 0; padding: 16px; box-sizing: border-box; background: #f4f6f7; color: #1d2830; font: 500 14.5px/1.35 "Avenir Next"; } main { display: grid; grid-template-columns: repeat(3, 1fr); gap: 22px 16px; } h1 { font-size: 21px; margin: 0 0 12px; } h2 { font-size: 16px; margin: 0 0 4px; } p { margin: 0 0 8px; } .a { width: 100%; display: block; } .b { display: grid; grid-template-columns: 190px 1fr; gap: 12px; margin-top: 8px; } .b img { width: 100%; }</style><h1>A shutter for each room</h1><main>${cell(cells[0])}${cell(cells[1])}${cell(cells[2])}<div style="padding-top: 40px">${note}</div>${cell(cells[3])}${cell(cells[4])}</main>`)
await sheet.waitForTimeout(400); await sheet.screenshot({ path: out, type: 'jpeg', quality: 84, fullPage: true }); await browser.close(); console.log('drawn', out)
