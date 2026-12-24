import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Tokens } from 'marked'
import { codeOf, content, escapeHtml, loadPages, Marked, output, PARTS, plain, repository, root, site, type Page } from './pages.ts'
import { paletteCss } from './palette.ts'

/** Builds the site into site/dist. All links are relative, so it works below each address, and also from the disk. */
export function build(): number {
  const start = performance.now()
  const pages = loadPages()
  // The build writes only these files, so it removes only them, one by one.
  if (existsSync(output)) for (const entry of readdirSync(output, { recursive: true, withFileTypes: true })) if (entry.isFile()) rmSync(join(entry.parentPath, entry.name))
  const write = (path: string, data: string | Buffer) => {
    const file = join(output, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, data)
  }

  for (const page of pages) write(`${page.path}.html`, render(page, pages))
  write('search.json', JSON.stringify(searchIndex(pages)))
  write('style.css', fontCss(write) + paletteCss + readFileSync(join(site, 'styles/site.css'), 'utf8'))
  copyFileSync(join(site, 'client/site.js'), join(output, 'site.js'))
  for (const name of readdirSync(join(site, 'images'))) write(`images/${name}`, readFileSync(join(site, 'images', name)))
  for (const name of ['OFL-1.1.txt', 'Apache-2.0.txt']) write(`licenses/${name}`, readFileSync(join(root, 'web/public/licenses', name)))
  console.log(`Built ${String(pages.length)} pages in ${((performance.now() - start) / 1000).toFixed(1)} s: site/dist`)
  return pages.length
}

const FONTS = [
  // The letters of EB Garamond are small for their size, so they get larger here and not in each rule.
  { family: 'EB Garamond', package: '@fontsource-variable/eb-garamond', file: 'eb-garamond-SUBSET-wght-normal', weight: '400 800', style: 'normal', more: 'size-adjust: 110%;' },
  { family: 'EB Garamond', package: '@fontsource-variable/eb-garamond', file: 'eb-garamond-SUBSET-wght-italic', weight: '400 800', style: 'italic', more: 'size-adjust: 110%;' },
  { family: 'Special Elite', package: '@fontsource/special-elite', file: 'special-elite-SUBSET-400-normal', weight: '400', style: 'normal', more: '' },
  { family: 'Caveat', package: '@fontsource-variable/caveat', file: 'caveat-SUBSET-wght-normal', weight: '400 700', style: 'normal', more: '' },
]
/** The ranges of the packages. A page loads a file only when it has a letter of its range. */
const SUBSETS = {
  latin: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
  'latin-ext': 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2C60-2C7F',
}

function fontCss(write: (path: string, data: Buffer) => void) {
  return FONTS.flatMap(({ family, package: name, file, weight, style, more }) =>
    Object.entries(SUBSETS).map(([subset, range]) => {
      const woff = `${file.replace('SUBSET', subset)}.woff2`
      write(`fonts/${woff}`, readFileSync(join(site, 'node_modules', name, 'files', woff)))
      return `@font-face { font-family: "${family}"; src: url("fonts/${woff}") format("woff2"); font-weight: ${weight}; font-style: ${style}; font-display: swap; unicode-range: ${range}; ${more} }\n`
    }),
  ).join('')
}

/** The size of a WebP picture, so that the text doesn't jump while the picture loads. */
function sizeOf(file: string): [number, number] {
  const data = readFileSync(file)
  const kind = data.toString('latin1', 12, 16)
  if (kind === 'VP8 ') return [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff]
  if (kind === 'VP8X') return [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1]
  throw new Error(`${file} isn't a WebP picture that the build knows.`)
}

const CALLOUTS: Record<string, string> = { NOTE: 'Note', TIP: 'Tip', WARNING: 'Warning', COMING: 'Coming' }

function createRenderer(page: Page, pages: Page[]) {
  const markdown = new Marked({ gfm: true })
  const up = '../'.repeat(page.path.split('/').length - 1)
  let headingAt = 0
  let pictures = 0
  markdown.use({
    renderer: {
      heading({ tokens, depth }) {
        const heading = page.headings[headingAt++]
        if (!heading) throw new Error('A heading is missing.')
        return `<h${String(depth)} id="${heading.id}">${this.parser.parseInline(tokens)} <a class="anchor" href="#${heading.id}" aria-label="Link to this section">#</a></h${String(depth)}>\n`
      },
      link({ href, tokens }) {
        const text = this.parser.parseInline(tokens)
        if (/^https?:/.test(href)) return `<a href="${escapeHtml(href)}" rel="noreferrer">${text}</a>`
        const [path = '', anchor] = href.split('#')
        if (!path) return `<a href="#${anchor ?? ''}">${text}</a>`
        if (!path.endsWith('.md')) return `<a href="${escapeHtml(href)}">${text}</a>`
        const target = relative(content, join(content, dirname(page.path), path)).replace(/\.md$/, '')
        if (!pages.some((each) => each.path === target)) throw new Error(`site/content/${page.path}.md has a link to ${path}, and this page doesn't exist.`)
        return `<a href="${path.replace(/\.md$/, '.html')}${anchor ? `#${anchor}` : ''}">${text}</a>`
      },
      image({ href, title, text }) {
        const file = join(site, 'images', href)
        if (!existsSync(file)) throw new Error(`site/content/${page.path}.md has the picture ${href}, and site/images doesn't have it.`)
        if (!text) throw new Error(`The picture ${href} on ${page.path} has no text for a reader who can't see it.`)
        const [width, height] = sizeOf(file)
        // The first picture is most likely in the window already.
        const loading = pictures++ === 0 ? '' : ' loading="lazy"'
        return `<img src="${up}images/${href}" alt="${escapeHtml(text)}" width="${String(Math.round(width / 2))}" height="${String(Math.round(height / 2))}"${loading} decoding="async">${title ? `<span class="caption">${escapeHtml(title)}</span>` : ''}`
      },
      paragraph({ tokens }) {
        const text = this.parser.parseInline(tokens)
        return tokens.every(({ type, raw }) => type === 'image' || !raw.trim()) ? `<div class="picture">${text}</div>\n` : `<p>${text}</p>\n`
      },
      blockquote({ tokens }) {
        const [first, ...rest] = tokens
        const kind = /^\[!(\w+)\]\n?/.exec(first && 'text' in first ? String(first.text) : '')?.[1]
        if (!kind || !(kind in CALLOUTS)) throw new Error(`site/content/${page.path}.md has a quote without [!NOTE], [!TIP], [!WARNING], or [!COMING].`)
        const paragraph = first as Tokens.Paragraph
        const text = paragraph.tokens.at(0)
        if (text?.type === 'text') Object.assign(text, { text: (text as Tokens.Text).text.replace(/^\[!\w+\]\n?/, '') })
        return `<aside class="note" data-kind="${kind.toLowerCase()}"><p class="note-head">${CALLOUTS[kind] ?? ''}</p>${this.parser.parse([paragraph, ...rest])}</aside>\n`
      },
      code(token) {
        const { language, title, text } = codeOf(token)
        const head = title ? `<p class="code-head">${escapeHtml(title)}</p>` : ''
        return `<div class="code">${head}<pre tabindex="0"><code${language ? ` data-language="${language}"` : ''}>${escapeHtml(text)}</code></pre></div>\n`
      },
      table({ header, rows, align }) {
        const cell = (tag: string, { tokens }: Tokens.TableCell, index: number) => `<${tag}${tag === 'th' ? ' scope="col"' : ''}${align[index] ? ` class="${align[index]}"` : ''}${tag === 'td' ? ` data-label="${escapeHtml(plain(header[index]?.tokens))}"` : ''}>${this.parser.parseInline(tokens)}</${tag}>`
        const head = header.map((each, index) => cell('th', each, index)).join('')
        const body = rows.map((row) => `<tr>${row.map((each, index) => cell('td', each, index)).join('')}</tr>`).join('\n')
        return `<div class="table${header.length > 2 ? ' wide' : ''}" tabindex="0" role="group" aria-label="Table: ${escapeHtml(header.map(({ tokens }) => plain(tokens)).join(', '))}"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>\n`
      },
      html() {
        throw new Error(`site/content/${page.path}.md has HTML. Write Markdown.`)
      },
    },
  })
  return (tokens: Page['tokens']) => {
    headingAt = 0
    return markdown.parser(tokens)
  }
}

function render(page: Page, pages: Page[]): string {
  // The host serves this page at each wrong address, so its links need the base of the site.
  const isLost = page.path === '404'
  const up = '../'.repeat(page.path.split('/').length - 1)
  const { part } = page
  const isHome = page.path === 'index'
  const at = part ? part.pages.indexOf(page.path.split('/')[1] ?? '') : -1
  const pageOf = (name: string | undefined) => pages.find(({ path }) => part && name && path === `${part.id}/${name}`)
  const [before, after] = [pageOf(part?.pages[at - 1]), pageOf(part?.pages[at + 1])]
  const sections = page.headings.filter(({ depth }) => depth === 2)
  const navigation = part
    ? `<nav class="pages" aria-label="${part.name}"><details><summary>${part.name}: ${escapeHtml(page.short)}</summary><ul>${part.pages.map((name) => {
        const each = pageOf(name)
        const isCurrent = each === page
        const inner = isCurrent && sections.length > 1 ? `<ul>${sections.map(({ id, text }) => `<li><a href="#${id}">${escapeHtml(text)}</a></li>`).join('')}</ul>` : ''
        return `<li><a href="${name}.html"${isCurrent ? ' aria-current="page"' : ''}>${escapeHtml(each?.short ?? '')}</a>${inner}</li>`
      }).join('')}</ul></details></nav>`
    : ''
  const base = process.env['SITE_BASE'] ?? (process.env['GITHUB_REPOSITORY'] ? `/${process.env['GITHUB_REPOSITORY'].split('/')[1] ?? ''}/` : '/')
  return `<!doctype html>
<html lang="en-US">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(isHome ? page.title : `${page.title} · Art Library`)}</title>
<meta name="description" content="${escapeHtml(page.description)}">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; script-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'self'">
${isLost ? `<base href="${base.endsWith('/') ? base : `${base}/`}">\n` : ''}<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect x='2' y='2' width='4' height='12' fill='%2317402d'/%3E%3Crect x='6' y='4' width='3' height='10' fill='%23b98d3e'/%3E%3Crect x='9' y='3' width='5' height='11' fill='%23982a23'/%3E%3C/svg%3E">
<link rel="stylesheet" href="${up}style.css">
<script src="${up}site.js" defer></script>
</head>
<body data-part="${part?.id ?? 'none'}">
<a class="skip" href="#content">Go to the text</a>
<header class="top">
<a class="name" href="${up}index.html">Art Library</a>
<nav class="tabs" aria-label="The two parts">${PARTS.map(({ id, name }) => `<a href="${up}${id}/index.html"${id === part?.id ? ' aria-current="true"' : ''}>${name}</a>`).join('')}</nav>
<div class="search" data-index="${up}" hidden><label for="search">Search</label><input id="search" type="search" autocomplete="off" spellcheck="false" aria-controls="found"><div id="found" hidden></div><p class="unseen" role="status"></p></div>
</header>
<div class="sheet">
${navigation}
<main id="content" tabindex="-1">
<h1>${escapeHtml(page.title)}</h1>
${isLost ? '' : `<p class="lead">${escapeHtml(page.description)}</p>`}
${createRenderer(page, pages)(page.tokens)}
${before || after ? `<nav class="turn" aria-label="Next and previous page">${before ? `<a rel="prev" href="${before.path.split('/')[1] ?? ''}.html"><span>Before</span> ${escapeHtml(before.short)}</a>` : '<span></span>'}${after ? `<a rel="next" href="${after.path.split('/')[1] ?? ''}.html"><span>Next</span> ${escapeHtml(after.short)}</a>` : ''}</nav>` : ''}
</main>
</div>
<footer class="foot"><p>Art Library is free software under the AGPL-3.0. This is an early version.</p><p><a href="${up}next.html">What comes next</a> <a href="${up}licenses.html">Fonts and licenses</a> <a href="${repository}" rel="noreferrer">Source code</a></p></footer>
</body>
</html>
`
}

interface Entry { page: string; part: string; heading: string; url: string; text: string }

/** One entry for each section. The page loads the file only when somebody uses the search. */
function searchIndex(pages: Page[]): Entry[] {
  return pages.filter(({ path }) => path !== '404').flatMap((page) => {
    const entries: Entry[] = [{ page: page.title, part: page.part?.name ?? '', heading: '', url: `${page.path}.html`, text: page.description }]
    let at = 0
    for (const token of page.tokens) {
      if (token.type === 'heading') {
        const heading = page.headings[at++]
        entries.push({ page: page.title, part: page.part?.name ?? '', heading: heading?.text ?? '', url: `${page.path}.html#${heading?.id ?? ''}`, text: '' })
      } else {
        const last = entries.at(-1)
        if (last) last.text += ` ${textOf(token)}`
      }
    }
    for (const entry of entries) entry.text = entry.text.replace(/\s+/g, ' ').trim()
    return entries
  })
}

function textOf(token: Page['tokens'][number]): string {
  if (token.type === 'table') {
    const { header, rows } = token as Tokens.Table
    return [header, ...rows].map((row) => row.map(({ tokens }) => plain(tokens)).join(' ')).join(' ')
  }
  if (token.type === 'list') return (token as Tokens.List).items.map((item) => item.tokens.map(textOf).join(' ')).join(' ')
  if (token.type === 'code') return codeOf(token as Tokens.Code).file ? '' : (token as Tokens.Code).text
  if (token.type === 'blockquote') return (token as Tokens.Blockquote).tokens.map(textOf).join(' ').replace(/\[!\w+\]/, '')
  return 'tokens' in token && token.tokens ? plain(token.tokens) : 'text' in token ? String(token.text) : ''
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build()
