// Sketch code, not product code. The materials and the shapes of the items.
import { BoxGeometry, BufferAttribute, CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, TorusGeometry } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { tokens } from '../src/design/design.ts'
import { hash } from '../src/design/noise.ts'
import * as P from './paint.js'

/** `bare`: the items are for the wishlist, so they have no ribbon and no rating. */
export const S = { surfaces: null, k: 7, bare: false, front: 0 }
const F = P.F

export function texture(c) {
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 16; return t
}
/** A material with the relief and the pulp of a surface of the room, in millimeters, and with the shadow of the shelf. */
export function matter({ map, color = '#ffffff', surface = 'paper', rough = 0.86, metal = 0, relief = 1, shelf = true, double = false, sheen = 0, own = false, coat = 0, opacity = 1 }) {
  const s = S.surfaces[surface]; const front = (S.front - 12).toFixed(1)
  const Kind = sheen || coat ? MeshPhysicalMaterial : MeshStandardMaterial
  const m = new Kind({ map: map ?? null, color, roughness: rough, metalness: metal, normalMap: s.normal, ...(sheen ? { sheen, sheenRoughness: 0.5, sheenColor: new Color(color).lerp(new Color('#ffffff'), 0.4) } : {}), ...(coat ? { clearcoat: coat, clearcoatRoughness: 0.16 } : {}), ...(opacity < 1 ? { transparent: true, opacity } : {}), ...(double ? { side: DoubleSide } : {}) })
  m.normalScale.set(relief, relief)
  if (own) m.defines = { ...m.defines, OWN_LIGHT: '' }
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: s.detail }; shader.uniforms.uTile = { value: [s.tile.width, s.tile.height] }
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 mm; uniform vec2 uTile; varying vec2 vMm; varying float vDeep;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMm = mm / uTile + modelMatrix[3].xy * 0.0137; vNormalMapUv = vMm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeep = (modelMatrix * vec4(position, 1.0)).z;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uDetail; varying vec2 vMm; varying float vDeep;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nvec4 detail = texture2D(uDetail, vMm); diffuseColor.rgb *= 0.5 + detail.r;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = min(1.0, roughness * (0.35 + 0.65 * detail.g));')
    if (shelf) shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', `
      float deep = max(0.0, ${front} - vDeep); float shade = mix(0.17, 1.0, exp(-deep / 70.0));
      reflectedLight.indirectDiffuse *= shade; reflectedLight.indirectSpecular *= shade; reflectedLight.directDiffuse *= mix(0.2, 1.0, exp(-deep / 80.0));`)
  }
  m.customProgramCacheKey = () => `item${shelf}${sheen > 0}${own}${coat > 0}${front}`
  return m
}
/** Adds the millimeters of each face, and moves the origin to the lower left front corner. */
export function measured(g, move) {
  const p = g.attributes.position; const n = g.attributes.normal; const mm = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))]
    const [a, b] = z >= x && z >= y ? [p.getX(i), p.getY(i)] : x >= y ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getZ(i)]
    mm[i * 2] = a; mm[i * 2 + 1] = b
  }
  g.setAttribute('mm', new BufferAttribute(mm, 2))
  if (move) g.translate(...move)
  return g
}
export function cast(mesh) { mesh.castShadow = mesh.receiveShadow = true; return mesh }
export function mesh(g, m, at) { const x = cast(new Mesh(g, m)); if (at) x.position.set(...at); return x }
/** A box whose origin is its lower left front corner. */
export function solid(w, h, d, m, r = 0.6, seg = 3) { return cast(new Mesh(measured(r > 0 ? new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.05, h / 2.05, d / 2.05)) : new BoxGeometry(w, h, d), [w / 2, h / 2, -d / 2]), m)) }

const STATUS = ['read', 'read', 'read', 'read', 'unread', 'reading', 'postponed', 'dropped']
const TOKENS = { unread: 'not_started', reading: 'in_progress', read: 'finished' }
export const statusColor = (name) => tokens[`color.ribbon.${TOKENS[name] ?? name}`]

/** The ribbon of the status: the same one as on a book. It comes out at the top and falls over the spine. */
export function ribbon(w, h, status, drop = 25) {
  const m = matter({ color: statusColor(status), surface: 'cloth', rough: 0.55, relief: 0.35, double: true, shelf: false })
  const g = new Group(); const width = Math.min(5, w * 0.5)
  const front = mesh(measured(new PlaneGeometry(width, drop, 1, 1)), m, [w * 0.5, h - drop / 2 + 0.5, 0.55]); g.add(front)
  const top = mesh(measured(new PlaneGeometry(width, 14).rotateX(-Math.PI / 2)), m, [w * 0.5, h + 0.5, -6.5]); g.add(top)
  return g
}

/** One item. `spine` and `front` paint in millimeters. */
export function item({ w, h, d, spine, front, back = '#5a4a3a', top = '#d9cba8', surface = 'paper', rough = 0.8, metal = 0, relief = 1, round = 0.7, status, seed = 1, k = S.k, shelf = true, own = false, wearing = 1 }) {
  const g = new Group()
  const face = (paint, a, b, kk = k) => matter({ map: texture(P.canvas(a, b, kk, (x) => { paint(x, a, b); if (wearing) P.wear(x, a, b, seed, wearing) })), surface, rough, metal, relief, shelf, own })
  const plain = (color) => matter({ color, surface, rough, metal, relief, shelf, own })
  const s = face(spine, w, h); const f = front ? face(front, d, h, Math.min(k, 5)) : plain(back)
  const t = plain(top)
  g.add(solid(w, h, d, [f, plain(back), t, t, s, s], round))
  if (status) g.add(ribbon(w, h, status, w < 18 ? 15 : 22))
  g.userData = { w, h, d }
  return g
}
export const statusOf = (seed) => (S.bare ? undefined : STATUS[Math.floor(hash(seed, 61, 3) * STATUS.length)])
export const ratingOf = (seed) => (!S.bare && hash(seed, 62, 3) > 0.3 ? Math.min(10, 5 + Math.floor(hash(seed, 63, 3) * 21) / 4) : 0)

const FILMS = [['The Salt Lantern', 'Ida Morrow', 1961], ['Nine Winters', 'P. Halloran', 1978], ['Harbor of Glass', 'Lena Voss', 1994], ['A Quiet Engine', 'Tomas Reyl', 2011], ['Paper Comet', 'June Okafor', 1986], ['Last Tram to Orrin', 'E. Sandoval', 1953], ['Velvet Meridian', 'Ida Morrow', 1969], ['Low Tide, High Street', 'M. Brandt', 2003], ['The Mapmaker’s Dog', 'Lena Voss', 2017], ['Signal Hill Hotel', 'R. Achterberg', 1974], ['Moth Season', 'Sana Kerr', 2020], ['The Unlit Stair', 'P. Halloran', 1947], ['Copper Rain', 'Tomas Reyl', 1999], ['Two Keys for Marlow', 'E. Sandoval', 1958], ['Orchard Radio', 'June Okafor', 1982], ['Everyone Leaves Varna', 'M. Brandt', 2008], ['The Tin Astronomer', 'Oskar Lind', 1965], ['Greenhouse at Midnight', 'Sana Kerr', 2014], ['Slow Ferry', 'Oskar Lind', 1972], ['The Clock Eaters', 'R. Achterberg', 1991], ['White Gravel', 'Ida Morrow', 1956], ['Sleepwalk County', 'J. Prewitt', 1989], ['An Umbrella for Lisbeth', 'Lena Voss', 2001], ['Night Freight', 'J. Prewitt', 1949], ['The Ninth Rehearsal', 'Tomas Reyl', 2022], ['Marble Dust', 'P. Halloran', 1981], ['Fox at the Window', 'Sana Kerr', 2018], ['Seven Bridges Down', 'E. Sandoval', 1967], ['Ash and Tangerine', 'June Okafor', 1996], ['Lighthouse Rules', 'M. Brandt', 1984], ['The Borrowed Sea', 'Oskar Lind', 1977], ['Dust Motel', 'J. Prewitt', 1993], ['Kites over Belgard', 'Ida Morrow', 1964], ['The Plaster King', 'R. Achterberg', 1976], ['Room for a Piano', 'Lena Voss', 2006], ['Wolves of Tenby Street', 'J. Prewitt', 1987], ['Sugar and Diesel', 'Tomas Reyl', 2013], ['The Third Umbrella', 'E. Sandoval', 1951], ['Snow on the Antenna', 'Oskar Lind', 1970], ['Good Night, Pharmacist', 'June Okafor', 1998], ['Tide Clerk', 'M. Brandt', 2010], ['The Apricot Trial', 'P. Halloran', 1960], ['Eleven Lanterns', 'Sana Kerr', 2021], ['Dry Dock', 'J. Prewitt', 1955], ['Mister Halfpenny', 'R. Achterberg', 1983], ['The Glove Factory', 'Lena Voss', 1997], ['Sundial', 'Oskar Lind', 1968], ['Farewell to Platform Six', 'E. Sandoval', 1946], ['A Map of Sparrows', 'Sana Kerr', 2016], ['Thunder Bakery', 'June Okafor', 1990], ['Quarry Song', 'P. Halloran', 1973], ['The Long Corridor', 'M. Brandt', 2005], ['Violet Hour Garage', 'Tomas Reyl', 2002], ['Bishop to Seven', 'Ida Morrow', 1959], ['Red Kettle', 'R. Achterberg', 1985], ['The Swimming Lesson', 'Lena Voss', 2012], ['North of Pemberly', 'J. Prewitt', 1962], ['Cathedral of Rust', 'Oskar Lind', 1995], ['Little Hurricane', 'Sana Kerr', 2019]]
const GAMES = [['Castle Ferrow', 'pc'], ['Star Tenders', 'cart'], ['Mudlark', 'pocket'], ['The Bell Below', 'pc'], ['Orbit Post', 'disc'], ['Hollow Rally', 'cart'], ['Tiny Quarry', 'pocket'], ['Keeper of Tides', 'disc'], ['Glass Dungeon', 'pc'], ['Moss & Iron', 'disc'], ['Night Courier 3', 'cart'], ['Paper Kingdoms', 'pc'], ['Bramble Knight', 'pocket'], ['Salvage Sun', 'disc'], ['Ten Doors Down', 'pc'], ['Comet Garage', 'cart'], ['The Long Portage', 'disc'], ['Wizard Freight', 'pc'], ['Lantern Lake', 'pocket'], ['Rook & Raven', 'cart'], ['Deep Signal', 'pc'], ['Gearwood', 'disc'], ['Sky Allotment', 'pocket'], ['Vault of Reeds', 'cart'], ['Ember Isle', 'disc'], ['Mill Town Manager', 'pc'], ['Frostline 88', 'cart'], ['Hedgerow Post', 'pocket'], ['Thornwick', 'pc'], ['Turbo Harvest', 'cart'], ['Bog Witch', 'disc'], ['Pebble Panic', 'pocket'], ['The Iron Orchard', 'pc'], ['Skyhook Seven', 'cart'], ['Marrow Deep', 'disc'], ['Cloud Plumber', 'pocket'], ['Regent of Dust', 'pc'], ['Ghost Tram', 'disc'], ['Hopscotch Hero', 'cart'], ['Lost Parcel', 'pocket'], ['Citadel Accounts', 'pc'], ['Night Ferry', 'disc'], ['Rocket Pantry', 'cart'], ['Fennel Quest', 'pocket'], ['Underglass', 'pc'], ['Beacon Runner', 'disc'], ['Magma Mail', 'cart'], ['Tin Garden', 'pocket'], ['Saltborn', 'pc'], ['Echo Mines', 'disc'], ['Puddle Racer', 'cart']]
const BOOKS = [['The Glass Orchard', 'Maren Holt'], ['Rivers of Slate', 'A. Demir'], ['Small Hours', 'Kit Lowell'], ['The Ferryman’s Atlas', 'I. Sorel'], ['Winter Arithmetic', 'Nadia Bloom'], ['House of Salt', 'Maren Holt'], ['Letters to a Lamp', 'T. Oyelaran'], ['The Seventh Hedge', 'C. Whitlock'], ['Birch and Bone', 'A. Demir'], ['A History of Fog', 'Kit Lowell'], ['Under the Copper Roof', 'I. Sorel'], ['The Beekeeper’s War', 'Nadia Bloom'], ['Night Grammar', 'T. Oyelaran'], ['Cinder Road', 'C. Whitlock']]
export const SERIES = [['The Weather Station', 5, 3], ['Harrow & Pike', 3, 1], ['Lower Deck Nine', 7, 13], ['The Orchard House', 4, 10], ['Midnight Switchboard', 2, 8], ['Heron Lane', 6, 2], ['Saltmarsh', 3, 5], ['The Understudies', 4, 6]]
export const film = (i) => { const [title, by, year] = FILMS[i % FILMS.length]; const seed = 100 + i; return { title, by, year, seed, pal: Math.floor(hash(seed, 1, 88) * 14), font: P.pick([F.cond, F.geo, F.modern, F.cond, F.old], seed, 9), rating: ratingOf(seed), status: statusOf(seed), art: i % 12 } }
export const game = (i) => { const [title, kind] = GAMES[i % GAMES.length]; const seed = 300 + i; return { title, kind, seed, game: true, year: 1986 + Math.floor(hash(seed, 2, 5) * 38), pal: Math.floor(hash(seed, 1, 88) * 14), font: P.pick([F.cond, F.modern, F.geo, F.cond], seed, 9), rating: ratingOf(seed), status: statusOf(seed), art: [12, 13, 14, 15, 0, 9, 4, 12, 13, 2, 15, 14][i % 12], by: P.pick(['Lanternworks', 'North Quay', 'Bitter Oak', 'Third Attic'], seed, 4) } }

export const lightOn = (c, p) => (P.lum(c) < 0.5 ? p[1] : P.lum(p[1]) < 0.4 ? p[1] : '#241a12')
const seat = (n) => hash(n, 77, 8)

/** Film concept A: a case in printed board, paper, or tin. */
export function filmCase(i, o = {}) {
  const f = film(i); const p = P.PALETTES[f.pal]; const kind = o.kind ?? ['sleeve', 'sleeve', 'digipak', 'steel', 'sleeve', 'digipak'][Math.floor(hash(f.seed, 3, 9) * 6)]
  const h = kind === 'steel' ? 171.5 : kind === 'digipak' ? 188 : hash(f.seed, 8, 2) > 0.4 ? 191 : 172; const w = kind === 'steel' ? 14 : 14.5 + Math.floor(hash(f.seed, 9, 2) * 3) * 1.5
  const base = p[0]; const ink = lightOn(base, p)
  const spine = (x) => {
    P.rect(x, 0, 0, w, h, base)
    const wrap = seat(f.seed) > 0.45
    if (wrap) { x.save(); x.beginPath(); x.rect(0, 0, w, 54); x.clip(); x.translate(-60, 0); P.art(x, 135, h * 0.7, f.seed, p, f.art); x.restore(); P.rect(x, 0, 54, w, 0.7, ink) }
    else if (kind === 'digipak') { P.rect(x, 0, 0, w, 30, p[2]); P.rect(x, 0, 30, w, 0.6, ink) }
    else { P.rect(x, 0, 31, w, 0.35, ink); P.rect(x, 0, h - 30, w, 0.35, ink) }
    const from = wrap ? 59 : 36
    P.down(x, w, from, h - 41, f.title, w * 0.62, f.font, ink)
    P.text(x, String(f.year), w / 2, h - 26.5, 4.1, F.geo, ink, 'center', 600)
    P.sticker(x, w / 2, h - 5, w, f.rating, f.seed)
  }
  const front = (x, a, b) => P.poster(x, a, b, f)
  const look = { sleeve: { rough: 0.82, relief: 1.1, round: 0.9, top: '#cdbd97' }, digipak: { rough: 0.95, relief: 1.8, round: 0.5, top: '#e2d5b4', wearing: 1.8 }, steel: { rough: 0.42, metal: 0.55, relief: 0.8, round: 3.2, top: '#6d6b67', surface: 'brass', wearing: 0.25 } }[kind]
  return Object.assign(item({ w, h, d: 136, spine, front: o.front ? front : undefined, back: base, status: o.ribbon === false ? undefined : f.status, seed: f.seed, ...look, ...o }), { film: f })
}
/** Film concept B: a tape in a card sleeve. */
export function filmTape(i, o = {}) {
  const f = film(i); const p = P.PALETTES[f.pal]; const w = 27; const h = 188; const base = p[0]; const ink = lightOn(base, p)
  const spine = (x) => {
    P.rect(x, 0, 0, w, h, base)
    x.save(); x.beginPath(); x.rect(0, 0, w, 48); x.clip(); x.translate(-38, 0); P.art(x, 103, 130, f.seed, p, f.art); x.restore()
    for (let q = 0; q < 3; q++) P.rect(x, 0, 48 + q * 2.6, w, 1.5, [p[2], p[3], ink][q])
    P.down(x, w, 62, h - 38, f.title, 13, f.font, ink, { max: 2 })
    P.text(x, String(f.year), w / 2, h - 27, 5.5, F.cond, ink, 'center'); P.sticker(x, w / 2, h - 5, w, f.rating, f.seed)
  }
  return Object.assign(item({ w, h, d: 103, spine, front: o.front ? (x, a, b) => P.poster(x, a, b, f) : undefined, back: base, top: '#c9b88f', rough: 0.9, relief: 1.7, round: 0.8, status: f.status, seed: f.seed, wearing: 2.6, ...o }), { film: f })
}
const TINS = ['#9a968c', '#8a8478', '#a59d8a', '#7f8584', '#9c8a66', '#6f7a70']
/** Film concept C: a film can that lies in a rack. Its origin is the left front edge of its lower side. */
export function filmCan(i, o = {}) {
  const f = film(i); const r = 89; const h = 19; const g = new Group(); const color = TINS[f.seed % TINS.length]
  const tin = matter({ color, surface: 'brass', rough: 0.5, metal: 0.85, relief: 2.2, shelf: o.shelf ?? true, own: o.own ?? false })
  const ring = (radius, y, height) => { const c = new CylinderGeometry(radius, radius, height, 96, 1); return mesh(measured(c), tin, [r, y + height / 2, -r]) }
  g.add(ring(r - 1.6, 0, h - 0.4), ring(r, h * 0.42, h * 0.5))
  for (const y of [h * 0.42, h * 0.92]) { const t = new TorusGeometry(r - 0.4, 0.75, 8, 96); t.rotateX(Math.PI / 2); g.add(mesh(measured(t), tin, [r, y, -r])) }
  // The label is glued around the front of the rim.
  const lw = 104; const arc = lw / r; const lh = h * 0.86
  const label = P.canvas(lw, lh, o.k ?? S.k, (x) => {
    const pale = f.seed % 3 === 0 ? '#d8b36a' : f.seed % 3 === 1 ? '#f0e4c8' : '#c9d2c4'
    P.paper(x, lw, lh, pale, f.seed); x.strokeStyle = P.INKS.RED; x.lineWidth = 0.35; x.strokeRect(1.2, 1.2, lw - 2.4, lh - 2.4)
    P.rect(x, 2.4, 2.4, 5, lh - 4.8, statusHex(f.status))
    P.text(x, f.title.toUpperCase(), 10, lh * 0.4, Math.min(6.6, 106 / f.title.length), F.type, P.INKS.INK); P.text(x, `${f.by} · ${f.year}`, 10, lh * 0.75, 3.7, F.type, P.INKS.FADED)
    P.sticker(x, lw - 8.5, lh - 1.6, 13, f.rating, f.seed); P.wear(x, lw, lh, f.seed, 1.2, '120,90,50')
  })
  const lg = new CylinderGeometry(r + 0.35, r + 0.35, lh, 40, 1, true, -arc / 2, arc)
  g.add(mesh(measured(lg), matter({ map: texture(label), rough: 0.92, shelf: o.shelf ?? true, own: o.own ?? false }), [r, h * 0.5, -r]))
  g.userData = { w: 2 * r, h, d: 2 * r }
  return Object.assign(g, { film: f })
}
const statusHex = statusColor

/** Series concept A: a slipcase that is open at the front, with a volume for each season. One picture goes over all spines. */
export function boxSet(i, o = {}) {
  const [title, n, artKind] = SERIES[i % SERIES.length]; const seed = 500 + i; const p = P.PALETTES[[8, 2, 9, 1, 6, 12, 3, 10][i % 8]]
  const each = 13.5; const wall = 2.2; const w = n * each + 2 * wall + (n - 1) * 0.35 + 0.8; const h = 194; const d = 140; const g = new Group(); const base = p[0]; const ink = lightOn(base, p)
  const own = o.own ?? false; const shelf = o.shelf ?? true
  const board = matter({ color: base, surface: 'cloth', rough: 0.95, relief: 0.9, shelf, own }); const edge = matter({ color: '#d9cba8', rough: 0.95, shelf, own })
  const side = o.front ? matter({ map: texture(P.canvas(d, h, 5, (x) => { P.poster(x, d, h, { title, by: 'The complete series', seed, pal: P.PALETTES.indexOf(p), font: F.modern, art: artKind }); P.wear(x, d, h, seed) })), rough: 0.85, shelf, own }) : board
  const put = (a, b, c, ww, hh, dd, m) => { const s = solid(ww, hh, dd, m, 0.5, 2); s.position.set(a, b, c); g.add(s) }
  put(0, 0, 0, wall, h, d, [board, board, edge, edge, edge, edge]); put(w - wall, 0, 0, wall, h, d, [side, board, edge, edge, edge, edge]); put(0, h - wall, 0, w, wall, d, [board, board, board, board, edge, edge]); put(0, 0, 0, w, wall, d, [board, board, board, board, edge, edge])
  const inner = n * each; const vh = h - 2 * wall - 1.2
  const all = P.canvas(inner, vh, S.k, (x) => {
    x.save(); x.scale(1, 1); P.art(x, inner, vh, seed, p, artKind); x.restore()
    P.rect(x, 0, vh * 0.735, inner, vh, base); P.rect(x, 0, vh * 0.735, inner, 0.6, ink)
    if (inner > 34) { const { lines, size } = P.words(x, title, inner * 0.86, Math.min(15, inner * 0.2), F.modern, { max: 3 }); const blockH = lines.length * size * 1.1 + 6; P.rect(x, 0, vh * 0.735 - blockH, inner, blockH, `${base}e0`); lines.forEach((l, q) => P.text(x, l, inner / 2, vh * 0.735 - blockH + 3 + (q + 0.5) * size * 1.1, size, F.modern, ink, 'center', 600)) }
  })
  for (let v = 0; v < n; v++) {
    const out = o.out?.[v] ?? 0
    const spine = (x) => {
      x.drawImage(all, (v * all.width) / n, 0, all.width / n, all.height, 0, 0, each, vh)
      if (inner <= 34 && v === 0) { P.rect(x, 0, vh * 0.2, each, vh * 0.5, `${base}e6`); P.down(x, each, vh * 0.22, vh * 0.69, title, 8.4, F.modern, ink, { max: 1 }) }
      P.text(x, String(v + 1), each / 2, vh * 0.79, 9, F.modern, ink, 'center', 600)
      if (!S.bare && (v < n - 1 || i % 3)) P.sticker(x, each / 2, vh - 7, each, ratingOf(seed + v * 7) || 8.5, seed + v)
    }
    const vol = item({ w: each, h: vh, d: d - 5, spine, front: o.front || out ? (x, a, b) => P.poster(x, a, b, { title: `Season ${v + 1}`, by: title, seed: seed + v, pal: P.PALETTES.indexOf(p), font: F.modern, art: (artKind + v * 3) % 12 }) : undefined, back: base, rough: 0.85, seed: seed + v, wearing: 0.7, shelf, own, round: 0.7 })
    vol.position.set(wall + 0.4 + v * (each + 0.35), wall + 0.4, -1.5 + out); g.add(vol)
    if (!S.bare && v === (i * 2 + 1) % n) { const rib = ribbon(each, vh, i % 3 ? 'read' : 'reading', 24); rib.position.copy(vol.position); g.add(rib) }
  }
  g.userData = { w, h, d }
  return Object.assign(g, { title, seasons: n, seed, pal: p })
}
/** Series concept B: each season is a case of its own, and the picture goes on from spine to spine. */
export function seasonRun(i, o = {}) {
  const [title, n, artKind] = SERIES[i % SERIES.length]; const seed = 500 + i; const p = P.PALETTES[[8, 2, 9, 1, 6, 12, 3, 10][i % 8]]; const w = 15; const h = 191; const base = p[0]; const ink = lightOn(base, p)
  const all = P.canvas(w * n, 80, S.k, (x) => P.art(x, w * n, 80, seed, p, artKind))
  return Array.from({ length: n }, (_, v) => item({ w, h, d: 136, seed: seed + v, back: base, status: v < n - 1 ? 'read' : 'reading', rough: 0.82, round: 0.9, spine: (x) => {
    P.rect(x, 0, 0, w, h, base); x.drawImage(all, (v * all.width) / n, 0, all.width / n, all.height, 0, 0, w, 80); P.rect(x, 0, 80, w, 0.6, ink)
    P.down(x, w, 85, h - 42, title, 7.4, F.modern, ink); P.text(x, String(v + 1), w / 2, h - 30, 9, F.modern, ink, 'center', 600); P.sticker(x, w / 2, h - 5, w, ratingOf(seed + v * 7) || 8, seed + v)
  }, ...o }))
}
const CLOTHS = ['#5b2a2a', '#27404a', '#4c5230', '#6a4a24', '#3a3350', '#7b3d2a', '#2d4a3c', '#57504a']
/** Series concept C: an archive box in linen with a glued label, and a tab for each season. */
export function archiveBox(i, o = {}) {
  const [title, n] = SERIES[i % SERIES.length]; const seed = 500 + i; const w = 34 + n * 4; const h = 200; const d = 150; const color = CLOTHS[i % 8]; const g = new Group()
  g.add(solid(w, h, d, matter({ color, surface: 'cloth', rough: 0.95, relief: 1.3, sheen: 0.4, shelf: o.shelf ?? true }), 1.6))
  const lw = w - 9
  const label = matter({ map: texture(P.canvas(lw, 92, S.k, (x) => {
    P.paper(x, lw, 92, '#efe2c2', seed); x.strokeStyle = P.INKS.RED; x.lineWidth = 0.5; x.strokeRect(1.6, 1.6, lw - 3.2, 88.8); x.lineWidth = 0.2; x.strokeRect(2.6, 2.6, lw - 5.2, 86.8)
    const { lines, size } = P.words(x, title, lw - 9, 9, F.type, { max: 4 }); lines.forEach((l, q) => P.text(x, l, lw / 2, 13 + q * size * 1.15, size, F.type, P.INKS.INK, 'center'))
    for (let s = 0; s < n; s++) { const y = 84 - (n - 1 - s) * 5.6; P.text(x, `Season ${s + 1}`, 5, y, 3.7, F.type, P.INKS.FADED); if (s < n - 1) { x.strokeStyle = P.INKS.PEN; x.lineWidth = 0.5; x.beginPath(); x.moveTo(lw - 8, y); x.lineTo(lw - 6.6, y + 1.4); x.lineTo(lw - 4, y - 2); x.stroke() } }
    P.wear(x, lw, 92, seed, 1.4, '120,90,50')
  })), rough: 0.93, shelf: o.shelf ?? true })
  const l = solid(lw, 92, 0.4, label, 0); l.position.set(4.5, 78, 0.35); g.add(l)
  const st = matter({ map: texture(P.canvas(13, 13, 12, (x) => { x.save(); P.sticker(x, 6.5, 13, 13.9, ratingOf(seed) || 7.5, 0); x.restore() })), shelf: o.shelf ?? true }); const sm = solid(13, 13, 0.3, st, 0); sm.position.set((w - 13) / 2, 8, 0.3); g.add(sm)
  g.add(ribbon(w, h, i % 3 ? 'read' : 'reading')); g.userData = { w, h, d }
  return g
}

const PLATFORM = { pc: { w: 44, h: 238, d: 190, c: '#c8553d', s: 'square' }, disc: { w: 26, h: 192, d: 138, c: '#5c7f8a', s: 'circle' }, cart: { w: 30, h: 178, d: 128, c: '#d98e32', s: 'triangle' }, pocket: { w: 23, h: 126, d: 126, c: '#7c9a6b', s: 'diamond' } }
export function platformMark(x, kind, cx, cy, r, color) {
  const { s } = PLATFORM[kind]; x.fillStyle = color
  if (s === 'circle') P.disc(x, cx, cy, r, color)
  if (s === 'square') x.fillRect(cx - r * 0.85, cy - r * 0.85, r * 1.7, r * 1.7)
  if (s === 'triangle') P.poly(x, [[cx, cy - r], [cx + r, cy + r * 0.8], [cx - r, cy + r * 0.8]], color)
  if (s === 'diamond') P.poly(x, [[cx, cy - r * 1.15], [cx + r, cy], [cx, cy + r * 1.15], [cx - r, cy]], color)
}
/** Game concept A: a printed cardboard box. Its size is the family of the platform. */
export function gameBox(i, o = {}) {
  const f = { ...game(i), ...(o.kindOf ? { kind: o.kindOf } : {}) }; const p = P.PALETTES[f.pal]; const q = PLATFORM[f.kind]; const w = Math.round(q.w * (0.84 + 0.3 * hash(f.seed, 7, 7))); const { h, d } = q; const base = p[0]; const ink = lightOn(base, p)
  const spine = (x) => {
    P.rect(x, 0, 0, w, h, base)
    const pic = Math.min(h * 0.32, 72)
    x.save(); x.beginPath(); x.rect(0, 13, w, pic); x.clip(); x.translate((w - d * 0.62) / 2, 13 - 6); P.art(x, d * 0.62, pic * 1.5, f.seed, p, f.art); x.restore()
    P.rect(x, 0, 0, w, 13, q.c); platformMark(x, f.kind, w / 2, 6.6, Math.min(3.8, w * 0.17), '#f3e6c8'); P.rect(x, 0, 13, w, 0.8, ink); P.rect(x, 0, 13 + pic, w, 0.8, ink)
    P.down(x, w, 17 + pic + 2, h - (h > 150 ? 32 : 24), f.title, Math.min(17, w * 0.5), f.font, ink, { max: 2 })
    if (h > 150) P.text(x, String(f.year), w / 2, h - 26, 5, F.cond, ink, 'center')
    P.sticker(x, w / 2, h - 5, w, f.rating, f.seed)
  }
  const front = (x, a, b) => { P.poster(x, a, b, f); P.rect(x, 0, 0, a, 13, q.c); platformMark(x, f.kind, 9, 6.6, 3.8, '#f3e6c8') }
  return Object.assign(item({ w, h, d, spine, front: o.front ? front : undefined, back: base, top: base, rough: 0.78, relief: 1.6, round: 0.8, status: f.status, seed: f.seed, wearing: 2.2, ...o }), { game: f })
}
/** Game concept B: a thin case for each game, with the color of its platform at the top. */
export function gameCase(i, o = {}) {
  const f = game(i); const p = P.PALETTES[f.pal]; const q = PLATFORM[f.kind]; const w = f.kind === 'pocket' ? 11 : 14; const h = { pc: 191, disc: 171, cart: 171, pocket: 105 }[f.kind]; const base = p[0]; const ink = lightOn(base, p)
  return Object.assign(item({ w, h, d: 136, back: base, seed: f.seed, status: f.status, round: 1.5, rough: 0.62, relief: 0.7, wearing: 0.8, spine: (x) => {
    P.rect(x, 0, 0, w, h, base); P.rect(x, 0, 0, w, 27, q.c); platformMark(x, f.kind, w / 2, 21, 3, '#f3e6c8'); P.rect(x, 0, 27, w, 0.6, ink)
    P.down(x, w, 31, h - (h > 120 ? 36 : 22), f.title, w * 0.6, f.font, ink); if (h > 120) P.text(x, String(f.year), w / 2, h - 25, 4, F.geo, ink, 'center', 600); P.sticker(x, w / 2, h - 5, w, f.rating, f.seed)
  }, ...o }), { game: f })
}
const SHELLS = ['#6d675d', '#4a4640', '#8d8064', '#3f4a4d', '#7b4a3a', '#5a6248']
/** Game concept C: a cartridge that lies in a pigeonhole, with the label of its end to the reader. */
export function cartridge(i, o = {}) {
  const f = game(i); const p = P.PALETTES[f.pal]; const q = PLATFORM[f.kind]; const w = 104; const h = 19; const d = 88; const g = new Group(); const shelf = o.shelf ?? true; const own = o.own ?? false
  const shell = matter({ color: SHELLS[f.seed % 6], surface: 'leather', rough: 0.78, relief: 0.5, shelf, own })
  g.add(solid(w, h, d, shell, 2.6)); for (const x of [2.5, w - 7.5]) for (let r = 0; r < 3; r++) { const rib = solid(5, 1.4, 1.2, shell, 0.5, 2); rib.position.set(x, 4.5 + r * 3.8, 0.9); g.add(rib) }
  const paint = (x, a, b) => { P.rect(x, 0, 0, a, b, p[0]); P.rect(x, 0, 0, 13, b, q.c); platformMark(x, f.kind, 6.5, b / 2, 3.2, '#f3e6c8'); const ink = lightOn(p[0], p); P.text(x, f.title.toUpperCase(), 16, b * 0.4, P.words(x, f.title, a - 33, 6.4, f.font, { max: 1 }).size, f.font, ink, 'left', 600); P.text(x, String(f.year), 16, b * 0.79, 3, F.geo, ink, 'left', 600); P.sticker(x, a - 8, b - 0.6, 13, f.rating, f.seed); P.wear(x, a, b, f.seed, 1.2) }
  const l = solid(w - 19, h - 4.6, 0.5, matter({ map: texture(P.canvas(w - 19, h - 4.6, S.k, paint)), rough: 0.7, shelf, own }), 0); l.position.set(9.5, 2.3, 0.4); g.add(l)
  if (o.label) { const t = solid(w - 16, 0.5, d - 26, [shell, shell, matter({ map: texture(P.canvas(w - 16, d - 26, 9, (x, a, b) => { P.poster(x, a, b, f) })), rough: 0.7, shelf, own }), shell, shell, shell], 0); t.position.set(8, h - 0.1, -6); g.add(t) }
  g.userData = { w, h, d }
  return Object.assign(g, { game: f })
}
/** A book as in the room of today, only simpler. */
export function book(i, o = {}) {
  const [title, by] = BOOKS[i % BOOKS.length]; const seed = 700 + i; const color = P.pick(['#5b2a2a', '#27404a', '#4c5230', '#8a5a24', '#3a3350', '#2d4a3c', '#7b3d2a', '#1f2f45', '#d9ccb0', '#6b2f45'], seed, 2); const w = 18 + Math.floor(hash(seed, 3, 3) * 30); const h = 196 + Math.floor(hash(seed, 4, 3) * 52); const ink = P.lum(color) > 0.5 ? '#33271b' : '#e3c27a'
  const font = P.pick([F.old, F.modern, F.geo, F.cond], seed, 5); const cloth = seed % 3 !== 0
  return item({ w, h, d: 142 + (seed % 5) * 5, back: color, top: '#ddd0ae', surface: cloth ? 'cloth' : 'leather', rough: cloth ? 0.95 : 0.6, relief: cloth ? 1 : 0.8, round: 2.6, status: statusOf(seed), seed, wearing: 0.3, spine: (x) => {
    P.rect(x, 0, 0, w, h, color); x.fillStyle = ink; for (const y of [8, h - 8, 10, h - 10]) x.fillRect(0, y, w, 0.5)
    P.down(x, w, 30, h * 0.63, title, Math.min(12, w * 0.5), font, ink, { max: 2 }); P.down(x, w, h * 0.65, h - 24, by, Math.min(8, w * 0.4), font, ink, { align: 'end' }); P.sticker(x, w / 2, h - 5, w, ratingOf(seed), seed)
  }, ...o })
}
/** Puts the items beside each other on a board. Returns the free place after the last one. */
export function row(parent, items, left, right, y, { gap = 0.5, lean = true, back = 9 } = {}) {
  let x = left; let last = null
  for (const [n, it] of items.entries()) {
    const { w } = it.userData; if (x + w > right) break
    it.position.set(x, y, -back - hash(n, Math.round(x), 4) * 5); parent.add(it); x += w + gap; last = it
  }
  if (lean && last && right - x > 14) { const { w, h } = last.userData; const a = Math.min(0.12, (right - x) / h / 1.6); last.rotation.z = a * 1; last.position.x += Math.sin(a) * h + 0.4; last.position.y += 0.05; void w }
  return x
}
