// Sketch code, not product code. Finds things that touch in 3D, and things that cover each other in the view at rest.
import { Matrix4, Vector3 } from 'three'

const CELL = 1.5
/** Walks over the surface of each thing in steps of less than a cell, and keeps the cells. Two things that share a cell are at most 1.5 mm from each other. */
function cells(o, grid, bit, edge, view, camera) {
  const [a, b, c, p] = [0, 1, 2, 3].map(() => new Vector3()); const m = new Matrix4(); const q = new Vector3()
  o.traverseVisible((k) => {
    if (!k.isMesh) return; const pos = k.geometry.attributes.position; const index = k.geometry.index; const n = (index?.count ?? pos.count) / 3; const times = k.isInstancedMesh ? k.count : 1
    for (let i = 0; i < times; i++) {
      if (k.isInstancedMesh) { k.getMatrixAt(i, m); m.premultiply(k.matrixWorld) } else m.copy(k.matrixWorld)
      for (let t = 0; t < n; t++) {
        const v = (j) => (index ? index.getX(t * 3 + j) : t * 3 + j); a.fromBufferAttribute(pos, v(0)).applyMatrix4(m); b.fromBufferAttribute(pos, v(1)).applyMatrix4(m); c.fromBufferAttribute(pos, v(2)).applyMatrix4(m); if (Math.max(a.x, b.x, c.x) < edge) continue
        const steps = Math.min(700, Math.ceil(Math.max(a.distanceTo(b), a.distanceTo(c), b.distanceTo(c)) / (CELL * 0.8)) || 1)
        for (let u = 0; u <= steps; u++) for (let w = 0; w <= steps - u; w++) { p.set(0, 0, 0).addScaledVector(a, 1 - (u + w) / steps).addScaledVector(b, u / steps).addScaledVector(c, w / steps); if (p.x < edge) continue; const key = `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)},${Math.floor(p.z / CELL)}`; grid.set(key, (grid.get(key) ?? 0) | bit); q.copy(p).project(camera); const see = `${Math.floor(q.x * 700)},${Math.floor(q.y * 394)}`; view.set(see, (view.get(see) ?? 0) | bit) }
      }
    }
  })
}
/** `things` has a name and an object for each thing. The answer names each pair, the number of shared cells, and the middle of the place. */
export function overlaps(things, camera, edge = 940) {
  const grid = new Map(); const view = new Map(); camera.updateMatrixWorld(); things.forEach(([, o], i) => { o.updateWorldMatrix(true, true); cells(o, grid, 1 << i, edge, view, camera) }); const answer = {}
  for (const [what, map, least] of [['touch', grid, 1], ['cover', view, 12]]) { const pairs = new Map(); for (const [key, bits] of map) { if (!(bits & (bits - 1))) continue; for (let i = 0; i < things.length; i++) for (let j = i + 1; j < things.length; j++) if (bits & (1 << i) && bits & (1 << j)) { const name = `${things[i][0]} + ${things[j][0]}`; const s = pairs.get(name) ?? [0, 0, 0, 0]; const v = key.split(',').map(Number); s[0]++; v.forEach((d, n) => { s[n + 1] += d }); pairs.set(name, s) } } const k = what === 'touch' ? CELL : 1; answer[what] = Object.fromEntries([...pairs].filter(([, s]) => s[0] >= least).map(([n, s]) => [n, `${s[0]} @ ${s.slice(1).map((v) => Math.round((v / s[0]) * k)).join(' ')}`])) }
  return answer
}
