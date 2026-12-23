import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createServer, type AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { findPackageProblem } from './kotlinPackage.ts'

const web = fileURLToPath(new URL('..', import.meta.url))
const vite = `${web}node_modules/.bin/vite`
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

/** Builds the app with demo data one time and serves it. All parts of a run use the same server. */
export async function serveRoom(): Promise<{ url: string; stop: () => void }> {
  const problem = findPackageProblem()
  if (problem) throw new Error(problem)
  const app = 'node_modules/.scale/app'
  const build = spawnSync(vite, ['build', '--outDir', app, '--emptyOutDir', '--logLevel', 'error'], { cwd: web, env: { ...process.env, VITE_GATEWAY: 'demo' }, stdio: 'inherit' })
  if (build.status !== 0) throw new Error('The build of the app failed.')
  const port = Number(process.env['SCALE_PORT'] ?? (await freePort()))
  const url = `http://${HOST}:${String(port)}`
  const server: ChildProcess = spawn(process.execPath, [`${web}node_modules/vite/bin/vite.js`, 'preview', '--outDir', app, '--host', HOST, '--port', String(port), '--strictPort', '--logLevel', 'error'], { cwd: web, stdio: ['ignore', 'inherit', 'inherit'] })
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
