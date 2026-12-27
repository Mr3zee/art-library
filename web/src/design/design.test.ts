import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { contrast, READABLE_CONTRAST } from './contrast.ts'
import { toStyleSheet } from './css.ts'
import { tokenSchema } from './schema.ts'
import { findDesignProblems, parseDesign } from './validate.ts'

const source = new URL('..', import.meta.url).pathname
const warmStudy: unknown = JSON.parse(readFileSync(new URL('warm-study.design.json', import.meta.url), 'utf8'))

function changed(tokens: Record<string, unknown>) {
  const design = structuredClone(warmStudy) as { name: string; tokens: Record<string, unknown> }
  Object.assign(design.tokens, tokens)
  return design
}

void test('the default design is valid', () => {
  assert.deepEqual(findDesignProblems(warmStudy), [])
})

void test('reports each value out of its bounds', () => {
  const wrong = {
    'color.light': 'red',
    'size.plank': 500,
    'light.glow': '0.3',
    'font.label': 'Comic Sans MS',
    'motion.pull': { duration: 9, bounce: 0 },
    'size.unknown': 1,
  }
  const problems = findDesignProblems(changed(wrong))
  assert.deepEqual(problems.map((problem) => problem.split(' ')[0]).sort(), Object.keys(wrong).sort())
})

void test('rejects a design without a token or without an object', () => {
  const design = changed({})
  delete design.tokens['size.plank']
  assert.deepEqual(findDesignProblems(design), ['size.plank is missing.'])
  assert.throws(() => parseDesign(design), /size\.plank is missing/)
  for (const value of [null, 'text', [], {}]) assert.notEqual(findDesignProblems(value).length, 0)
})

void test('a value cannot add CSS', () => {
  assert.equal(findDesignProblems(changed({ 'color.light': '#ffffff; } body { display: none' })).length, 1)
})

void test('a design needs light, and ink that is readable on its paper', () => {
  const problems = (tokens: Record<string, unknown>) => findDesignProblems(changed(tokens)).map((problem) => problem.split(' ')[0])
  assert.deepEqual(problems({ 'color.light': '#101010' }), ['color.light'])
  assert.deepEqual(problems({ 'color.moon': '#000020' }), ['color.moon'])
  assert.deepEqual(problems({ 'color.ink.pen': '#b0b0b0' }), ['color.ink.pen', 'color.ink.pen', 'color.ink.pen', 'color.ink.pen'])
  // It is readable on the white paper, but a page in the light of the lamp is darker.
  assert.ok(contrast('#756b5e', '#f7f1df') > READABLE_CONTRAST)
  assert.ok(problems({ 'color.ink.pencil': '#756b5e' }).length > 0)
  // The color of a wall can be dark.
  assert.deepEqual(problems({ 'color.wall.base': '#000000' }), [])
})

const styles = globSync(`${source}**/*.css`).map((path) => ({ path, text: readFileSync(path, 'utf8') }))

void test('style sheets have no colors, pixels, durations, or font names', () => {
  assert.ok(styles.length >= 2)
  for (const { path, text } of styles) {
    // A `@font-face` gives a name to a file. It isn't a use of a font.
    const rules = text.replace(/\/\*.*?\*\//gs, '').replace(/@font-face \{[^}]*\}/g, '').replace(/\.visually-hidden,.*?\}/s, '')
    const found = rules.match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(|\b(?!0px)[\d.]+px\b|\b[\d.]+m?s\b|font-family: (?!var)[^;]*|font-size: calc\(var\(--mm\)[^;]*/gi)
    // One pixel between two layers of a book has no visible size.
    assert.deepEqual((found ?? []).filter((value) => value !== '1px'), [], path)
  }
})

const scripts = globSync(`${source}**/*.{ts,tsx}`)
  .filter((path) => !path.endsWith('.test.ts'))
  .map((path) => ({ path, text: readFileSync(path, 'utf8').replace(/\/\*[^]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '') }))

void test('components have no colors, durations, or easings', () => {
  assert.ok(scripts.length > 25)
  // `linear` is the only named easing, because it has no shape to design.
  const literals = [
    /['"`]#[0-9a-f]{3,8}\b/gi,
    /\b(?:rgb|hsl|oklch)a?\(/g,
    /\b(?:duration|visualDuration|delay|bounce|velocity)\b\s*:[^,}\n]*?(?<![\w.*/+-]\s?)(?!0(?![.\d]))\d[\d.]*(?=\s*[,}\n])/g,
    /\bease:\s*(?:['"](?!linear)|\[\s*[\d.])/g,
    /cubic-bezier\(\s*[\d.]/g,
  ]
  for (const { path, text } of scripts) {
    for (const literal of literals) assert.deepEqual(text.match(literal) ?? [], [], path)
  }
})

void test('each token has a use', () => {
  const all = [...scripts.filter(({ path }) => !path.endsWith('schema.ts')), ...styles].map(({ text }) => text).join()
  const unused = Object.keys(tokenSchema).filter((name) => {
    // Components build these names from the status and from the tone of a feather.
    const isBuilt = name.startsWith('color.ribbon.') || name.startsWith('color.feather.')
    return !isBuilt && !all.includes(`'${name}'`) && !all.includes(`var(--${name.replaceAll('.', '-')})`)
  })
  assert.deepEqual(unused, [])
})

void test('style sheets use only variables that exist', () => {
  const sheet = toStyleSheet(parseDesign(warmStudy).tokens)
  const prefixes = new Set(Object.keys(tokenSchema).map((name) => name.split('.')[0]))
  for (const { path, text } of styles) {
    for (const [, name = ''] of text.matchAll(/var\(--([\w-]+)/g)) {
      const isToken = prefixes.has(name.split('-')[0]) && !name.startsWith('texture-')
      if (isToken) assert.ok(sheet.includes(`--${name}:`), `${name} in ${path}`)
    }
  }
})
