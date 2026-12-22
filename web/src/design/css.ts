import { fontFamilies, isFontFamily } from './fonts.ts'
import { tokenSchema, type Tokens, type TokenSpec } from './schema.ts'

/**
 * The only place that turns tokens into CSS. `size.plank` becomes `--size-plank`.
 *
 * A length in millimeters is a multiple of `--mm`, the current scale. The open book sets `--mm` on its element with
 * `data-scale`, which gets its own copy of these lengths.
 */
export function toStyleSheet(tokens: Tokens): string {
  const fixed: string[] = []
  const scaled: string[] = []
  for (const [name, spec] of Object.entries(tokenSchema) as [keyof Tokens, TokenSpec][]) {
    const value = toCssValue(spec, tokens[name])
    if (value === null) continue
    const isScaled = spec.type === 'number' && spec.unit === 'mm'
    ;(isScaled ? scaled : fixed).push(`--${name.replaceAll('.', '-')}: ${value};`)
  }
  return `:root { ${fixed.join(' ')} }\n[data-scale] { ${scaled.join(' ')} }`
}

/** Returns `null` for a spring, which only the 3D scene uses. */
function toCssValue(spec: TokenSpec, value: Tokens[keyof Tokens]): string | null {
  if (typeof value === 'object') return null
  switch (spec.type) {
    case 'color':
      return String(value)
    case 'font':
      return isFontFamily(value) ? `"${value}", ${fontFamilies[value]}` : null
    case 'spring':
      return null
    case 'number':
      // CSS has no use for a frequency.
      if (spec.unit === 'hz') return null
      if (spec.unit === 'mm') return `calc(var(--mm) * ${String(value)})`
      return spec.unit === 'ratio' ? String(value) : `${String(value)}${spec.unit}`
  }
}
