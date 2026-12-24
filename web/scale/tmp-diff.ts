import { firefox } from '@playwright/test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
const [, , a = '', b = ''] = process.argv; const f = await firefox.launch(); const p = await f.newPage()
for (const n of readdirSync(a)) { if (!existsSync(`${b}/${n}`)) { console.log(n, 'missing'); continue }
  const [x, y] = [a, b].map((d) => 'data:image/png;base64,' + readFileSync(`${d}/${n}`).toString('base64'))
  console.log(n.padEnd(16), await p.evaluate(async ([x, y]) => {
    const read = async (u: string) => { const i = new Image(); i.src = u; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext('2d')!; c.drawImage(i, 0, 0); return c.getImageData(0, 0, i.width, i.height) }
    const [A, B] = [await read(x!), await read(y!)]; let changed = 0, over3 = 0, over16 = 0, max = 0; const box = [1e9, 1e9, 0, 0]; const cells = new Map<string, number>()
    for (let i = 0; i < A.data.length; i += 4) { const d = Math.max(...[0, 1, 2].map((k) => Math.abs(A.data[i + k]! - B.data[i + k]!))); if (d) changed++; if (d > 16) over16++; if (d > max) max = d; if (d > 3) { over3++; const q = i / 4, X = q % A.width, Y = Math.floor(q / A.width); box[0] = Math.min(box[0]!, X); box[1] = Math.min(box[1]!, Y); box[2] = Math.max(box[2]!, X); box[3] = Math.max(box[3]!, Y); const k = `${Math.floor(X / 100) * 100},${Math.floor(Y / 100) * 100}`; cells.set(k, (cells.get(k) ?? 0) + 1) } }
    return `changed ${changed} >3 ${over3} >16 ${over16} max ${max} box ${box} cells ${[...cells].sort((a, b) => b[1] - a[1]).slice(0, 6).map((c) => c.join(':')).join(' ')}`
  }, [x, y]))
}
await f.close()
