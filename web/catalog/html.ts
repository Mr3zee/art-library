import { AUDIT_STATES, type AuditRow, type AuditState, type SharedFault } from './audit.ts'
import type { Result } from './results.ts'
import type { WorldElement } from './types.ts'

export interface Region { x: number; y: number; width: number; height: number }

export interface Entry {
  element: WorldElement
  audit: AuditRow
  result: Result | null
  /** `null` when there is no picture. */
  sheet: { name: string; width: number; height: number; stills: Region[]; strips: Region[]; animated: string[] } | null
}

export interface Build {
  commit: string
  date: string
  files: string[]
  /** The elements with other pictures than in the last build, or `null` for the first build. */
  changed: string[] | null
  before: { commit: string; date: string } | null
}

const ROOM_NAMES = { books: 'Room of the books', films: 'Room of the films', games: 'Games', both: 'All rooms' } as const
/** A longer list of elements is shut at first. */
const MOST_OPEN = 12
const VIEWS = { front: 'As the reader sees it', side: 'From the side', near: 'Near' } as const

const MEANINGS: Readonly<Record<AuditState, string>> = {
  'Sent back by the stakeholder': 'You looked at it and want a change. Your words are the finding.',
  'Findings open': 'The list says what is wrong, and nobody fixed it yet. A line with "To ask:" is a question for you.',
  'Fixed, to check again': 'All findings are fixed, and the critic has to look again.',
  'Not checked': 'Nobody looked at all its states and motions from near yet.',
  Passed: 'The critic and the coordinator found nothing more.',
}

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const keyOf = (text: string) => text.toLowerCase().replaceAll(/[^a-z]+/g, '-')
const dateOf = (date: string) => `${date.slice(0, 10)} ${date.slice(11, 16)} UTC`

/** One picture of a sheet. It is cut out of the sheet, so an element has only one file. */
function cut({ name, width, height }: NonNullable<Entry['sheet']>, { x, y, width: wide, height: high }: Region, text: string): string {
  const box = [x, y, wide, high].map(String).join(' ')
  return `<button type="button" class="picture" aria-label="${escape(text)}. Show it in full size."><svg viewBox="${box}" data-width="${String(wide)}" role="img" aria-label="${escape(text)}"><image data-src="${name}" width="${String(width)}" height="${String(height)}"/></svg></button>`
}

function stillsOf({ result, sheet }: Entry): string {
  if (!result || !sheet) return ''
  const cells = result.stills.map((still, index) => ({ still, region: sheet.stills[index] })).filter((each): each is { still: Result['stills'][number]; region: Region } => each.region !== undefined)
  const states = [...new Set(cells.map(({ still }) => still.state))]
  return states.map((state) => {
    const own = cells.filter(({ still }) => still.state === state)
    const views = [...new Set(own.map(({ still }) => still.view))]
    const rows = views.map((view) => `<div class="pair">${own.filter(({ still }) => still.view === view).map(({ still, region }) => `<figure>${cut(sheet, region, `${state}, ${VIEWS[view]}, ${still.light}`)}<figcaption>${still.light === 'day' ? 'Day' : 'Night'}. ${VIEWS[view]}${still.zoom === null ? '' : `, ${still.zoom.toFixed(1)}× the size in the product`}</figcaption></figure>`).join('')}</div>`)
    return `<h4>${escape(state)}</h4>${rows.join('')}`
  }).join('')
}

function motionsOf({ result, sheet }: Entry): string {
  if (!result || !sheet) return ''
  return result.motions.map((motion, index) => {
    const region = sheet.strips[index]
    if (!region) return ''
    const name = `${motion.motion}, ${motion.light}`
    return `<section class="motion"><h4>${escape(motion.motion)} <small>${motion.light === 'day' ? 'Day' : 'Night'}, ${(motion.milliseconds / 1000).toFixed(1)} s</small></h4><p>${escape(motion.how)}</p><div class="motion-pictures"><button type="button" class="picture" aria-label="${escape(name)}. Show it in full size."><img data-src="${sheet.animated[index] ?? ''}" width="${String(motion.width)}" height="${String(motion.height)}" alt="${escape(name)}"></button>${cut(sheet, region, `Steps of: ${name}`)}</div></section>`
  }).join('')
}

function writeEntry(entry: Entry, isChanged: boolean, shared: readonly (SharedFault & { key: string })[]): string {
  const { element, audit, result, sheet } = entry
  const errors = sheet ? (result?.errors ?? []) : ['There are no pictures.', ...(result?.errors ?? [])]
  const facts = [
    ['Where', `${ROOM_NAMES[element.room]}, ${element.zone}`],
    ['Beside it', element.context ?? null],
    ['What changed', audit.changed ? `${audit.changed}${audit.commit ? ` (${audit.commit})` : ''}` : 'Nothing yet'],
    ['Pictures', result ? `${result.commit}, ${dateOf(result.date)}` : null],
  ] as const
  return `<article id="${element.id}" data-state="${keyOf(audit.state)}" data-room="${element.room}"${errors.length > 0 ? ' data-red' : ''}>
<h3><a href="#${element.id}">${escape(element.name)}</a> <code>${element.id}</code></h3>
<p class="state"><span class="badge" data-state="${keyOf(audit.state)}">${escape(audit.state)}</span>${isChanged ? ' <span class="badge">New pictures</span>' : ''}</p>
${audit.findings.length > 0 ? `<ul class="findings">${audit.findings.map((each) => `<li>${escape(each)}</li>`).join('')}</ul>` : ''}
${shared.length > 0 ? `<p class="shared">Also in many elements: ${shared.map(({ key, name }) => `<a href="#${key}">${escape(name)}</a>`).join(', ')}</p>` : ''}
${errors.length > 0 ? `<ul class="errors">${errors.map((each) => `<li>${escape(each)}</li>`).join('')}</ul>` : ''}
<dl>${facts.map(([name, value]) => (value === null ? '' : `<div><dt>${name}</dt><dd>${escape(value)}</dd></div>`)).join('')}</dl>
${stillsOf(entry)}${motionsOf(entry)}
${result && result.notes.length > 0 ? `<ul class="notes">${result.notes.map((each) => `<li>${escape(each)}</li>`).join('')}</ul>` : ''}
<details><summary>Source files</summary><ul>${element.files.map((file) => `<li><code>web/src/${escape(file)}</code></li>`).join('')}</ul></details>
</article>`
}

/** The complete page. It has its styles and its script in it, and it uses only the pictures beside it. */
export function writePage(entries: readonly Entry[], shared: readonly SharedFault[], build: Build): string {
  const faults = shared.map((fault) => ({ ...fault, key: `fault-${keyOf(fault.name).replaceAll(/^-|-$/g, '')}` }))
  const nameOf = new Map(entries.map(({ element }) => [element.id, element.name]))
  const count = (state: string) => entries.filter(({ audit }) => audit.state === state).length
  const isChanged = ({ element }: Entry) => build.changed?.includes(element.id) ?? false
  const link = ({ element }: Entry) => `<li><a href="#${element.id}">${escape(element.name)}</a></li>`
  const urgent = AUDIT_STATES.slice(0, 2).map((state) => {
    const own = entries.filter(({ audit }) => audit.state === state)
    return `<section><h2>${escape(state)} <small>${String(own.length)}</small></h2>${own.length > 0 ? `${own.length > MOST_OPEN ? '<details><summary>All of them, with their findings</summary>' : ''}<ul>${own.map((entry) => `<li><a href="#${entry.element.id}">${escape(entry.element.name)}</a>: ${escape(entry.audit.findings.join('; '))}</li>`).join('')}</ul>${own.length > MOST_OPEN ? '</details>' : ''}` : '<p>None.</p>'}</section>`
  })
  const groups = Object.entries(ROOM_NAMES).map(([room, name]) => ({ room, name, own: entries.filter(({ element }) => element.room === room) })).map((group) => ({ ...group, zones: [...new Set(group.own.map(({ element }) => element.zone))].map((zone) => ({ zone, own: group.own.filter(({ element }) => element.zone === zone) })) }))
  const changed = build.changed === null ? 'This is the first build.' : build.changed.length === 0 ? 'No element has other pictures than in the last build.' : `${String(build.changed.length)} ${build.changed.length === 1 ? 'element has' : 'elements have'} other pictures than in the last build.`
  const others = entries.filter(isChanged)
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Catalog of the world elements</title><meta name="claude:search" content="A catalog of every object of a 3D library app, each shown alone on a neutral ground: bookcase, books, film cans, desk, lamps, papers, and more. Each entry has views by day and at night, a near crop, its states, each motion as a frame strip and a looping picture, and its state in a visual audit with the open findings. Filter by room and by state; click a picture for full size.">
<style>${STYLES}</style></head><body>
<header><h1>Catalog of the world elements</h1>
<p>Each element of the rooms, alone, drawn by the product itself. ${String(entries.length)} elements, ${String(entries.reduce((sum, { result }) => sum + (result?.motions.length ?? 0), 0))} recorded motions.</p>
<p class="stamp">Commit <code>${build.commit}</code>, ${dateOf(build.date)}. ${build.before ? `The last build was <code>${build.before.commit}</code>, ${dateOf(build.before.date)}. ` : ''}${changed}</p>${others.length > 0 ? `<details class="stamp"><summary>New pictures</summary><ul>${others.map(link).join('')}</ul></details>` : ''}
<form id="filters"><fieldset><legend>State</legend><label><input type="radio" name="state" value="" checked> All ${String(entries.length)}</label>${AUDIT_STATES.map((state) => `<label><input type="radio" name="state" value="${keyOf(state)}"> ${escape(state)} ${String(count(state))}</label>`).join('')}</fieldset>
<fieldset><legend>Room</legend><label><input type="radio" name="room" value="" checked> All</label>${groups.map(({ room, name, own }) => `<label><input type="radio" name="room" value="${room}"> ${name} ${String(own.length)}</label>`).join('')}</fieldset></form></header>
<main><section class="intro"><h2>How to read this</h2><ul>
<li>Each element has a sheet. The left picture is by day and the right one by night: as the reader sees it, from the side, and near.</li>
<li>Below are the motions. The left picture plays the motion, and the right one shows ten steps of it. Press a picture to see it in full size.</li>
<li>The ground is a neutral gray on purpose, so nothing around the element helps it or hides it. The light is the one of its room. Its neighbors are not there, so a thing can hang in the air.</li>
<li>A finding is short: one line for one fault. The critic looked for faults only, so the list doesn't say what is good.</li></ul>
<dl class="states">${AUDIT_STATES.map((state) => `<div><dt><span class="badge" data-state="${keyOf(state)}">${escape(state)}</span></dt><dd>${escape(MEANINGS[state])}</dd></div>`).join('')}</dl></section>
<section class="faults"><h2>The same in many elements <small>${String(faults.length)}</small></h2><p>One change of a shared material or motion can repair many elements.</p>${faults.map(({ key, name, look, elements }) => `<article id="${key}" class="fault"><h3>${escape(name)} <small>${String(elements.length)} elements</small></h3><p>${escape(look)}</p><details><summary>The elements</summary><ul>${elements.map((id) => `<li><a href="#${id}">${escape(nameOf.get(id) ?? id)}</a></li>`).join('')}</ul></details></article>`).join('')}</section>
<div class="urgent">${urgent.join('')}</div>
<nav aria-label="Contents"><details><summary>Contents</summary>${groups.map(({ name, zones }) => `<h2>${name}</h2>${zones.map(({ zone, own }) => `<h3>${escape(zone)} <small>${String(own.length)}</small></h3><ul>${own.map(link).join('')}</ul>`).join('')}`).join('')}</details></nav>
${groups.map(({ name, zones }) => `<section class="room"><h2>${name}</h2>${zones.map(({ zone, own }) => `<section class="zone"><h2>${escape(zone)}</h2>${own.map((entry) => writeEntry(entry, isChanged(entry), faults.filter(({ elements }) => elements.includes(entry.element.id)))).join('\n')}</section>`).join('')}</section>`).join('')}
<p id="nothing" hidden>No element has this state in this room.</p></main>
<dialog id="full" aria-label="Picture in full size"><button type="button" id="shut">Close</button><div></div></dialog>
<script>${SCRIPT}</script></body></html>
`
}

const STYLES = `
:root{color-scheme:light dark;--ground:light-dark(#f6f5f3,#1b1a19);--card:light-dark(#fff,#242321);--ink:light-dark(#22201d,#e9e6e1);--quiet:light-dark(#66615a,#a9a39a);--line:light-dark(#dcd8d1,#3b3835);--red:light-dark(#a3281c,#ff9384);--amber:light-dark(#8a5300,#efb35c);--green:light-dark(#2c6a35,#8fce97)}
*{box-sizing:border-box}
body{margin:0;background:var(--ground);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
header,main{max-width:1280px;margin:auto;padding:16px}
h1{font-size:26px;margin:8px 0}h2{font-size:21px;margin:28px 0 8px}h3{font-size:18px;margin:0}h4{font-size:15px;margin:20px 0 4px}
small,.stamp,figcaption,dt,.notes,.motion p{color:var(--quiet);font-size:14px;font-weight:400}
code{font-size:13px;overflow-wrap:anywhere}a{color:inherit}h3 a{text-decoration:none}
fieldset{border:0;padding:0;margin:8px 0;display:flex;flex-wrap:wrap;gap:4px 16px}legend{float:left;margin-right:16px;font-weight:600}
label{padding:4px 0}
article:not(.fault){content-visibility:auto;contain-intrinsic-size:auto 1200px}
article{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:16px;margin:16px 0;scroll-margin-top:8px}
.fault{padding:10px 16px;margin:8px 0}.fault p{margin:4px 0}.states dt{flex:0 0 240px}.shared{color:var(--quiet);font-size:14px;margin:6px 0}
article[data-red]{border-color:var(--red)}.errors{color:var(--red)}
.state{margin:6px 0}.badge{border:1px solid currentColor;border-radius:4px;padding:1px 7px;font-size:13px;color:var(--quiet)}
.badge[data-state^=sent-back],.badge[data-state^=findings]{color:var(--red)}.badge[data-state^=fixed]{color:var(--amber)}.badge[data-state=passed]{color:var(--green)}
dl{margin:8px 0}dl div{display:flex;gap:8px}dt{flex:0 0 104px}dd{margin:0;overflow-wrap:anywhere}
.pair,.motion-pictures{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 8px;align-items:start}
.motion-pictures{grid-template-columns:minmax(0,2fr) minmax(0,5fr)}
figure{margin:0}.picture{display:block;width:100%;padding:0;border:0;background:#8d8b88;cursor:zoom-in;line-height:0}
.picture svg,.picture img{display:block;width:100%;height:auto}.picture:focus-visible{outline:3px solid var(--amber);outline-offset:2px}
.motion p{margin:0 0 6px}
#full{width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#111}#full div{width:100%;height:100%;overflow:auto}
#full svg,#full img{display:block;max-width:none;height:auto;margin:auto}#shut{position:fixed;right:12px;top:12px;font:inherit;padding:8px 14px;z-index:1}
[hidden]{display:none!important}
@media(max-width:700px){.pair,.motion-pictures{grid-template-columns:1fr}dt{flex-basis:92px}.states div{display:block}}
`

const SCRIPT = `
const all=[...document.querySelectorAll('article:not(.fault)')]
const load=(root)=>{for(const each of root.querySelectorAll('[data-src]')){each.setAttribute(each.tagName==='IMG'?'src':'href',each.dataset.src);delete each.dataset.src}}
const watcher=new IntersectionObserver((seen)=>{for(const {isIntersecting,target} of seen)if(isIntersecting){load(target);watcher.unobserve(target)}},{rootMargin:'1200px'})
for(const each of all)watcher.observe(each)
const form=document.getElementById('filters')
const filter=()=>{
  const {state,room}=Object.fromEntries(new FormData(form))
  for(const each of all)each.hidden=(state!==''&&each.dataset.state!==state)||(room!==''&&each.dataset.room!==room)
  for(const each of [...document.querySelectorAll('.zone,.room')])each.hidden=!each.querySelector('article:not([hidden])')
  document.getElementById('nothing').hidden=all.some((each)=>!each.hidden)
}
form.addEventListener('change',filter)
filter()
document.addEventListener('click',(event)=>{
  const link=event.target.closest('a[href^="#"]')
  if(link&&document.getElementById(link.hash.slice(1))?.hidden){form.reset();filter()}
  const picture=event.target.closest('.picture')
  if(!picture)return
  const copy=picture.firstElementChild.cloneNode(true)
  copy.style.width=(copy.dataset.width??copy.getAttribute('width'))/Math.min(2,devicePixelRatio)+'px'
  const full=document.getElementById('full')
  full.lastElementChild.replaceChildren(copy)
  full.showModal()
})
document.getElementById('shut').addEventListener('click',()=>document.getElementById('full').close())
`
