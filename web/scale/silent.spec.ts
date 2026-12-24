import { expect, type BrowserContext } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { prepare, test } from './silent.ts'

/** Asks a server for a picture, a text, and a socket. This computer has the server, but its address is none of the permitted ones. */
async function askOutside(context: BrowserContext, home: string) {
  const asked: string[] = []
  const server = createServer(({ url }, response) => {
    asked.push(url ?? '')
    response.setHeader('Access-Control-Allow-Origin', '*').end('text')
  })
  server.on('upgrade', ({ url }, socket) => {
    asked.push(url ?? '')
    socket.destroy()
  })
  await new Promise<void>((resolve) => server.listen(0, '::1', resolve))
  try {
    const page = await context.newPage()
    await page.goto(home)
    const host = `[::1]:${String((server.address() as AddressInfo).port)}`
    const isText = await page.evaluate(async (host) => {
      const picture = new Image()
      const socket = new WebSocket(`ws://${host}/socket`)
      const ends = [new Promise((resolve) => { picture.onload = picture.onerror = resolve }), new Promise((resolve) => { socket.onclose = resolve })]
      picture.src = `http://${host}/picture`
      const isText = await fetch(`http://${host}/text`).then(() => true, () => false)
      await Promise.all(ends)
      return isText
    }, host)
    // A browser can send one request of the page two times, for example after a closed connection. Only the addresses count here.
    return { asked: [...new Set(asked)].sort(), isText }
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

test('a page gets nothing from another host', async ({ context, baseURL }) => {
  expect(await askOutside(context, baseURL ?? '')).toEqual({ asked: [], isText: false })
})

test('a page of a script gets nothing from another host, except when the script asks for it', async ({ browser, baseURL }) => {
  for (const [options, expected] of [
    [undefined, { asked: [], isText: false }],
    [{ allowOtherHosts: true }, { asked: ['/picture', '/socket', '/text'], isText: true }],
  ] as const) {
    const context = await prepare(await browser.newContext(), options)
    expect(await askOutside(context, baseURL ?? '')).toEqual(expected)
    await context.close()
  }
})
