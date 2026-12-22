import { memo } from 'react'
import { hash } from '../design/noise.ts'

const WIDTH = 74
const LENGTH = 176
const PLUMES = 30
const BARBS = 46

const TONES = ['dark', 'base', 'light'] as const

/**
 * The plumes, from the back to the front. A plume is a curved shaft with single barbs, which bend to the tip.
 * All barbs of a plume are one path.
 */
const plumes = Array.from({ length: PLUMES }, (_, index) => {
  const chance = (purpose: number) => hash(index, purpose, 5)
  const layer = index / PLUMES
  const side = (chance(1) - 0.5) * 2
  const start = { x: WIDTH / 2 + side * 4, y: 68 + layer * 6 }
  const reach = 74 + chance(2) * 30 - layer * 20
  const bend = { x: WIDTH / 2 + side * 30, y: start.y + reach * 0.45 }
  const tip = { x: WIDTH / 2 + side * (16 + chance(3) * 18), y: Math.min(LENGTH - 6, start.y + reach) }
  const at = (t: number) => ({
    x: (1 - t) ** 2 * start.x + 2 * t * (1 - t) * bend.x + t ** 2 * tip.x,
    y: (1 - t) ** 2 * start.y + 2 * t * (1 - t) * bend.y + t ** 2 * tip.y,
  })
  const barbs = Array.from({ length: BARBS }, (_, number) => {
    const t = 0.08 + (number / BARBS) * 0.94
    const from = at(t)
    const next = at(t + 0.02)
    const angle = Math.atan2(next.y - from.y, next.x - from.x)
    // The feather is widest below its middle, and it has some gaps.
    const length = (3.2 + 6.4 * Math.sin(Math.min(1, t) * Math.PI * 0.82 + 0.35)) * (0.7 + hash(index, number, 9) * 0.5)
    return [-1, 1]
      .map((sign) => {
        const out = angle + sign * (0.72 - t * 0.3 + hash(number, sign + 2, index) * 0.2)
        const x = Math.cos(out) * length
        const y = Math.sin(out) * length
        return `M${from.x.toFixed(1)} ${from.y.toFixed(1)}q${(x * 0.6).toFixed(1)} ${(y * 0.35).toFixed(1)} ${x.toFixed(1)} ${(y + 1.6).toFixed(1)}`
      })
      .join('')
  })
  return {
    shaft: `M${start.x.toFixed(1)} ${start.y.toFixed(1)}Q${bend.x.toFixed(1)} ${bend.y.toFixed(1)} ${tip.x.toFixed(1)} ${tip.y.toFixed(1)}`,
    barbs: barbs.join(''),
    tone: TONES[Math.min(2, Math.floor(chance(4) * 1.6 + layer * 1.5))] ?? 'base',
  }
})

/** The feathers are their own layer, because they swing behind the handle. */
export const Feathers = memo(function Feathers() {
  return (
    <svg className="feathers" viewBox={`0 0 ${String(WIDTH)} ${String(LENGTH)}`} aria-hidden>
      {plumes.map(({ shaft, barbs, tone }, index) => (
        <g key={index} fill="none" strokeLinecap="round">
          <path d={barbs} stroke="var(--color-shadow)" strokeWidth={1.3} opacity={0.16} transform="translate(-1.1 1.4)" />
          <path d={barbs} stroke={`var(--color-feather-${tone})`} strokeWidth={0.62} opacity={0.94} />
          <path d={shaft} stroke="var(--color-feather-light)" strokeWidth={0.5} opacity={0.75} />
        </g>
      ))}
    </svg>
  )
})

export const DusterHandle = memo(function DusterHandle() {
  return (
    <svg className="duster-wood" viewBox={`0 0 ${String(WIDTH)} ${String(LENGTH)}`} aria-hidden>
      <defs>
        <linearGradient id="duster-wood" x2="1" y2="0">
          <stop offset="0" stopColor="var(--color-shadow)" />
          <stop offset=".22" stopColor="var(--color-oak-dark)" />
          <stop offset=".62" stopColor="var(--color-oak-light)" />
          <stop offset=".78" stopColor="var(--color-oak-base)" />
          <stop offset="1" stopColor="var(--color-oak-dark)" />
        </linearGradient>
        <linearGradient id="duster-brass" x2="1" y2="0">
          <stop offset="0" stopColor="var(--color-shadow)" />
          <stop offset=".2" stopColor="var(--color-brass-dark)" />
          <stop offset=".5" stopColor="var(--color-brass-base)" />
          <stop offset=".68" stopColor="var(--color-paper-light)" />
          <stop offset=".78" stopColor="var(--color-brass-base)" />
          <stop offset="1" stopColor="var(--color-brass-dark)" />
        </linearGradient>
      </defs>
      <path d="M37 1c-4 0-5 5-3 9l3 3 3-3c2-4 1-9-3-9z" fill="none" stroke="var(--color-oak-dark)" strokeWidth="1.6" />
      <path
        d="M34 11h6c1.600 5 2.600 9 1.600 13s-1.600 8-.600 14 1.600 14 .600 26h-9.200c-1-12-.400-20 .600-26s.400-10-.600-14 0-8 1.600-13z"
        fill="url(#duster-wood)"
      />
      <path d="M32.500 24.500h9M33 37.500h8" stroke="var(--color-shadow)" strokeWidth=".7" opacity=".7" />
      <path d="M32.600 25.300h8.800M33.200 38.300h7.600" stroke="var(--color-light)" strokeWidth=".4" opacity=".6" />
      <path d="M32 58h10l3 16c-4 2-12 2-16 0z" fill="url(#duster-brass)" />
      <path d="M31.500 62h11M30.600 67h12.800" stroke="var(--color-shadow)" strokeWidth=".6" opacity=".7" />
      <path d="M31.400 62.700h11.200M30.500 67.700h13" stroke="var(--color-brass-light)" strokeWidth=".4" />
    </svg>
  )
})
