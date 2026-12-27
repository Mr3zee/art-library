import type { Entry, Region, Sheet } from './html.ts'
import { escape, stillKey } from './markup.ts'
import { anchorOf, rankOf, type Terms } from './terms.ts'
import { GROUPS, type Term } from './terms/term.ts'

/** The dictionary on the page of the catalog: the entries, their search, and the links between them and the elements. */

const ROOM_WORDS = { books: 'book room', films: 'film room', games: 'games room', both: 'all rooms' } as const

type Shown = ReadonlyMap<string, Entry>

/** The picture of an entry, from the sheet of an element. An older shoot can lack the state, and then the entry shows the element as the reader sees it. */
function pictureOf({ elements = [], shownIn = [], picture, planned }: Term, shown: Shown): { id: string; sheet: Sheet; region: Region } | null {
  const id = picture?.of ?? elements[0] ?? shownIn[0]
  const entry = id === undefined ? undefined : shown.get(id)
  if (planned || id === undefined || !entry?.sheet || !entry.result) return null
  const { sheet, result } = entry
  const usual = result.stills.find(({ view, light }) => view === 'front' && light === 'day')
  const region = (picture && sheet.stills[stillKey({ view: 'front', ...picture, light: 'day' })]) ?? (usual && sheet.stills[stillKey(usual)])
  return region ? { id, sheet, region } : null
}

/** Links to elements. Two rooms can have an element with the same name, so such a link names the room too. */
function linksTo(ids: readonly string[], shown: Shown): string {
  const own = ids.flatMap((id) => shown.get(id)?.element ?? [])
  return own.map(({ id, name, room }) => `<a href="#${id}">${escape(name)}${own.filter((each) => each.name === name).length > 1 ? `, ${ROOM_WORDS[room]}` : ''}</a>`).join('; ')
}

function writeTerm(term: Term, shown: Shown): string {
  const { name, also = [], text, where, elements = [], shownIn = [], planned } = term
  const found = pictureOf(term, shown)
  const [own, others] = [linksTo(elements, shown), linksTo(shownIn, shown)]
  const picture = found ? `<a class="thumb" href="#${found.id}" aria-label="${escape(`${name}: go to its pictures`)}"><canvas data-sheet="${found.sheet.name}" data-cut="${[found.region.x, found.region.y, found.region.width, found.region.height].join(',')}"></canvas></a>` : ''
  return `<div class="term" id="${anchorOf(term)}" data-names="${escape(JSON.stringify([name, ...also]))}">${picture}<div><h4>${escape(name)}${planned ? ` <span class="badge">Planned, ${planned.join(', ')}</span>` : ''}</h4>${also.length > 0 ? `<p class="also">Also: ${escape(also.join(', '))}</p>` : ''}
<p class="meaning">${escape(text)}</p>${where === undefined ? '' : `<p class="also">Where: ${escape(where)}</p>`}${own ? `<p class="links">In the catalog: ${own}</p>` : ''}${others ? `<p class="links">See it in: ${others}</p>` : ''}</div></div>`
}

/** The section of the page with all entries. */
export function writeDictionary(terms: Terms, entries: readonly Entry[]): string {
  const shown: Shown = new Map(entries.map((entry) => [entry.element.id, entry]))
  const groups = Object.entries(GROUPS).map(([group, name]) => `<section class="terms"><h3>${name} <small></small></h3>${terms[group as keyof typeof GROUPS].map((term) => writeTerm(term, shown)).join('\n')}</section>`)
  return `<section id="dictionary"><h2>Dictionary of names</h2><p>The names in the reports, in plain words. Press a picture or a link to go to the element.</p>
<form id="search" role="search"><label for="words">Find a name</label><input type="search" id="words" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="for example: the ring"><p class="stamp"><span id="found" role="status"></span> <a href="#top">Back to the top</a></p></form>
<div id="terms">${groups.join('\n')}</div><p id="no-term" hidden>No entry has these words.</p></section>`
}

/** The line of an element with the links to its entry, and to the entries of its parts. */
export function writeNames(id: string, terms: Terms): string {
  const own = [...terms.things.filter(({ elements }) => elements?.includes(id)), ...terms.things.filter(({ shownIn, planned }) => !planned && shownIn?.includes(id))]
  return own.length === 0 ? '' : `<p class="names">In the dictionary: ${own.map((term) => `<a href="#${anchorOf(term)}">${escape(term.name)}</a>`).join(', ')}</p>`
}

export const DICTIONARY_STYLES = `
.way{display:inline-flex;align-items:center;min-height:44px;padding:8px 16px;border:1px solid currentColor;border-radius:8px;font-weight:600;text-decoration:none}
#dictionary{min-height:100dvh}#search{position:sticky;top:0;z-index:1;background:var(--ground);padding:8px 0;border-bottom:1px solid var(--line)}
#search label{display:block;font-weight:600}#words{font:inherit;width:100%;min-height:44px;padding:8px 12px;color:inherit;background:var(--card);border:1px solid var(--quiet);border-radius:8px}
#words:focus-visible,.way:focus-visible,.thumb:focus-visible{outline:3px solid var(--amber);outline-offset:2px}#search p{display:flex;justify-content:space-between;gap:16px;margin:6px 0 0}#search a{padding:4px 0}
.term{display:flex;gap:16px;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:12px 16px;margin:8px 0;scroll-margin-top:136px}.term:target{border-color:var(--amber)}
.term>div{flex:1;min-width:0}.term h4{margin:0;font-size:17px}.term p{margin:4px 0;overflow-wrap:anywhere}.also,.links,.names{color:var(--quiet);font-size:14px}.links a,.names a{display:inline-block;padding:3px 0}
.thumb{flex:0 0 144px;height:108px;display:flex;align-items:center;justify-content:center;background:#8d8b88;border-radius:4px;overflow:hidden}.thumb canvas{display:block;max-width:100%;max-height:100%}
@media(max-width:700px){.term{gap:12px;padding:10px 12px}.thumb{flex-basis:88px;height:66px}}
`

export const DICTIONARY_SCRIPT = `
const rankOf=${rankOf.toString()}

const words=document.getElementById('words')
const terms=[...document.querySelectorAll('.term')].map((place)=>({place,group:place.parentElement,names:JSON.parse(place.dataset.names),text:place.querySelector('.meaning').textContent}))
const groups=[...document.querySelectorAll('.terms')]
const search=()=>{
  const isEmpty=words.value.trim()===''
  const found=terms.map((term)=>({...term,rank:rankOf(words.value,term.names,term.text)}))
  for(const {place,rank} of found)place.hidden=rank===0
  const best=(group)=>Math.min(...found.filter((term)=>term.group===group&&term.rank>0).map(({rank})=>rank))
  for(const group of groups){
    const own=found.filter((term)=>term.group===group&&term.rank>0).sort((a,b)=>a.rank-b.rank)
    group.append(...own.map(({place})=>place))
    group.hidden=own.length===0
    group.querySelector('h3 small').textContent=own.length
  }
  // The group with the best answer is the first one.
  document.getElementById('terms').append(...[...groups].sort((a,b)=>isEmpty||best(a)===best(b)?0:best(a)-best(b)))
  const count=found.filter(({rank})=>rank>0).length
  document.getElementById('found').textContent=isEmpty?count+' entries':count+' of '+terms.length+' entries'
  document.getElementById('no-term').hidden=count>0
}
words.addEventListener('input',()=>{
  search()
  // The answers are at the start of the list, and the reader can be far below it.
  const list=document.getElementById('terms')
  if(list.getBoundingClientRect().top<0)document.getElementById('search').parentElement.scrollIntoView()
})
document.getElementById('search').addEventListener('submit',(event)=>{event.preventDefault();words.blur()})
search()

// The small pictures come out of the sheets of the elements. One sheet at a time is in the memory: a phone has little of it.
const waiting=new Set()
let isCutting=false
const cutNext=()=>{
  const [first]=waiting
  if(isCutting||!first)return
  isCutting=true
  const own=[...waiting].filter((canvas)=>canvas.dataset.sheet===first.dataset.sheet)
  for(const canvas of own)waiting.delete(canvas)
  const next=()=>{isCutting=false;cutNext()}
  make('img',{onload:({target})=>{
    for(const canvas of own){
      const [x,y,width,height]=canvas.dataset.cut.split(',').map(Number)
      const scale=Math.min(288/width,216/height)
      Object.assign(canvas,{width:Math.round(width*scale),height:Math.round(height*scale)})
      const pen=canvas.getContext('2d')
      pen.imageSmoothingQuality='high'
      pen.drawImage(target,x,y,width,height,0,0,canvas.width,canvas.height)
    }
    next()
  },onerror:()=>{for(const canvas of own)canvas.parentElement.hidden=true;next()},src:first.dataset.sheet})
}
const seen=new IntersectionObserver((all)=>{
  for(const {isIntersecting,target} of all)if(isIntersecting){seen.unobserve(target);waiting.add(target.querySelector('canvas'))}
  cutNext()
},{rootMargin:'400px'})
for(const each of document.querySelectorAll('.thumb'))seen.observe(each)
`
