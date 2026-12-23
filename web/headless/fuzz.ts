import { createHeadlessRoom } from './HeadlessRoom.ts'
const [books = 2000, first = 1, last = first, rounds = 12] = process.argv.slice(2).map(Number)
const log = console.log
if (!process.env['DBG']) console.log = (...a: unknown[]) => { if (!String(a[0]).startsWith('DBG')) log(...a) }
let bad = 0, longest = 0
for (let seed = first; seed <= last; seed++) {
  const room = await createHeadlessRoom(books)
  await room.rest()
  const { engine } = room
  const traced = process.env['TR']
  if (traced) {
    const change = engine.field.onChange
    let last = ''
    engine.field.onChange = () => {
      change()
      const t = engine.travels
      const books = engine.field.visible.filter(({ place }) => traced.split(',').some((id) => place.book.itemId.endsWith(id)))
      const duster = engine.objects.duster as never as Record<'x' | 'y' | 'z', { value: number }> & { state: string; depth: number; sweepTime: number }
      const line = `T ${(performance.now() / 1000).toFixed(3)} ${books.map((e) => `${e.place.book.itemId.slice(-4)} ${e.phase} x${e.pose.x.toFixed(1)} y${e.pose.y.toFixed(0)} z${e.pose.z.toFixed(0)} tip${e.pose.tip.toFixed(3)} yaw${e.pose.yaw.toFixed(2)} lean${e.pose.lean.toFixed(3)} w${String(e.place.book.widthMm)} t${String(e.place.book.thicknessMm)} h${String(e.place.book.heightMm)} b${String(e.place.board)}`).join(' || ')} | ${t.bookcase.position.toFixed(0)}/${t.bookcase.target.toFixed(0)} ${t.cart.position.toFixed(0)}/${t.cart.target.toFixed(0)} D ${duster.state} ${duster.x.value.toFixed(0)},${duster.y.value.toFixed(0)},${duster.z.value.toFixed(0)} d${duster.depth.toFixed(0)} t${duster.sweepTime.toFixed(2)} O${[...(engine.objects.doors as never as { cabinets: Map<string, { open: { value: number }; isWaiting: boolean; isLeaving: boolean }> }).cabinets].filter(([, c]) => c.open.value > 0).map(([k, c]) => `${k}=${c.open.value.toFixed(2)}${c.isWaiting ? 'w' : ''}${c.isLeaving ? 'L' : ''}`).join(' ')}`
      const p = (engine.field as never as { pulled: { inRow: { x: number; lean: number } | null } | null }).pulled
      const st = (engine.pulled as never as { start: { tip: number } | null; way: { value: number } })
      if (line !== last && (engine.pulled.awayId || p?.inRow || books.some((e) => e.mode !== 'shelf') || traced === 'D')) log(line + (engine.pulled.awayId ? ` P x${String(p?.inRow?.x.toFixed(1))} lean${String(p?.inRow?.lean.toFixed(3))} tip${String(st.start?.tip.toFixed(3))} way${st.way.value.toFixed(3)} ${String(engine.pulled.awayId)} at ${(engine.pulled as never as {group: {position: {toArray(): number[]}; scale: {z: number}}}).group.position.toArray().map((v) => v.toFixed(0)).join()} s${(engine.pulled as never as {group: {scale: {z: number}}}).group.scale.z.toFixed(2)}` : ''))
      const far = (engine.field as never as { front: number }).front
      if (far > 1080 && process.env["FAR"]) log("FAR", far, engine.field.visible.filter((e) => e.mode !== "shelf").map((e) => `${e.phase} z${e.pose.z.toFixed(0)}`).join("; "))
      last = line
    }
  }
  let s = seed * 7919; const r = () => (s = (s * 48271) % 2147483647) / 2147483647
  const at = () => { const b = engine.field.visible.filter((e) => e.mode === 'shelf' && !e.isAway).map((e) => { const { book } = e.place; return { ...room.screen(e.pose.x + book.thicknessMm / 2, e.pose.y + book.heightMm / 2, 0), h: book.heightMm / 2 } }).filter((p) => p.x > 6 && p.x < 1144 && p.y - p.h > 0 && p.y + p.h < 650); return b[Math.floor(r() * b.length)] }
  const objectAt = (name: string) => { const h = engine.itemOf(name)?.hotspot(); return h ? room.screen((h.box.min.x + h.box.max.x) / 2, (h.box.min.y + h.box.max.y) / 2, h.box.max.z) : null }
  const move = async (from: { x: number; y: number }, to: { x: number; y: number }, steps: number) => { for (let i = 1; i <= steps; i++) { room.send('pointermove', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps); await room.run(0.017) } }
  const click = async (p: { x: number; y: number }) => { room.send('pointermove', p.x, p.y, { buttons: 0 }); await room.run(0.02); room.send('pointerdown', p.x, p.y); await room.run(0.03); room.send('pointerup', p.x, p.y); await room.run(0.02) }
  for (let round = 0; round < rounds; round++) {
    const trail: string[] = []
    const check = room.watch()
    const calm = r() < 0.5 ? 1 : 0.25
    for (let i = 0; i < 4 + Math.floor(r() * 5); i++) {
      const k = r(); const from = at(); if (!from) continue
      const go = async (to: { x: number; y: number }) => { room.send('pointermove', from.x, from.y, { buttons: 0 }); await room.run(0.02); room.send('pointerdown', from.x, from.y); await move(from, { x: from.x + 8, y: from.y + 2 }, 2); await move({ x: from.x + 8, y: from.y + 2 }, to, 3 + Math.floor(r() * 10)); await room.run(r() * 0.4 * calm); room.send('pointerup', to.x, to.y) }
      const say = (t: string) => { trail.push(t); if (process.env['DBG']) log(`-- ${String(seed)}/${String(round)} ${t}`) }
      if (k < 0.4) { const to = at(); if (to) { if (r() < 0.3) { say('fail'); room.failNextChange() } say('move'); await go(to) } }
      else if (k < 0.6) { const c = objectAt('crate'); say('give'); if (c) await go({ x: c.x, y: c.y - 60 }) }
      else if (k < 0.7) { say('crate'); const c = objectAt('crate'); if (c) await click(c) }
      else if (k < 0.83) { say('open'); await click(from); await room.run(r() * 1.5 * calm); room.escape(); await room.run(r() * 0.7 * calm) }
      else if (k < 0.9) { say('wheel'); room.send('wheel', from.x, from.y, { deltaY: r() < 0.5 ? 240 : -240, deltaX: 0, deltaMode: 0, shiftKey: false }) }
      else { say('tidy'); const d = objectAt('duster'); if (d) await click(d); await click(from); await room.run(0.5); const t = objectAt(`tag-${String(Math.floor(r() * 5))}`); if (t) await click(t); else room.escape() }
      await room.run(r() * 0.9 * calm)
    }
    room.escape(); await room.run(0.05); room.escape()
    const time = await room.rest()
    longest = Math.max(longest, time)
    const { collisions } = check.stop()
    if (time === Infinity) { const m = (engine.field as never as { moving: Set<any>; rowOf(p: unknown): { book: any }[] }); for (const a of m.moving) { log('MOVING', a.phase, a.place.book.itemId, a.place.board, a.place.x, 'pose', JSON.stringify(a.pose), 'x', a.x.value, a.x.target, a.x.velocity, 'lean', a.lean.value, a.lean.target, a.lean.velocity, 'tip', a.tip.value, a.tip.target, 'pull', a.pull.value, a.pull.target, 'rest', a.x.isAtRest, a.lean.isAtRest, a.tip.isAtRest, a.pull.isAtRest, a.y?.isAtRest); for (const { book: b } of m.rowOf(a.place)) if (Math.abs(b.x - a.pose.x) < 120) log('   ', b.owner?.place.book.itemId, b.x.toFixed(3), b.thickness, b.height, 'lean', b.lean.toFixed(4), 'wx', b.wantedX?.toFixed(3), 'wl', b.wantedLean?.toFixed(4), b.isFixed) } bad++; log(`STUCK ${String(books)}/${String(seed)}/${String(round)} ${trail.join()} ${engine.field.visible.filter((e) => e.mode !== 'shelf').map((e) => `${e.place.book.title.slice(0, 10)}: ${e.phase}`).join('; ')} next ${String((engine as never as { next: unknown[] }).next.length)} pulled ${String(engine.pulled.awayId)} motions ${[...(engine.motor as never as { motions: Map<{ toString: () => string }, boolean> }).motions.keys()].map((m) => m.toString().slice(0, 90).replace(/\s+/g, ' ')).join(' ## ')}`); break }
    if (collisions.length > 0) bad++
    for (const c of collisions.slice(0, 4)) log(`SOAK ${String(books)}/${String(seed)}/${String(round)} ${trail.join()} | ${c.first} | ${c.second}: ${c.depth.toFixed(1)} mm at ${c.at.toFixed(2)}, ${String(c.samples)} (${c.phases}) ${String(c.place)}`)
  }
  await room.close()
}
log(`${String(bad)} bad rounds of ${String((last - first + 1) * rounds)}, longest rest ${longest.toFixed(1)} s`)
process.exit(0)
