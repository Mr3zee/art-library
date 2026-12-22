import { memo } from 'react'

const WIDTH = 74
const LENGTH = 176

/** A stable value from 0 to 1. The feathers must look the same after each render. */
function chance(index: number, salt: number): number {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453
  return value - Math.floor(value)
}

/** The plumes, from the back to the front. Each one has a shaft with fine barbs. */
const plumes = Array.from({ length: 74 }, (_, index) => {
  const layer = index / 74
  const side = (chance(index, 1) - 0.5) * 2
  const startY = 74 + layer * 16
  const reach = 62 + chance(index, 2) * 34 - layer * 12
  const tipX = WIDTH / 2 + side * (17 + chance(index, 3) * 22)
  const tipY = Math.min(LENGTH - 2, startY + reach)
  const bendX = WIDTH / 2 + side * 26
  const bendY = startY + reach * 0.42
  const curlX = tipX + side * 5 - 2
  return {
    path: `M${String(WIDTH / 2 + side * 3)} ${String(startY - 8)}Q${bendX.toFixed(1)} ${bendY.toFixed(1)} ${curlX.toFixed(1)} ${tipY.toFixed(1)}`,
    tone: chance(index, 4) < 0.34 ? 'dark' : chance(index, 5) < 0.45 ? 'light' : 'base',
    width: 5 + chance(index, 6) * 4,
  }
})

export const Feathers = memo(function Feathers() {
  return (
    <svg className="feathers" viewBox={`0 0 ${String(WIDTH)} ${String(LENGTH)}`} aria-hidden>
      {plumes.map(({ path, tone, width }, index) => (
        <g key={index} stroke={`var(--color-feather-${tone})`} fill="none" strokeLinecap="round">
          <path d={path} strokeWidth={width} opacity={0.34} />
          <path d={path} strokeWidth={width * 0.55} opacity={0.4} />
          <path d={path} strokeWidth={width * 1.4} strokeDasharray=".22 .5" strokeLinecap="butt" opacity={0.42} />
          <path d={path} strokeWidth={0.35} stroke="var(--color-feather-light)" opacity={0.55} />
        </g>
      ))}
      <defs>
        <linearGradient id="duster-wood" x2="1" y2="0">
          <stop offset="0" stopColor="var(--color-oak-dark)" />
          <stop offset=".35" stopColor="var(--color-oak-light)" />
          <stop offset="1" stopColor="var(--color-oak-dark)" />
        </linearGradient>
        <linearGradient id="duster-brass" x2="1" y2="0">
          <stop offset="0" stopColor="var(--color-brass-dark)" />
          <stop offset=".35" stopColor="var(--color-brass-light)" />
          <stop offset="1" stopColor="var(--color-brass-dark)" />
        </linearGradient>
      </defs>
      <path d="M37 1c-4 0-5 5-3 9l3 3 3-3c2-4 1-9-3-9z" fill="none" stroke="var(--color-oak-dark)" strokeWidth="1.6" />
      <path
        d="M34 11h6c1.600 5 2.600 9 1.600 13s-1.600 8-.600 14 1.600 14 .600 26h-9.200c-1-12-.400-20 .600-26s.400-10-.600-14 0-8 1.600-13z"
        fill="url(#duster-wood)"
      />
      <path d="M32 58h10l3 16c-4 2-12 2-16 0z" fill="url(#duster-brass)" />
      <path d="M31.500 62h11M30.600 67h12.800" stroke="var(--color-brass-dark)" strokeWidth=".7" />
    </svg>
  )
})
