/* global document */
// Sketch code, not product code. A white painted wall in six surfaces, five cool palettes, and four pale floors. All sizes are millimeters.
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, PlaneGeometry, RGBAFormat, RepeatWrapping, SRGBColorSpace } from 'three'
import { hash } from '../src/design/noise.ts'
import { Group } from './kit3.js'

const N = 1024
const smooth = (t) => t * t * (3 - 2 * t)
/** Soft noise that repeats after the tile. `cells` is the number of its waves on each side. */
const field = (cells, seed, cellsY = cells) => { const g = Float32Array.from({ length: cells * cellsY }, (_, i) => hash(i % cells, Math.floor(i / cells), seed)); return (u, v) => { const a = (((u % 1) + 1) % 1) * cells; const b = (((v % 1) + 1) % 1) * cellsY; const [i, j] = [Math.floor(a) % cells, Math.floor(b) % cellsY]; const [s, t] = [smooth(a - Math.floor(a)), smooth(b - Math.floor(b))]; const [p, q] = [(i + 1) % cells, (j + 1) % cellsY]; return (g[j * cells + i] * (1 - s) + g[j * cells + p] * s) * (1 - t) + (g[q * cells + i] * (1 - s) + g[q * cells + p] * s) * t } }
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
/** Each surface gives the height in millimeters and the lightness of the paint at a place of its tile. */
const MAKE = {
  smooth: { tile: [1000, 1000], make: () => { const a = field(240, 1); const b = field(5, 2); return (u, v) => [0.05 * a(u, v) + 0.25 * b(u, v), 1] } },
  roller: { tile: [900, 900], make: () => { const a = field(210, 3); const b = field(120, 4); const lane = field(5, 5, 2); const c = field(40, 15); return (u, v) => { const s = smooth(clamp(a(u, v) * 0.62 + b(u, v) * 0.5 - 0.12)); return [0.62 * s + 0.2 * c(u, v), 0.975 + 0.035 * lane(u, v)] } } },
  limewash: { tile: [1500, 1500], make: () => { const c = field(4, 6); const d = field(9, 7); const up = field(300, 8, 22); const side = field(22, 9, 300); const m = field(7, 10); return (u, v) => { const k = smooth(clamp((m(u + 0.03 * d(u, v), v) - 0.35) * 3)); const s = up(u + 0.012 * d(u, v), v) * k + side(u, v + 0.012 * d(v, u)) * (1 - k); return [0.12 * s, 0.86 + 0.12 * smooth(c(u + 0.05 * d(u, v), v)) + 0.05 * d(u, v) + 0.045 * (s - 0.5)] } } },
  plaster: { tile: [1300, 1300], make: () => { const a = field(7, 11); const b = field(17, 12); const e = field(200, 13); const cut = field(6, 14, 9); return (u, v) => { const q = cut(u + 0.06 * b(u, v), v + 0.05 * a(u, v)); const ridge = Math.exp(-(((q - 0.52) / 0.014) ** 2)); return [2.6 * a(u, v) + 1.5 * b(u, v) + 0.42 * ridge + 0.05 * e(u, v), 0.985 + 0.02 * b(u, v)] } } },
  panel: { tile: [950, 950], make: () => { const grain = field(190, 16, 5); return (u, v) => { const x = (((u * 10) % 1) + 1) % 1; const e = Math.min(x, 1 - x) * 95; const g = clamp(1 - e / 3.6); return [-3.2 * smooth(g) + 0.1 * grain(u, v), 1 - 0.34 * smooth(clamp(1 - e / 1.7))] } } },
  brick: { tile: [1040, 1050], make: () => { const a = field(130, 17); const b = field(44, 18); const w = field(28, 19); return (u, v) => { const row = Math.floor(v * 14 + 1e-6); const x = ((((u * 4 + (row % 2) / 2) % 1) + 1) % 1) * 260 + 1.6 * (w(u, v) - 0.5); const y = (v * 14 - row) * 75 + 1.6 * (w(v, u) - 0.5); const e = Math.min(x, 260 - x, y, 75 - y); const k = smooth(clamp((e - 3.4) / 5)); const no = row * 9 + Math.floor(u * 4 + (row % 2) / 2) % 4; return [4.4 * k + 1.1 * k * hash(no, 2, 8) + 0.6 * b(u, v) + 0.35 * a(u, v), 0.93 + 0.07 * k] } } },
}
export const SURFACES = {
  smooth: ['1  Smooth matte paint', 'An even wall. Only the light changes on it.'], roller: ['2  Roller paint', 'Small, soft bumps of a lamb-wool roller.'], limewash: ['3  Brushed limewash', 'Soft clouds and crossed strokes of a wide brush.'],
  plaster: ['4  Painted plaster', 'A gentle wave and a few marks of the trowel.'], panel: ['5  Painted wood paneling', 'Upright boards of 95 mm with tongue and groove.'], brick: ['6  Painted brick', 'Bricks below two thick coats of white.'],
}
const kept = {}
/** The maps of a surface: a normal map from its heights, and the lightness of its paint. */
function maps(kind) {
  if (kept[kind]) return kept[kind]
  const { tile, make } = MAKE[kind]; const at = make(); const h = new Float32Array(N * N); const l = new Float32Array(N * N)
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const [a, b] = at((i + 0.5) / N, (j + 0.5) / N); h[j * N + i] = a; l[j * N + i] = b }
  const n = new Uint8Array(N * N * 4); const c = new Uint8Array(N * N * 4); const [mx, my] = [(2 * tile[0]) / N, (2 * tile[1]) / N]
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = j * N + i; const dx = (h[j * N + ((i + 1) % N)] - h[j * N + ((i + N - 1) % N)]) / mx; const dy = (h[((j + 1) % N) * N + i] - h[((j + N - 1) % N) * N + i]) / my; const s = 1 / Math.hypot(dx, dy, 1); n.set([127.5 - dx * s * 127.5, 127.5 - dy * s * 127.5, 127.5 + s * 127.5, 255], q * 4); const v = clamp(l[q]) ** (1 / 2.2) * 255; c.set([v, v, v, 255], q * 4) }
  const tex = (d) => { const t = new DataTexture(d, N, N, RGBAFormat); t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 16; t.needsUpdate = true; return t }
  const color = tex(c); color.colorSpace = SRGBColorSpace; return (kept[kind] = { normal: tex(n), color, tile })
}
/** A plane in millimeters. Its picture starts at the origin of the room, so two parts beside each other fit. */
export function sheetOf(x0, x1, y0, y1, z, m, tile) { const g = new PlaneGeometry(x1 - x0, y1 - y0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) g.attributes.uv.setXY(i, (p.getX(i) + (x0 + x1) / 2) / tile[0], (p.getY(i) + (y0 + y1) / 2) / tile[1]); const o = new Mesh(g, m); o.position.set((x0 + x1) / 2, (y0 + y1) / 2, z); o.receiveShadow = true; return o }
export const paintOf = (kind, color) => { const q = maps(kind); const m = new MeshStandardMaterial({ color, map: q.color, normalMap: q.normal, roughness: kind === 'smooth' ? 0.8 : 0.9 }); m.normalScale.setScalar({ roller: 1.7, limewash: 2.4, plaster: 1.7 }[kind] ?? 1); return m }

/** The floors. Boards of 140 mm, or one sheet of linoleum. */
export const FLOORS = {
  ash: { name: 'pale ash boards', base: [199, 201, 200], grain: 13, gap: 0.62 }, birch: { name: 'pale birch boards', base: [208, 209, 206], grain: 8, gap: 0.7 }, pine: { name: 'white-soaped pine', base: [219, 221, 221], grain: 15, gap: 0.6, knots: true }, lino: { name: 'gray linoleum', base: [150, 157, 162], grain: 5 },
}
export function floor5(kind, x0, x1, y, z0, z1) {
  const f = FLOORS[kind]; const [W, D] = [2400, 1120]; const c = document.createElement('canvas'); c.width = 2400; c.height = 1120; const x = c.getContext('2d'); const rgb = (k) => `rgb(${f.base.map((v) => Math.round(v * k)).join(',')})`; x.fillStyle = rgb(1); x.fillRect(0, 0, W, D)
  if (kind === 'lino') for (let i = 0; i < 9000; i++) { x.fillStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(20,30,40,.05)'; x.beginPath(); x.ellipse(hash(i, 1, 4) * W, hash(i, 2, 4) * D, 4 + 26 * hash(i, 3, 4), 1 + 4 * hash(i, 4, 4), hash(i, 5, 4) * 3, 0, 7); x.fill() }
  else for (let r = 0; r < 8; r++) { let a = -1400 * hash(r, 7, 7); let n = 0; while (a < W) { const len = 1300 + 700 * hash(r, n, 9); x.save(); x.beginPath(); x.rect(a, r * 140, len, 140); x.clip(); x.fillStyle = rgb(0.955 + 0.075 * hash(r, n, 3)); x.fillRect(a, r * 140, len, 140)
    for (let i = 0; i < 46; i++) { const b = r * 140 + 140 * hash(i, r * 7 + n, 2); x.strokeStyle = `rgba(88,92,94,${(f.grain / 100) * hash(i, r + n, 6)})`; x.lineWidth = 0.6 + 2 * hash(i, n, 5); x.beginPath(); x.moveTo(a, b); x.bezierCurveTo(a + len * 0.3, b + 14 * (hash(i, r, 1) - 0.5), a + len * 0.6, b + 26 * (hash(i, n, 1) - 0.5), a + len, b + 10 * (hash(i, 3, r) - 0.5)); x.stroke() }
    if (f.knots) for (let i = 0; i < 3; i++) { x.fillStyle = 'rgba(112,112,110,.4)'; x.beginPath(); x.ellipse(a + len * hash(i, r, n + 1), r * 140 + 30 + 80 * hash(i, n, r), 9, 5, 0, 0, 7); x.fill() } x.fillStyle = `rgba(40,36,34,${f.gap})`; x.fillRect(a, r * 140, len, 1.6); x.fillRect(a, r * 140, 1.6, 140); x.restore(); a += len; n++ } }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 16; const o = sheetOf(x0, x1, -z1, -z0, 0, new MeshStandardMaterial({ map: t, roughness: kind === 'lino' ? 0.45 : 0.62 }), [W, D]); const g = new Group(); g.add(o); g.rotation.x = -Math.PI / 2; g.position.y = y; return g
}
/** The palettes: fields of the wall from the floor up, a line, the skirting board, and the floor. */
export const PALETTES5 = {
  white: { name: 'A  Cool white', line: 'One white for the wall, the skirting board, and the rails. Floor: pale ash boards.', fields: [['#eceff1', 0, 2400]], skirt: '#f2f4f5', floor: 'ash' },
  dado: { name: 'B  White with a gray line', line: 'White, and one painted line of cold gray, 900 mm above the floor. Floor: gray linoleum.', fields: [['#eceff1', 0, 2400]], stripe: ['#8f9ba4', 885, 26], skirt: '#8f9ba4', floor: 'lino' },
  ice: { name: 'C  Ice blue-gray', line: 'One pale blue-gray, white skirting board. Floor: white-soaped pine.', fields: [['#c3d0d9', 0, 2400]], skirt: '#f2f4f5', floor: 'pine' },
  sage: { name: 'D  Pale sage gray', line: 'A gray with a little cold green, white skirting board. Floor: pale birch boards.', fields: [['#c4cec8', 0, 2400]], skirt: '#f2f4f5', floor: 'birch' },
  third: { name: 'E  Pale blue lower third', line: 'White above, pale blue up to 800 mm. Floor: pale ash boards.', fields: [['#a9c0d0', 0, 800], ['#eceff1', 800, 2400]], skirt: '#f2f4f5', floor: 'ash' },
}
