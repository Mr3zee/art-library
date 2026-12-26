import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Filament } from './filament.ts'

function run(filament: Filament, seconds: number) {
  for (let time = 0; time < seconds - 1e-6; time += 0.005) filament.step(0.005)
  return filament.light
}

void test('the filament is bright after a fifth of a second and starts slowly', () => {
  const filament = new Filament()
  filament.isOn = true
  assert.ok(run(filament, 0.03) < 0.05)
  assert.ok(run(filament, 0.19) > 0.85)
  run(filament, 1)
  assert.equal(filament.light, 1)
  assert.equal(filament.step(0.01), false)
})

void test('the filament loses most of its light fast and keeps a glow', () => {
  const filament = new Filament()
  filament.isOn = true
  filament.jump()
  filament.isOn = false
  const early = run(filament, 0.1)
  const late = run(filament, 0.3)
  assert.ok(early < 0.35 && early > 0.2, String(early))
  assert.ok(late < 0.08 && late > 0.02, String(late))
  run(filament, 2.5)
  assert.equal(filament.light, 0)
  assert.equal(filament.step(0.01), false)
})

void test('the frames don’t change the curve', () => {
  const [fine, rough] = [new Filament(), new Filament()]
  for (const each of [fine, rough]) {
    each.isOn = true
    each.jump()
    each.isOn = false
  }
  run(fine, 0.2)
  rough.step(0.2)
  assert.ok(Math.abs(fine.light - rough.light) < 1e-6)
})

void test('the wire still glows a little when it lights nothing, and then it is dark', () => {
  const filament = new Filament(1.25)
  filament.isOn = true
  filament.jump()
  assert.equal(filament.ember, 1)
  filament.isOn = false
  // While the light goes away, the wire is always the brighter one of the two.
  for (let time = 0.4; time < 1.2; time += 0.1) {
    run(filament, time === 0.4 ? 0.4 : 0.1)
    assert.ok(filament.ember > filament.light && filament.ember > 0, `${String(time)}: ${String(filament.light)} ${String(filament.ember)}`)
  }
  run(filament, 4)
  assert.equal(filament.ember, 0)
})
