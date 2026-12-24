// Everything here is an extra. The site works for reading without it.
'use strict'

// The list of the pages is always open beside the text of a wide window.
const wide = matchMedia('(min-width: 60rem)')
const list = document.querySelector('.pages details')
const arrange = () => { if (list) list.open = wide.matches }
arrange()
wide.addEventListener('change', arrange)

if (navigator.clipboard) {
  for (const block of document.querySelectorAll('.code')) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'copy'
    button.textContent = 'Copy'
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(block.querySelector('code').textContent)
        button.textContent = 'Copied'
      } catch {
        button.textContent = 'Not possible'
      }
      setTimeout(() => { button.textContent = 'Copy' }, 1600)
    })
    block.classList.add('has-copy')
    // Before the code, so that the Tab key comes to it first.
    block.prepend(button)
  }
}

const box = document.querySelector('.search')
if (box && location.protocol.startsWith('http')) {
  const base = box.dataset.index
  const field = box.querySelector('input')
  const found = box.querySelector('#found')
  const status = box.querySelector('.unseen')
  let entries = null
  box.hidden = false

  const load = () => { entries ??= fetch(`${base}search.json`).then((answer) => answer.json()).catch(() => { entries = null; return [] }) }
  const simple = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  const count = (text, word) => simple(text).split(word).length - 1

  /** Each word must be in the section. A word in a title is worth more than one in the text. */
  const search = (all, words) => all
    .map((entry) => {
      const own = document.body.dataset.part === entry.url.split('/')[0] ? 3 : 0
      const scores = words.map((word) => count(entry.heading, word) * 12 + count(entry.page, word) * 5 + Math.min(4, count(entry.text, word)))
      return { entry, score: scores.includes(0) ? 0 : own + scores.reduce((sum, score) => sum + score, 0) }
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)

  const show = async () => {
    const words = simple(field.value).split(/\s+/).filter((word) => word.length > 1)
    if (words.length === 0) { found.hidden = true; status.textContent = ''; return }
    load()
    const all = await entries
    const results = search(all, words)
    found.replaceChildren(...results.map(({ entry }) => {
      const link = document.createElement('a')
      link.href = base + entry.url
      const title = document.createElement('b')
      title.textContent = entry.heading || entry.page
      const place = document.createElement('small')
      const at = Math.max(0, simple(entry.text).indexOf(words[0]) - 30)
      place.textContent = [entry.part, entry.heading ? entry.page : ''].filter(Boolean).join(' · ')
      link.append(title, place, entry.text ? `${at > 0 ? '…' : ''}${entry.text.slice(at, at + 110)}…` : '')
      return link
    }))
    if (results.length === 0) {
      const none = document.createElement('p')
      none.textContent = 'Nothing found. Try one simple word.'
      found.append(none)
    }
    found.hidden = false
    status.textContent = results.length === 1 ? '1 result' : `${results.length} results`
  }

  field.addEventListener('focus', load)
  field.addEventListener('input', show)
  box.addEventListener('keydown', (event) => {
    const links = [...found.querySelectorAll('a')]
    const at = links.indexOf(document.activeElement)
    if (event.key === 'Escape') { found.hidden = true; field.focus() }
    else if (event.key === 'ArrowDown') (links[at + 1] ?? links[0])?.focus()
    else if (event.key === 'ArrowUp') (at > 0 ? links[at - 1] : field).focus()
    else if (event.key === 'Enter' && event.target === field) links[0]?.click()
    else return
    event.preventDefault()
  })
  document.addEventListener('click', (event) => { if (!box.contains(event.target)) found.hidden = true })
}
