import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { builtApp } from './builtApp.ts'

const web = fileURLToPath(new URL('..', import.meta.url))
const START_MS = 30_000
/** `localhost` can be the IPv6 address for the server and the IPv4 address for a client. */
export const HOST = '127.0.0.1'

export const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, HOST, () => {
      const { port } = server.address() as AddressInfo
      server.close(() => { resolve(port) })
    })
  })

const isUp = (url: string) => fetch(url).then(({ ok }) => ok, () => false)

/** Serves the app with demo data. All parts of a run use the same server. The built app never changes, so other runs can serve it too. */
export async function serveRoom(): Promise<{ url: string; stop: () => void }> {
  const app = builtApp()
  const port = Number(process.env['SCALE_PORT'] ?? (await freePort()))
  const url = `http://${HOST}:${String(port)}`
  const server: ChildProcess = spawn(process.execPath, [`${web}node_modules/vite/bin/vite.js`, 'preview', '--outDir', app, '--host', HOST, '--port', String(port), '--strictPort', '--bypass-lock', '--logLevel', 'error'], { cwd: web, stdio: ['ignore', 'inherit', 'inherit'] })
  const stop = () => { server.kill() }
  process.once('exit', stop)
  const start = performance.now()
  while (!(await isUp(url))) {
    if (server.exitCode !== null || performance.now() - start > START_MS) {
      stop()
      throw new Error('The server of the built app doesn\'t start.')
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return { url, stop }
}
