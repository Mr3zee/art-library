import { createReadStream, existsSync, statSync, watch } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { build } from './build.ts'
import { output, site } from './pages.ts'

/** Shows the site on this computer, below the same kind of address as GitHub Pages: `pnpm dev`, or `PORT=5433 pnpm dev`. */
const port = Number(process.env['PORT'] ?? 5180)
const BASE = '/art-library/'
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' }
process.env['SITE_BASE'] = BASE

const rebuild = () => {
  try {
    build()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
  }
}
rebuild()
let timer: NodeJS.Timeout | undefined
for (const folder of ['content', 'styles', 'client', 'images']) {
  watch(join(site, folder), { recursive: true }, () => {
    clearTimeout(timer)
    timer = setTimeout(rebuild, 100)
  })
}

createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
  if (path === '/') {
    response.writeHead(302, { location: BASE }).end()
    return
  }
  let file = join(output, normalize(path.startsWith(BASE) ? path.slice(BASE.length) : 'nowhere'))
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
  const isThere = file.startsWith(output) && existsSync(file)
  if (!isThere) file = join(output, '404.html')
  response.writeHead(isThere ? 200 : 404, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(response)
}).listen(port, '127.0.0.1', () => { console.log(`http://127.0.0.1:${String(port)}${BASE}. A change of a page builds the site again. A change of a script needs a new start.`) })
