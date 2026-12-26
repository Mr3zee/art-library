import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, posix } from 'node:path'
import type { Tokens } from 'marked'
import exceptions from '../objects.json' with { type: 'json' }
import topics from '../topics.json' with { type: 'json' }
import { codeOf, loadPages, marked, output, plain, repository, root, site, walk } from './pages.ts'
import { contrast, dark, light, PAIRS } from './palette.ts'

/** Checks the built site and its sources. Run the build first. */
const problems: string[] = []
const report = (where: string, text: string) => problems.push(`${where}: ${text}`)
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const pages = loadPages()

checkLinks()
checkImages()
checkCommands()
checkSettings()
checkObjects()
checkTopics()
checkColors()
checkPrivacy()

if (problems.length) {
  console.error(problems.join('\n'))
  console.error(`\n${String(problems.length)} problems`)
  process.exitCode = 1
} else console.log('The site has no problems.')

/** Each link inside the site has its page and its section. The check lists the links to other sites and doesn't open them. */
function checkLinks() {
  const files = readdirSync(output, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => posix.relative(output, posix.join(entry.parentPath, entry.name)))
  const html = new Map(files.filter((file) => file.endsWith('.html')).map((file) => [file, readFileSync(join(output, file), 'utf8')]))
  const ids = new Map([...html].map(([file, text]) => [file, new Set([...text.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id))]))
  const outside = new Set<string>()
  let count = 0
  for (const [file, text] of html) {
    for (const [, tag = '', before = '', name = '', value = ''] of text.matchAll(/<(\w+)([^>]*?) (href|src)="([^"]*)"/g)) {
      if (tag === 'base' || value.startsWith('data:')) continue
      if (/^[a-z]+:/.test(value)) {
        if (tag !== 'a') report(file, `<${tag}${before}> loads ${value} from another host.`)
        outside.add(value)
        continue
      }
      count++
      if (value.startsWith('/')) {
        report(file, `The ${name} ${value} starts at the root of the host, and the site is in a directory.`)
        continue
      }
      const [path = '', anchor] = value.split('#')
      const target = path ? posix.normalize(posix.join(posix.dirname(file), path)) : file
      if (!files.includes(target)) report(file, `The link ${value} has no target.`)
      else if (anchor && !ids.get(target)?.has(anchor)) report(file, `The link ${value} has no section with this name.`)
    }
  }
  for (const file of files.filter((each) => /\.(css|js)$/.test(each))) {
    const text = readFileSync(join(output, file), 'utf8')
    if (/(?:url\(["']?|import\s+["']|fetch\(["'])(?:https?:)?\/\//.test(text)) report(file, 'It loads something from another host.')
  }
  console.log(`${String(count)} links inside the site. ${String(outside.size)} links to other sites, not opened:`)
  for (const link of [...outside].sort()) console.log(`  ${link}`)
}

function checkImages() {
  const names = readdirSync(join(site, 'images'))
  const used = new Set<string>()
  for (const { tokens } of pages) walk(tokens, (token) => { if (token.type === 'image') used.add((token as Tokens.Image).href) })
  for (const name of names) {
    if (!used.has(name)) report('site/images', `No page uses ${name}.`)
    if (statSync(join(site, 'images', name)).size > 300_000) report('site/images', `${name} has more than 300 KB.`)
  }
  if (names.length > 25) report('site/images', `There are ${String(names.length)} pictures. The limit is 25.`)
}

interface Code { where: string; language: string; text: string }

/** All code blocks and inline codes that a deployer reads, without the files that the page includes from the repository. */
function deployerCode() {
  const blocks: Code[] = []
  const inline: Code[] = []
  /** The files that the reader makes: blocks with a title that isn't a file of the repository */
  const own = new Set<string>()
  for (const { path, part, tokens } of pages) {
    if (part?.id !== 'run') continue
    walk(tokens, (token) => {
      if (token.type === 'code') {
        const { language, file, title, text } = codeOf(token as Tokens.Code)
        if (title && !file) own.add(title)
        if (!file) blocks.push({ where: path, language, text })
      } else if (token.type === 'codespan') inline.push({ where: path, language: '', text: plain([token]) })
    })
  }
  return { blocks, inline, own }
}

/** The Compose files that a deployer uses */
function composeFiles() {
  return ['deploy/compose.yaml', 'deploy/compose.server.yaml', 'deploy/metrics.yaml', 'deploy/proxies/nginx.yaml', 'deploy/proxies/traefik.yaml'].map((path) => ({ path, text: read(path) }))
}

/** The names of the services: the keys with two spaces below `services:`. */
function servicesOf(text: string) {
  const block = /^services:\n((?:[ \t#].*\n|\n)*)/m.exec(text)?.[1] ?? ''
  return [...block.matchAll(/^ {2}([a-z][\w-]*):/gm)].map(([, name = '']) => name)
}

/** The commands, files, services, options, ports, and paths of the API that the guides name exist in the repository. */
function checkCommands() {
  const { blocks, inline, own } = deployerCode()
  const compose = composeFiles()
  const services = new Set(compose.flatMap(({ text }) => servicesOf(text)))
  const profiles = new Set(compose.flatMap(({ text }) => [...text.matchAll(/profiles:\s*\[([^\]]*)\]/g)].flatMap(([, names = '']) => names.split(',').map((name) => name.trim().replace(/["']/g, '')))))
  const setup = [...compose.map(({ text }) => text), read('deploy/proxies/Caddyfile'), read('deploy/proxies/nginx.conf.template'), read('deploy/proxies/traefik-routes.yaml'), read('deploy/Dockerfile')].join('\n')
  const routes = new Set(kotlin('services/gateway/src/main').flatMap((text) => [...text.matchAll(/"(\/[^"\s]*)"/g)].flatMap(([, path = '']) => path.split('/'))))
  for (const { where, language, text } of blocks) {
    if (language !== 'sh') continue
    // A command that goes on in the next line is one command.
    for (const line of text.replace(/\\\n\s*/g, ' ').split('\n').flatMap((each) => each.split(/ && | \| |\|$|; /))) {
      const words = line.trim().split(/\s+/)
      const command = words.indexOf('compose')
      if (command > 0 && words[command - 1] === 'docker') checkCompose(where, words.slice(command + 1))
      const script = /^\.\/(\S+\.sh)(.*)$/.exec(line.trim())
      if (script) {
        const file = `deploy/${script[1] ?? ''}`
        if (!existsSync(join(root, file))) report(where, `The script ${file} doesn't exist.`)
        else {
          for (const option of (script[2] ?? '').match(/ --?[a-z][\w-]*/g) ?? []) if (!read(file).includes(option.trim())) report(where, `${file} has no option${option}.`)
          const service = (script[2] ?? '').trim().split(/\s+/)[1]
          if (service && !services.has(service)) report(where, `${file} gets the service ${service}, and no Compose file has it.`)
        }
      }
      for (const [, path = ''] of line.matchAll(/(?:\$api|:8480\/api\/v1)(\/[^\s"'|]*)/g)) {
        for (const segment of path.split('/')) if (segment && !segment.startsWith('$') && !routes.has(segment)) report(where, `The API has no path ${path}: no route has "${segment}".`)
      }
    }
  }
  for (const { where, text } of [...inline, ...blocks]) {
    for (const [, prefix = '', name = ''] of text.matchAll(/(?:^|[\s`:=(])((?:deploy|tools|proxies)\/)([\w./-]+)/g)) {
      const path = `${prefix === 'proxies/' ? 'deploy/proxies/' : prefix}${name}`
      if (path !== 'deploy/.env' && !existsSync(join(root, path))) report(where, `The file ${path} doesn't exist.`)
    }
    for (const [, name = ''] of text.matchAll(/(?:^|[\s:=])((?:compose[\w.]*|metrics|home)\.yaml)/g)) {
      if (!existsSync(join(root, 'deploy', name)) && !own.has(name)) report(where, `The file deploy/${name} doesn't exist.`)
    }
    for (const [, port = ''] of text.matchAll(/(?:localhost|127\.0\.0\.1|library\.example|observability|art-library-\w+):(\d{2,5})\b/g)) {
      // 8490 is the example of another port, and 4318 is the standard port of a collector.
      if (!['8490', '4318'].includes(port) && !new RegExp(`\\b${port}\\b`).test(setup)) report(where, `No file of the deployment has the port ${port}.`)
    }
  }
  // An inline command such as `docker compose down`
  for (const { where, text } of inline) if (text.startsWith('docker compose ')) checkCompose(where, text.split(/\s+/).slice(2))

  function checkCompose(where: string, words: string[]) {
    const rest = [...words]
    while (rest[0]?.startsWith('-')) {
      const option = rest.shift()
      if (option !== '--profile') report(where, `The guides use only --profile before a command of Compose, and not ${option ?? ''}.`)
      const profile = rest.shift() ?? ''
      if (!profiles.has(profile)) report(where, `No Compose file has the profile ${profile}.`)
    }
    const action = rest.shift() ?? ''
    const known = ['up', 'down', 'ps', 'logs', 'exec', 'run', 'stop', 'restart', 'build', 'cp']
    if (!known.includes(action)) return report(where, `The check doesn't know "docker compose ${action}". Add it to check.ts.`)
    const withValue = new Set(['--tail', '--user', '--volume', '--format', '--rmi'])
    for (let at = 0; at < rest.length; at++) {
      const word = rest[at] ?? ''
      if (withValue.has(word)) at++
      else if (word.startsWith('-')) continue
      else {
        const name = action === 'cp' ? word.split(':')[0] ?? '' : word
        if (!services.has(name)) report(where, `No Compose file has the service ${name}, in "docker compose ${words.join(' ')}".`)
        // The words after the service belong to the program in the container.
        if (['exec', 'run', 'cp'].includes(action)) break
      }
    }
  }
}

/** The sources below a directory, without the files that a build made: the CI doesn't have them. */
function kotlin(directory: string): string[] {
  return readdirSync(join(root, directory), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && /\.(kt|conf|yaml)$/.test(entry.name) && !/\/(?:build|node_modules)(?:\/|$)/.test(entry.parentPath))
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'))
}

/** The settings of the guides and the ones of the Compose files are the same, with the same defaults. */
function checkSettings() {
  const { blocks, inline } = deployerCode()
  const defaults = new Map<string, Set<string>>()
  for (const { text } of composeFiles()) {
    for (const [, name = '', value] of text.matchAll(/\$\{([A-Z][A-Z0-9_]+)(?::-([^${}]*))?/g)) {
      const known = defaults.get(name) ?? new Set()
      if (value) known.add(value)
      defaults.set(name, known)
    }
  }
  // Compose reads this one itself.
  defaults.set('COMPOSE_FILE', new Set())
  const table = new Map<string, string>()
  for (const token of pages.find(({ path }) => path === 'run/settings')?.tokens ?? []) {
    if (token.type !== 'table') continue
    for (const [name, value] of (token as Tokens.Table).rows) if (name && value) table.set(plain(name.tokens), value.text)
  }
  for (const [name, values] of defaults) {
    const written = table.get(name)
    if (written === undefined) report('run/settings', `The setting ${name} of the Compose files is missing.`)
    // A file in the volume of the proxy isn't a default that the reader can use.
    else for (const value of values) if (value !== 'proxy-data' && !written.includes(`\`${value}\``)) report('run/settings', `The default of ${name} is ${value}, and the page says: ${written}`)
  }
  for (const name of table.keys()) if (!defaults.has(name)) report('run/settings', `No Compose file has the setting ${name}.`)

  const code = new Set([...kotlin('services'), ...kotlin('shared')].flatMap((text) => text.match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g) ?? []))
  // The chain of the firewall of Docker, and words that the reader replaces
  const other = new Set(['THE_CODE'])
  for (const { where, language, text } of [...inline, ...blocks]) {
    for (const name of text.match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g) ?? []) if (!defaults.has(name) && !code.has(name) && !other.has(name)) report(where, `The setting or the result ${name} doesn't exist.`)
    if (language === 'ini') for (const [, name = ''] of text.matchAll(/^([A-Z0-9_]+)=/gm)) if (!defaults.has(name)) report(where, `No Compose file has the setting ${name}.`)
  }
}

/** The part for readers explains each object of the tables with the world objects, and no object that isn't there. */
function checkObjects() {
  const objects = new Set<string>()
  // The section "Friends" has a table of the same kind.
  for (const token of marked.lexer(read('docs/product.md'))) {
    if (token.type !== 'table') continue
    const { header, rows } = token as Tokens.Table
    if (header.slice(0, 2).map(({ text }) => text).join() !== 'Function,Object') continue
    for (const row of rows) objects.add(plain(row[1]?.tokens))
  }
  if (objects.size < 10) report('docs/product.md', 'The check doesn\'t find the table "World objects".')
  const marks = new Map(pages.filter(({ part }) => part?.id === 'use').flatMap(({ path, headings }) => headings.flatMap((heading) => heading.objects.map((name) => [name, path] as const))))
  const left = new Set(Object.keys(exceptions))
  for (const name of objects) {
    if (left.has(name) && marks.has(name)) report('site/objects.json', `"${name}" has a section, so it is no exception.`)
    if (!left.has(name) && !marks.has(name)) report('docs/product.md', `No section of the part for readers explains the object "${name}". Mark the section with {objects: ${name}}.`)
  }
  for (const [name, path] of marks) if (!objects.has(name)) report(path, `The table "World objects" has no object "${name}".`)
  for (const name of left) if (!objects.has(name)) report('site/objects.json', `The table "World objects" has no object "${name}".`)
  console.log(`${String(marks.size)} of ${String(objects.size)} objects have a section, ${String(left.size)} are exceptions.`)
}

/**
 * Each group of texts of the app has a section, so a new object in the room can't come without a look at the site. What no reader can use has its
 * section on the page `next`:
 * - `planned`: the app has no text for it. The first text fails the check.
 * - `builtButNotReachable`: the app has the texts, but only for a room that no reader can open. See `checkClosedRooms`.
 */
function checkTopics() {
  const { documented, builtButNotReachable, planned, ignored }: Record<'documented' | 'builtButNotReachable' | 'planned' | 'ignored', Record<string, string>> = topics
  const messages = Object.keys(JSON.parse(read('shared/messages/en-US.json')) as Record<string, string>)
  const isIn = (key: string, group: string) => key === group || key.startsWith(`${group}.`)
  const sections = new Set(pages.flatMap(({ path, headings }) => headings.map(({ id }) => `${path}#${id}`)))
  for (const [group, section] of Object.entries({ ...documented, ...builtButNotReachable, ...planned })) if (!sections.has(section)) report('site/topics.json', `"${group}" names the section ${section}, and no page has it.`)
  for (const [group, section] of Object.entries({ ...builtButNotReachable, ...planned })) if (!section.startsWith('next#')) report('site/topics.json', `No reader can use "${group}" yet, so its section must be on the page next, not ${section}.`)
  for (const group of Object.keys({ ...documented, ...builtButNotReachable, ...ignored })) if (!messages.some((key) => isIn(key, group))) report('site/topics.json', `The app has no text "${group}" any more. Remove the line, and check its section.`)
  for (const [group, section] of Object.entries(planned)) {
    if (messages.some((key) => isIn(key, group))) report('site/topics.json', `The app has texts "${group}" now. Can a reader use the object? Then describe it, change ${section}, and move the line to "documented". Otherwise move the line to "builtButNotReachable".`)
  }
  const known = Object.keys({ ...documented, ...builtButNotReachable, ...planned, ...ignored })
  const unknown = new Set(messages.filter((key) => !known.some((group) => isIn(key, group))).map((key) => key.split('.').slice(0, 2).join('.')))
  for (const group of unknown) report('site/topics.json', `The app has new texts "${group}". Can a reader use the object? Then describe it, remove it from content/next.md, and add a line to "documented". Otherwise add a line to "builtButNotReachable".`)
  if (Object.keys(builtButNotReachable).length > 0) checkClosedRooms()
}

/**
 * Only the view model of the wings opens a room, and the web app only reads its state. When a file takes the view model itself, a reader can perhaps
 * open a second room.
 */
function checkClosedRooms() {
  const files = readdirSync(join(root, 'web/src'), { recursive: true, encoding: 'utf8' }).filter((name) => /(?<!\.test)\.tsx?$/.test(name))
  const users = files.filter((name) => read(`web/src/${name}`).includes('createWingsViewModel')).map((name) => name.replaceAll('\\', '/'))
  const readsOnly = users.length === 1 && read(`web/src/${users[0] ?? ''}`).includes('const [wings] = useViewModel(createWings)')
  if (!readsOnly) report('site/topics.json', `The web app uses the view model of the wings in a new way (${users.join(', ') || 'no file has it'}). Can a reader open a second room now? Then describe the groups of "builtButNotReachable". Otherwise change checkClosedRooms in site/scripts/check.ts.`)
}

function checkColors() {
  let lowest = Infinity
  for (const [theme, palette] of Object.entries({ light, dark })) {
    for (const [front, back, least] of PAIRS) {
      const found = contrast(palette[front], palette[back])
      if (front === 'ink') lowest = Math.min(lowest, found)
      if (found < least) report(`The ${theme} theme`, `${front} on ${back} has the contrast ${found.toFixed(2)}. It needs ${String(least)}.`)
    }
  }
  // A color outside of the palette has no check of its contrast.
  for (const color of readFileSync(join(site, 'styles/site.css'), 'utf8').match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\([^)]*\)/gi) ?? []) report('site/styles/site.css', `The color ${color} isn't in the palette.`)
  console.log(`${String(PAIRS.length * 2)} pairs of colors. The lowest contrast of the text is ${lowest.toFixed(1)}.`)
}

/** Everybody can read the site. So it has no name of a person, no path of a computer, and nothing of the internal work. */
function checkPrivacy() {
  const rules: [RegExp, string][] = [
    [/\b(?:P|T|Q|D-[A-Z]+|D)-\d+\b/g, 'a number of the internal work'],
    [/\/(?:Users|home)\/\w+/g, 'a path of a computer'],
    [/\.claude\b|docs\/(?:questions|DECISIONS|tech-debt|roadmap|product)\b/g, 'an internal document'],
    [/[\w.+-]+@(?!library\.example\b|example\.org\b)[\w-]+\.[\w.-]+/g, 'an address of a person'],
    [/\b(?!(?:127|10|0|255)\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, 'a public address'],
  ]
  for (const { path } of pages) {
    const text = readFileSync(join(site, 'content', `${path}.md`), 'utf8')
    for (const [rule, what] of rules) for (const [found] of text.matchAll(rule)) report(path, `"${found}" is ${what}.`)
    if (repository.includes('OWNER')) for (const [found] of text.matchAll(/https?:\/\/(?:www\.)?github\.com\/\S+/g)) report(path, `Write {{repository}} in place of ${found}.`)
  }
}
