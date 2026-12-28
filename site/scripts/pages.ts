import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Marked, type Token, type Tokens } from 'marked'

export { Marked }

export const site = fileURLToPath(new URL('..', import.meta.url))
export const root = join(site, '..')
export const content = join(site, 'content')
export const output = join(site, 'dist')

export type PartId = 'use' | 'run'
export interface Part {
  id: PartId
  name: string
  /** The pages in the order of the navigation. Each one is a file in content/<id>. */
  pages: string[]
}

/** The two parts of the site. A new page needs a line here. */
export const PARTS: Part[] = [
  {
    id: 'use',
    name: 'Use your library',
    pages: ['index', 'first-visit', 'room', 'add-books', 'films', 'library-card', 'shelves', 'friends', 'keyboard', 'privacy', 'questions'],
  },
  {
    id: 'run',
    name: 'Run an instance',
    pages: ['index', 'quick-start', 'accounts', 'modes', 'server', 'proxies', 'home', 'settings', 'backup', 'update', 'monitoring', 'troubleshooting', 'security', 'uninstall'],
  },
]
/** The pages outside of the two parts. */
const OTHERS = ['index', 'next', 'licenses', '404']

export interface Heading {
  depth: number
  text: string
  id: string
  /** The names of the objects of the room that this section explains, as in the table "World objects" of docs/product.md. */
  objects: string[]
}

export interface Page {
  /** `use/room`, without an extension */
  path: string
  part: Part | null
  title: string
  /** The name in the navigation */
  short: string
  description: string
  headings: Heading[]
  tokens: Token[]
}

export const marked = new Marked({ gfm: true })

/** The address of the repository. The CI knows it. Elsewhere, the site shows a placeholder, so no file has the name of the owner. */
export const repository = `https://github.com/${process.env['GITHUB_REPOSITORY'] ?? 'OWNER/art-library'}`

export const slugOf = (text: string) =>
  text.toLowerCase().replace(/[’'“”"]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/** The text of a heading without its marks, for the navigation and the search. */
export function plain(tokens: Token[] | undefined): string {
  return (tokens ?? []).map((token) => ('tokens' in token && token.tokens ? plain(token.tokens) : 'text' in token ? String(token.text) : token.type === 'br' ? ' ' : '')).join('')
    .replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'")
}

/** `## The lamp {objects: Hanging lamp; Another object}`: the marks at the end of a heading. */
const MARKS = /\s*\{objects: ([^}]+)\}\s*$/

function load(path: string, part: Part | null): Page {
  const file = join(content, `${path}.md`)
  if (!existsSync(file)) throw new Error(`site/content/${path}.md is missing.`)
  const text = readFileSync(file, 'utf8').replaceAll('{{repository}}', repository)
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text)
  if (!match) throw new Error(`site/content/${path}.md has no lines with title and description at the start.`)
  const fields = new Map((match[1] ?? '').split('\n').map((line) => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()]))
  const field = (name: string) => {
    const value = fields.get(name)
    if (!value) throw new Error(`site/content/${path}.md has no ${name}.`)
    return value
  }
  const tokens = marked.lexer(text.slice(match[0].length))
  const headings: Heading[] = []
  for (const token of tokens) {
    if (token.type !== 'heading') continue
    const heading = token as Tokens.Heading
    const marks = MARKS.exec(heading.text)
    if (marks) {
      const last = heading.tokens.at(-1)
      if (last?.type === 'text') Object.assign(last, { text: (last as Tokens.Text).text.replace(/\s*\{objects:.*$/, ''), raw: '' })
    }
    const name = plain(heading.tokens)
    const id = slugOf(name)
    if (headings.some((each) => each.id === id)) throw new Error(`site/content/${path}.md has two headings "${name}".`)
    headings.push({ depth: heading.depth, text: name, id, objects: marks?.[1]?.split(';').map((each) => each.trim()) ?? [] })
  }
  return { path, part, title: field('title'), short: fields.get('short') ?? field('title'), description: field('description'), headings, tokens }
}

export const loadPages = (): Page[] => [
  ...OTHERS.map((name) => load(name, null)),
  ...PARTS.flatMap((part) => part.pages.map((name) => load(`${part.id}/${name}`, part))),
]

/** All tokens of a page, also the ones in lists, tables, and quotes. */
export function walk(tokens: Token[], visit: (token: Token) => void) {
  for (const token of tokens) {
    visit(token)
    if (token.type === 'table') {
      const { header, rows } = token as Tokens.Table
      for (const cell of [...header, ...rows.flat()]) walk(cell.tokens, visit)
    } else if (token.type === 'list') walk((token as Tokens.List).items, visit)
    else if ('tokens' in token && token.tokens) walk(token.tokens, visit)
  }
}

/** The text of a code block. With `file=…`, it is the file of the repository, so an example is always the tested file. */
export function codeOf({ lang, text }: Tokens.Code): { language: string; file: string | null; title: string | null; text: string } {
  const [language = ''] = (lang ?? '').split(' ')
  const file = /\bfile=(\S+)/.exec(lang ?? '')?.[1] ?? null
  const title = /\btitle="([^"]*)"/.exec(lang ?? '')?.[1] ?? null
  if (!file) return { language, file, title, text }
  const path = join(root, file)
  if (!existsSync(path)) throw new Error(`The file ${file} of a code block doesn't exist.`)
  return { language, file, title: title ?? file, text: readFileSync(path, 'utf8').trimEnd() }
}
