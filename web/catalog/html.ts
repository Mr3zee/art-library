import { AUDIT_STATES, type AuditRow, type AuditState, type SharedFault } from './audit.ts'
import { DICTIONARY_SCRIPT, DICTIONARY_STYLES, writeDictionary, writeNames } from './dictionary.ts'
import { chooseSteps, type Frame } from './frames.ts'
import type { Look } from './look.ts'
import { escape, jsonIn, stillKey } from './markup.ts'
import { dateOf, type Result } from './results.ts'
import { reasonOf } from './review.ts'
import type { Terms } from './terms.ts'
import type { WorldElement } from './types.ts'

export interface Region { x: number; y: number; width: number; height: number }

export interface Entry {
  element: WorldElement
  audit: AuditRow
  result: Result | null
  /** `null` when there is no picture. */
  sheet: Sheet | null
  /** The stamps of its look, see `nextLook`. */
  look: Look | null
}

/** The pictures of an element on the page, by the names of `stillKey` and `motionKey`. */
export interface Sheet {
  name: string
  width: number
  height: number
  stills: Record<string, Region>
  motions: Record<string, { file: string; width: number; height: number; frames: Frame[] }>
}

export const motionKey = ({ motion, light }: Pick<Result['motions'][number], 'motion' | 'light'>) => `${motion}, ${light}`

export interface Build {
  commit: string
  date: string
  files: string[]
  /** The look of each element, for the comparison in the next build. */
  elements: Record<string, Look>
  /** The elements with other pictures than in the last build, or `null` for the first build. */
  changed: string[] | null
  before: { commit: string; date: string } | null
}

const ROOM_NAMES = { books: 'Room of the books', films: 'Room of the films', games: 'Games', both: 'All rooms' } as const
/** A longer list of elements is shut at first. */
const MOST_OPEN = 12
/** The picture with the steps of a motion has so many of them. `wide` is the width of one step in pixels. */
const STEPS = { count: 10, columns: 5, wide: 480 }
/** The time between two pictures of the shortest motions. A motion with fewer pictures than steps has fewer steps. */
const SHORTEST_MS = 50
const VIEWS = { front: 'As the reader sees it', side: 'From the side', near: 'Near' } as const

const REVIEWS = [['', 'All'], ['open', 'Needs your review'], ['again', 'Needs re-review'], ['reviewed', 'Reviewed']] as const

const MEANINGS: Readonly<Record<AuditState, string>> = {
  'Sent back by the stakeholder': 'You looked at it and want a change. Your words are the finding.',
  'Findings open': 'The list says what is wrong, and nobody fixed it yet. A line with "To ask:" is a question for you.',
  'Fixed, to check again': 'All findings are fixed, and the critic has to look again.',
  'Not checked': 'Nobody looked at all its states and motions from near yet.',
  Passed: 'The critic and the coordinator found nothing more.',
}

const keyOf = (text: string) => text.toLowerCase().replaceAll(/[^a-z]+/g, '-')

/** One picture of a sheet. It is cut out of the sheet, so small elements beside each other have one file. */
function cut({ name, width, height }: NonNullable<Entry['sheet']>, { x, y, width: wide, height: high }: Region, text: string): string {
  const box = [x, y, wide, high].map(String).join(' ')
  return `<button type="button" class="picture" aria-label="${escape(text)}. Show it in full size."><svg viewBox="${box}" data-width="${String(wide)}" role="img" aria-label="${escape(text)}"><image data-src="${name}" width="${String(width)}" height="${String(height)}"/></svg></button>`
}

function stillsOf({ result, sheet }: Entry): string {
  if (!result || !sheet) return ''
  const cells = result.stills.map((still) => ({ still, region: sheet.stills[stillKey(still)] })).filter((each): each is { still: Result['stills'][number]; region: Region } => each.region !== undefined)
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
  return result.motions.map((motion) => {
    const name = motionKey(motion)
    const own = sheet.motions[name]
    if (!own) return ''
    const times = own.frames.map(({ milliseconds }) => milliseconds)
    const steps = chooseSteps(times, Math.min(STEPS.count, 1 + Math.round(times.slice(0, -1).reduce((sum, time) => sum + time, 0) / SHORTEST_MS)))
    const frames = own.frames.map(({ x, y, width, height, left, top, milliseconds }) => [x, y, width, height, left, top, milliseconds])
    return `<section class="motion"><h4>${escape(motion.motion)} <small>${motion.light === 'day' ? 'Day' : 'Night'}, ${(motion.milliseconds / 1000).toFixed(1)} s</small></h4><p>${escape(motion.how)}</p><div class="motion-pictures"><div class="player" data-sheet="${own.file}" data-size="${String(own.width)},${String(own.height)}" data-frames='${jsonIn(frames)}' data-name="${escape(name)}"></div><button type="button" class="picture strip" data-steps="${steps.join(',')}" aria-label="${escape(`Steps of: ${name}`)}. Show it in full size."></button></div></section>`
  }).join('')
}

/** The mark of the reader. The script shows it when the page has its database. */
const REVIEW = ' <span class="review" hidden><span class="badge"></span> <button type="button">Mark as reviewed</button> <span class="review-error" role="status"></span></span>'

function writeEntry(entry: Entry, isChanged: boolean, shared: readonly (SharedFault & { key: string })[], terms: Terms): string {
  const { element, audit, result, sheet, look } = entry
  const stamp = look?.stamp ?? null
  const errors = sheet ? (result?.errors ?? []) : ['There are no pictures.', ...(result?.errors ?? [])]
  // The reader sees that the staging is another one, though the mark stays.
  const staged = look?.history.at(-1)
  const notes = [...(result?.notes ?? []), ...(staged?.note !== undefined && staged.changed.length + staged.added.length === 0 ? [`Only the catalog shows it in another way than before: ${staged.note.replace(/\.$/, '')}.`] : [])]
  const facts = [
    ['Where', `${ROOM_NAMES[element.room]}, ${element.zone}`],
    ['Beside it', element.context ?? null],
    ['What changed', audit.changed ? `${audit.changed}${audit.commit ? ` (${audit.commit})` : ''}` : 'Nothing yet'],
    ['Pictures', stamp],
  ] as const
  return `<article id="${element.id}"${stamp === null ? '' : ` data-pictures="${escape(stamp)}" data-history='${jsonIn(look?.history ?? [])}'`} data-state="${keyOf(audit.state)}" data-room="${element.room}"${errors.length > 0 ? ' data-red' : ''}>
<h3><a href="#${element.id}">${escape(element.name)}</a> <code>${element.id}</code></h3>
<p class="state"><span class="badge" data-state="${keyOf(audit.state)}">${escape(audit.state)}</span>${isChanged ? ' <span class="badge">New pictures</span>' : ''}${stamp === null ? '' : REVIEW}</p>${stamp === null ? '' : '<p class="reason" hidden></p>'}${writeNames(element.id, terms)}
${audit.findings.length > 0 ? `<ul class="findings">${audit.findings.map((each) => `<li>${escape(each)}</li>`).join('')}</ul>` : ''}
${shared.length > 0 ? `<p class="shared">Also in many elements: ${shared.map(({ key, name }) => `<a href="#${key}">${escape(name)}</a>`).join(', ')}</p>` : ''}
${errors.length > 0 ? `<ul class="errors">${errors.map((each) => `<li>${escape(each)}</li>`).join('')}</ul>` : ''}
<dl>${facts.map(([name, value]) => (value === null ? '' : `<div><dt>${name}</dt><dd>${escape(value)}</dd></div>`)).join('')}</dl>
${stillsOf(entry)}${motionsOf(entry)}
${notes.length > 0 ? `<ul class="notes">${notes.map((each) => `<li>${escape(each)}</li>`).join('')}</ul>` : ''}
<details><summary>Source files</summary><ul>${element.files.map((file) => `<li><code>web/src/${escape(file)}</code></li>`).join('')}</ul></details>${stamp === null ? '' : `<p class="state">${REVIEW}</p>`}
</article>`
}

/** The complete page. It has its styles and its script in it, and it uses only the pictures beside it. */
export function writePage(entries: readonly Entry[], shared: readonly SharedFault[], build: Build, terms: Terms): string {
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
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Catalog of the world elements</title><meta name="claude:search" content="A catalog of every object of a 3D library app, each shown alone on a neutral ground: bookcase, books, film cans, desk, lamps, papers, and more. Each entry has views by day and at night, a near crop, its states, each motion as a frame strip and a looping picture, and its state in a visual audit with the open findings. Filter by room and by state; click a picture for full size. A dictionary with a search explains each name.">
<style>${STYLES}</style></head><body>
<header id="top"><h1>Catalog of the world elements</h1>
<p>Each element of the rooms, alone, drawn by the product itself. ${String(entries.length)} elements, ${String(entries.reduce((sum, { result }) => sum + (result?.motions.length ?? 0), 0))} recorded motions.</p>
<p class="stamp">Commit <code>${build.commit}</code>, ${dateOf(build.date)}. ${build.before ? `The last build was <code>${build.before.commit}</code>, ${dateOf(build.before.date)}. ` : ''}${changed}</p>${others.length > 0 ? `<details class="stamp"><summary>New pictures</summary><ul>${others.map(link).join('')}</ul></details>` : ''}
<p><a class="way" href="#dictionary">Dictionary of names</a></p>
<form id="filters"><fieldset><legend>State</legend><label><input type="radio" name="state" value="" checked> All ${String(entries.length)}</label>${AUDIT_STATES.map((state) => `<label><input type="radio" name="state" value="${keyOf(state)}"> ${escape(state)} ${String(count(state))}</label>`).join('')}</fieldset>
<fieldset><legend>Room</legend><label><input type="radio" name="room" value="" checked> All</label>${groups.map(({ room, name, own }) => `<label><input type="radio" name="room" value="${room}"> ${name} ${String(own.length)}</label>`).join('')}</fieldset>
<fieldset id="reviews" hidden><legend>Your review</legend>${REVIEWS.map(([value, text]) => `<label><input type="radio" name="review" value="${value}"${value === '' ? ' checked' : ''}> ${text} <span></span></label>`).join('')}</fieldset><p id="no-reviews" class="stamp" role="status">Your review marks load.</p></form></header>
<main><section class="intro"><h2>How to read this</h2><ul>
<li>Each element has a sheet. The left picture is by day and the right one by night: as the reader sees it, from the side, and near.</li>
<li>Below are the motions. The left picture plays the motion, and the buttons under it show one frame after the other. The right picture shows ten steps of it. Press a picture to see it in full size.</li>
<li>The ground is a neutral gray on purpose, so nothing around the element helps it or hides it. The light is the one of its room. A thing that furniture carries has the furniture around it. Other neighbors are not there, so a thing can hang in the air.</li>
<li>A finding is short: one line for one fault. The critic looked for faults only, so the list doesn't say what is good.</li>
<li>"Mark as reviewed" is your own mark, and it doesn't change the state. When an element looks different or has something new in a later build, its mark says "Needs re-review", and a line says which pictures are the reason. The ground, the shadows on it, and the things around an element count too. Only the gray wall far behind a thing in the air doesn't.</li></ul>
<dl class="states">${AUDIT_STATES.map((state) => `<div><dt><span class="badge" data-state="${keyOf(state)}">${escape(state)}</span></dt><dd>${escape(MEANINGS[state])}</dd></div>`).join('')}</dl></section>
<section class="faults"><h2>The same in many elements <small>${String(faults.length)}</small></h2><p>One change of a shared material or motion can repair many elements.</p>${faults.map(({ key, name, look, elements }) => `<article id="${key}" class="fault"><h3>${escape(name)} <small>${String(elements.length)} elements</small></h3><p>${escape(look)}</p><details><summary>The elements</summary><ul>${elements.map((id) => `<li><a href="#${id}">${escape(nameOf.get(id) ?? id)}</a></li>`).join('')}</ul></details></article>`).join('')}</section>
<div class="urgent">${urgent.join('')}</div>
<nav aria-label="Contents"><details><summary>Contents</summary>${groups.map(({ name, zones }) => `<h2>${name}</h2>${zones.map(({ zone, own }) => `<h3>${escape(zone)} <small>${String(own.length)}</small></h3><ul>${own.map(link).join('')}</ul>`).join('')}`).join('')}</details></nav>
${groups.map(({ name, zones }) => `<section class="room"><h2>${name}</h2>${zones.map(({ zone, own }) => `<section class="zone"><h2>${escape(zone)}</h2>${own.map((entry) => writeEntry(entry, isChanged(entry), faults.filter(({ elements }) => elements.includes(entry.element.id)), terms)).join('\n')}</section>`).join('')}</section>`).join('')}
<p id="nothing" hidden>No element has this state in this room.</p>
${writeDictionary(terms, entries)}</main>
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
article{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:16px;margin:16px 0;scroll-margin-top:8px}
.fault{padding:10px 16px;margin:8px 0}.fault p{margin:4px 0}.states dt{flex:0 0 240px}.shared{color:var(--quiet);font-size:14px;margin:6px 0}
article[data-red]{border-color:var(--red)}.errors{color:var(--red)}
.state{margin:6px 0}.badge{border:1px solid currentColor;border-radius:4px;padding:1px 7px;font-size:13px;color:var(--quiet)}
.badge[data-state^=sent-back],.badge[data-state^=findings]{color:var(--red)}.badge[data-state^=fixed]{color:var(--amber)}.badge[data-state=passed]{color:var(--green)}
dl{margin:8px 0}dl div{display:flex;gap:8px}dt{flex:0 0 104px}dd{margin:0;overflow-wrap:anywhere}
.pair,.motion-pictures{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 8px;align-items:start}
.motion-pictures{grid-template-columns:minmax(0,2fr) minmax(0,5fr)}
figure{margin:0}.picture{display:block;width:100%;padding:0;border:0;background:#8d8b88;cursor:zoom-in;line-height:0}
.picture svg,.picture canvas{display:block;width:100%;height:auto}.picture:focus-visible{outline:3px solid var(--amber);outline-offset:2px}
.motion p{margin:0 0 6px}
button{font:inherit}.stepper button,.review button{font-size:14px;color:inherit;background:none;border:1px solid var(--line);border-radius:4px;padding:4px 10px;cursor:pointer}
.stepper button:focus-visible,.review button:focus-visible{outline:2px solid var(--amber);outline-offset:2px}.review button:disabled{opacity:.5}
.reason{margin:4px 0;font-size:14px;color:var(--amber)}.review{white-space:nowrap}.review-error{color:var(--red);font-size:14px}.badge[data-review=reviewed]{color:var(--green)}.badge[data-review=again]{color:var(--amber)}
.stepper{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:6px 0;line-height:1.4}.stepper button{min-height:40px;padding:4px;touch-action:manipulation}.stepper input{grid-column:1/-1;width:100%;margin:4px 0}.stepper output{grid-column:1/-1;font-size:14px;font-variant-numeric:tabular-nums;text-align:center}
#full .stepper{position:sticky;left:0;bottom:0;max-width:480px;margin:auto;padding:8px 12px;background:#111;color:#eee;--line:#777}
#full{width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#111}#full>div{width:100%;height:100%;overflow:auto}
#full svg,#full canvas{display:block;max-width:none;height:auto;margin:auto}#shut{position:fixed;right:12px;top:12px;font:inherit;padding:8px 14px;z-index:1}
[hidden]{display:none!important}
@media(max-width:700px){.pair,.motion-pictures{grid-template-columns:1fr}dt{flex-basis:92px}.states div{display:block}}
${DICTIONARY_STYLES}`

const SCRIPT = `
const make=(tag,props={},...children)=>{const node=Object.assign(document.createElement(tag),props);node.append(...children);return node}
const all=[...document.querySelectorAll('article:not(.fault)')]
const stills=matchMedia('(prefers-reduced-motion: reduce)')

const draw=(pen,image,[x,y,w,h,left,top])=>pen.drawImage(image,left,top,w,h,x,y,w,h)

// Shows the steps of a motion beside each other. It draws them from the frames, so the page has no second picture of them.
const createStrip=(host,{sheet,size,frames},canvas)=>{
  const list=JSON.parse(frames)
  const steps=host.dataset.steps.split(',').map(Number)
  const [width,height]=size.split(',').map(Number)
  const [wide,high]=[${String(STEPS.wide)},Math.round(${String(STEPS.wide)}*height/width)]
  const whole={width:wide*${String(STEPS.columns)},height:high*Math.ceil(steps.length/${String(STEPS.columns)})}
  canvas.style.aspectRatio=whole.width+'/'+whole.height
  let image=null
  const show=(own)=>{
    if(image!==own)return
    Object.assign(canvas,whole)
    const [pen,one]=[canvas.getContext('2d'),make('canvas',{width,height}).getContext('2d')]
    pen.imageSmoothingQuality='high'
    let at=0
    for(const [place,step] of steps.entries()){
      while(at<=step)draw(one,image,list[at++])
      pen.drawImage(one.canvas,place%${String(STEPS.columns)}*wide,Math.floor(place/${String(STEPS.columns)})*high,wide,high)
    }
    image=null
  }
  return {
    width:whole.width,
    // Far from the window, the picture leaves the memory too.
    load:(isNear)=>{
      image=isNear?make('img',{src:sheet,onload:(event)=>show(event.target)}):null
      if(!isNear)Object.assign(canvas,{width:1,height:1})
    },
  }
}

// Plays the frames of a motion. A frame has only the rectangle that changed, so a step back draws from the first frame on.
const createPlayer=(host,{sheet,size,frames,name},canvas,start=null)=>{
  const list=JSON.parse(frames)
  const pen=canvas.getContext('2d')
  const [width,height]=size.split(',').map(Number)
  Object.assign(canvas,{width,height})
  const button=(text,label,act)=>{const each=make('button',{type:'button',textContent:text,onclick:act});if(label)each.setAttribute('aria-label',label);return each}
  const range=make('input',{type:'range',min:1,max:list.length,value:1,oninput:()=>{stop();show(range.value-1)}})
  range.setAttribute('aria-label','Frame of: '+name)
  const words=make('output',{textContent:'Frame 1 of '+list.length})
  let image=null,at=-1,wanted=start?start.at:0,timer=0,isPlaying=start?start.isPlaying:!stills.matches,isSeen=false
  const play=button('',null,()=>{if(isPlaying)stop();else{isPlaying=true;label();next()}})
  const label=()=>{play.textContent=isPlaying?'Pause':'Play'}
  const show=(index)=>{
    wanted=(index+list.length)%list.length
    range.value=wanted+1
    words.value='Frame '+(wanted+1)+' of '+list.length
    if(!image?.naturalWidth)return
    for(let each=wanted>at?at+1:0;each<=wanted;each++)draw(pen,image,list[each])
    at=wanted
  }
  const next=()=>{
    clearTimeout(timer)
    if(!isPlaying||!isSeen||!image?.naturalWidth)return
    timer=setTimeout(()=>{show(wanted+1);next()},list[wanted][6])
  }
  const stop=()=>{isPlaying=false;clearTimeout(timer);label()}
  const step=(by)=>()=>{stop();show(wanted+by)}
  host.append(make('div',{className:'stepper'},button('Previous','Previous frame',step(-1)),play,button('Next','Next frame',step(1)),range,words))
  label()
  show(wanted)
  return {
    stop,
    // Far from the window, the picture leaves the memory: a phone has little of it.
    load:(isNear)=>{
      if(!isNear){clearTimeout(timer);image=null;return}
      if(image)return
      image=make('img',{src:sheet,onload:()=>{show(wanted);next()},onerror:()=>{words.value='The frames did not load.'}})
    },
    see:(isNow)=>{isSeen=isNow;next()},
    get state(){return{at:wanted,isPlaying}},
  }
}
const players=new Map()
for(const host of document.querySelectorAll('.player')){
  const canvas=make('canvas')
  canvas.setAttribute('role','img')
  canvas.setAttribute('aria-label',host.dataset.name)
  const picture=make('button',{type:'button',className:'picture'},canvas)
  picture.setAttribute('aria-label',host.dataset.name+'. Show it in full size.')
  host.append(picture)
  players.set(host,createPlayer(host,host.dataset,canvas))
}
const strips=new Map()
for(const host of document.querySelectorAll('.strip')){
  const canvas=make('canvas')
  host.append(canvas)
  strips.set(host,createStrip(host,host.previousElementSibling.dataset,canvas))
}

const near=new IntersectionObserver((seen)=>{for(const {isIntersecting,target} of seen){
  if(isIntersecting)for(const each of target.querySelectorAll('[data-src]')){each.setAttribute('href',each.dataset.src);delete each.dataset.src}
  for(const host of target.querySelectorAll('.player'))players.get(host).load(isIntersecting)
  for(const host of target.querySelectorAll('.strip'))strips.get(host).load(isIntersecting)
}},{rootMargin:'1200px'})
for(const each of all)near.observe(each)
const visible=new IntersectionObserver((seen)=>{for(const {isIntersecting,target} of seen)players.get(target).see(isIntersecting)})
for(const host of players.keys())visible.observe(host)

const form=document.getElementById('filters')
const reviews=new Map()
const filter=()=>{
  const {state,room,review}=Object.fromEntries(new FormData(form))
  for(const each of all){
    const own=reviews.get(each)
    const isOther=review&&own&&(review==='open'?own==='reviewed':own!==review)
    each.hidden=Boolean((state!==''&&each.dataset.state!==state)||(room!==''&&each.dataset.room!==room)||isOther)
  }
  for(const each of [...document.querySelectorAll('.zone,.room')])each.hidden=!each.querySelector('article:not([hidden])')
  document.getElementById('nothing').hidden=all.some((each)=>!each.hidden)
}
form.addEventListener('change',filter)
filter()

const full=document.getElementById('full')
let large=null
document.addEventListener('click',(event)=>{
  const link=event.target.closest('a[href^="#"]')
  const goal=link&&document.getElementById(link.hash.slice(1))
  if(goal?.hidden&&goal.matches('.term')){words.value='';search()}
  else if(goal?.hidden){form.reset();filter()}
  const picture=event.target.closest('.picture')
  if(!picture)return
  const host=picture.closest('.player')
  const place=full.lastElementChild
  const isStrip=picture.matches('.strip')
  const copy=host||isStrip?make('canvas'):picture.firstElementChild.cloneNode(true)
  place.replaceChildren(copy)
  if(host){
    large=createPlayer(place,host.dataset,copy,players.get(host).state)
    players.get(host).stop()
    large.load(true)
    large.see(true)
  }
  const strip=isStrip?createStrip(picture,picture.previousElementSibling.dataset,copy):null
  strip?.load(true)
  copy.style.width=(strip?.width??copy.dataset.width??copy.width)/Math.min(2,devicePixelRatio)+'px'
  full.showModal()
})
full.addEventListener('close',()=>{large?.load(false);large=null;full.lastElementChild.replaceChildren()})
document.getElementById('shut').addEventListener('click',()=>full.close())

${DICTIONARY_SCRIPT}
const reasonOf=${reasonOf.toString()}

// The marks of the reader: the collection "reviews" has one document for each element, { pictures, at }.
const startReviews=async()=>{
  const note=document.getElementById('no-reviews')
  const NONE='The page has no database here, so it shows no review marks. All other parts work.'
  const slow=setTimeout(()=>{note.textContent=NONE},10000)
  const fail=()=>{clearTimeout(slow);if(reviews.size===0)note.textContent=NONE}
  let store
  try{
    const db=await window.claude?.use('db')
    if(!db)throw new Error('no database')
    store=db.collection('reviews')
  }catch{fail();return}
  const sheets=all.filter((each)=>each.dataset.pictures).map((article)=>{
    // One is at the name of the element, and one below its last picture.
    const places=[...article.querySelectorAll('.review')].map((place)=>{const [badge,button,error]=place.children;return{place,badge,button,error}})
    const act=async()=>{
      for(const {button,error} of places){button.disabled=true;error.textContent=''}
      try{
        if(reviews.get(article)==='reviewed')await store.doc(article.id).delete()
        else await store.doc(article.id).set({pictures:article.dataset.pictures,at:new Date().toISOString()})
      }catch{for(const {error} of places)error.textContent='Not saved. Try again.'}
      for(const {button} of places)button.disabled=false
    }
    for(const {button} of places)button.addEventListener('click',act)
    return {article,places,history:JSON.parse(article.dataset.history)}
  })
  // How many elements a build changed.
  const builds=new Map()
  for(const {history} of sheets)for(const {build,changed,added} of history)if(changed.length+added.length>0)builds.set(build,(builds.get(build)??0)+1)
  const paint=(marks)=>{
    const count={'':sheets.length,open:0,again:0,reviewed:0}
    for(const {article,places,history} of sheets){
      const mark=marks.get(article.id)
      const reason=mark?reasonOf(history,mark.pictures,(build)=>builds.get(build)??0):null
      const review=!mark?'none':reason===null?'reviewed':'again'
      reviews.set(article,review)
      if(review in count)count[review]++
      if(review!=='reviewed')count.open++
      const day=mark?.at?' '+new Date(mark.at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):''
      for(const {place,badge,button} of places){
        badge.textContent={none:'Not reviewed yet',reviewed:'Reviewed'+day,again:'Needs re-review'}[review]
        badge.dataset.review=review
        button.textContent=review==='reviewed'?'Undo':'Mark as reviewed'
        place.hidden=false
      }
      Object.assign(article.querySelector('.reason'),{textContent:reason??'',hidden:reason===null})
    }
    for(const each of form.querySelectorAll('[name=review]'))each.nextElementSibling.textContent=count[each.value]
    document.getElementById('reviews').hidden=false
    note.hidden=true
  }
  store.onSnapshot((found)=>{
    clearTimeout(slow)
    const isFirst=reviews.size===0
    paint(new Map(found.docs.map((each)=>[each.id,each.data()])))
    // A new mark leaves its element in the list until the reader filters again, so nothing jumps under the pointer.
    if(isFirst)filter()
  },fail)
}
void startReviews()
`
