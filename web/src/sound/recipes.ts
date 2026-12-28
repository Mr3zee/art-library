import type { Tokens } from '../design/schema.ts'

/**
 * The sounds of the room. Each one is filtered noise and a few low tones with short envelopes, so there are no
 * sound files. Each play is a little different.
 */
export type SoundName =
  | 'slide-out'
  | 'put-back'
  | 'lift'
  | 'thud'
  | 'open'
  | 'ribbon'
  | 'duster'
  | 'cord'
  | 'refusal'
  | 'ratchet'
  | 'punch'
  | 'stop'
  | 'stamp'
  | 'pen'
  | 'strike'
  | 'rub'
  | 'label'
  | 'paper'
  | 'tear'
  | 'crate'
  | 'gap'
  | 'plunge'
  | 'bell'
  | 'door'
  | 'cartridge'

/** Where a sound goes, and when it starts. */
interface Stage {
  context: BaseAudioContext
  output: AudioNode
  noise: AudioBuffer
  start: number
  tokens: Tokens
  /** From 0 for a thin paperback to 1 for a thick folio. */
  weight: number
}

interface Rub {
  at?: number
  /** The middle of the band in hertz, at the start and at the end. */
  from: number
  to?: number
  sharpness?: number
  attack: number
  release: number
  gain: number
}

interface Knock {
  at?: number
  frequency: number
  release: number
  gain: number
}

export const recipes: Record<SoundName, (stage: Stage) => void> = {
  /** Cloth and paper slide along wood: a band of noise that rises, over a low rumble. */
  'slide-out': (stage) => {
    const slow = 1 + stage.weight * 0.5
    rub(stage, { from: 480, to: 860, attack: 0.09 * slow, release: 0.2 * slow, gain: 0.5 })
    rub(stage, { from: 170, to: 210, attack: 0.05, release: 0.22 * slow, gain: 0.35 + stage.weight * 0.3 })
  },
  /** The same slide back, and a soft knock at the end. */
  'put-back': (stage) => {
    rub(stage, { from: 820, to: 430, attack: 0.06, release: 0.17, gain: 0.45 })
    knock(stage, { at: 0.19, frequency: 118 - stage.weight * 34, release: 0.09, gain: 0.4 + stage.weight * 0.35 })
  },
  /** Fingers on cloth: one short and dull rub. */
  lift: (stage) => {
    rub(stage, { from: 620, to: 760, attack: 0.02, release: 0.1, gain: 0.32 })
  },
  /** A book lands on oak: a low tone that falls, and the knock of the board. A heavy book is lower and longer. */
  thud: (stage) => {
    const { weight } = stage
    knock(stage, { frequency: 124 - weight * 46, release: 0.09 + weight * 0.08, gain: 0.55 + weight * 0.45 })
    rub(stage, { from: 270 - weight * 70, sharpness: 3, attack: 0.002, release: 0.05, gain: 0.55 + weight * 0.3 })
    rub(stage, { at: 0.012, from: 700, attack: 0.003, release: 0.035, gain: 0.14 })
  },
  /** The cover bends with a long dull rub, and then some pages fall one after the other. */
  open: (stage) => {
    rub(stage, { from: 340, to: 520, attack: 0.1, release: 0.26, gain: 0.32 })
    for (let page = 0; page < 5; page++) {
      const at = 0.24 + page * 0.085 + around(0, 0.02)
      rub(stage, { at, from: around(1250, 220), to: 800, attack: 0.012, release: 0.055, gain: 0.26 - page * 0.035 })
    }
  },
  /** A thin strip of paper or silk: a very soft and high whisper. */
  ribbon: (stage) => {
    rub(stage, { from: 1350, to: 1050, attack: 0.03, release: 0.11, gain: 0.16 })
  },
  /** Feathers over the spines: five soft strokes without a hard start. */
  duster: (stage) => {
    for (let stroke = 0; stroke < 5; stroke++) {
      const at = stroke * 0.25 + around(0, 0.03)
      rub(stage, { at, from: around(1000, 160), to: 1300, attack: 0.09, release: 0.13, gain: 0.2 })
    }
  },
  /** The switch of the lamp: a small click down and a softer click up. */
  cord: (stage) => {
    for (const [at, gain] of [
      [0, 0.5],
      [0.11, 0.28],
    ] as const) {
      rub(stage, { at, from: around(1500, 120), sharpness: 5, attack: 0.001, release: 0.016, gain })
      knock(stage, { at, frequency: around(330, 20), release: 0.028, gain: gain * 0.35 })
    }
  },
  /** A tooth of the gear passes: a very short and quiet click. */
  ratchet: (stage) => {
    rub(stage, { from: around(1150, 120), sharpness: 4, attack: 0.001, release: 0.012, gain: 0.2 })
    knock(stage, { frequency: around(210, 14), release: 0.02, gain: 0.08 })
  },
  /** The tongs of a conductor go through paper: a short bite and the spring of the tongs. */
  punch: (stage) => {
    knock(stage, { frequency: around(520, 30), release: 0.018, gain: 0.22 })
    rub(stage, { from: around(1900, 160), sharpness: 2.4, attack: 0.001, release: 0.022, gain: 0.26 })
    rub(stage, { at: 0.06, from: 1100, sharpness: 5, attack: 0.002, release: 0.02, gain: 0.08 })
  },
  /** The shelves settle on their stop: soft felt under heavy wood. */
  stop: (stage) => {
    knock(stage, { frequency: 78, release: 0.12, gain: 0.34 })
    rub(stage, { from: 210, sharpness: 1.6, attack: 0.004, release: 0.07, gain: 0.2 })
  },
  /** Wood with rubber hits paper on a book, and the ink holds the rubber for a moment. */
  stamp: (stage) => {
    knock(stage, { frequency: 146, release: 0.07, gain: 0.55 })
    rub(stage, { from: 360, sharpness: 2, attack: 0.002, release: 0.04, gain: 0.42 })
    rub(stage, { at: 0.1, from: 900, to: 1300, attack: 0.02, release: 0.03, gain: 0.1 })
  },
  /** A nib on paper: three short scratches. */
  pen: (stage) => {
    for (let stroke = 0; stroke < 3; stroke++) {
      rub(stage, { at: stroke * 0.09 + around(0, 0.015), from: around(1500, 160), to: 1250, sharpness: 2, attack: 0.02, release: 0.045, gain: 0.13 })
    }
  },
  /** One long stroke of the pen through a line. */
  strike: (stage) => {
    rub(stage, { from: 1150, to: 1600, sharpness: 1.8, attack: 0.05, release: 0.2, gain: 0.2 })
  },
  /** A rubber goes back and forth on paper: soft and dull. */
  rub: (stage) => {
    for (let stroke = 0; stroke < 4; stroke++) {
      rub(stage, { at: stroke * 0.1 + around(0, 0.012), from: around(620, 70), to: 480, sharpness: 1.3, attack: 0.03, release: 0.055, gain: 0.2 })
    }
  },
  /** A card slides into a brass holder: a rub and a small click. */
  label: (stage) => {
    rub(stage, { from: 900, to: 1200, attack: 0.03, release: 0.08, gain: 0.18 })
    rub(stage, { at: 0.11, from: 1400, sharpness: 5, attack: 0.001, release: 0.014, gain: 0.28 })
    knock(stage, { at: 0.11, frequency: 290, release: 0.025, gain: 0.1 })
  },
  /** A sheet of paper slides over another one. */
  paper: (stage) => {
    rub(stage, { from: 760, to: 1100, attack: 0.07, release: 0.13, gain: 0.2 })
  },
  /** Two hands tear a card: many short fibers, and the last one lets go. */
  tear: (stage) => {
    for (let fiber = 0; fiber < 9; fiber++) {
      rub(stage, { at: fiber * 0.024 + around(0, 0.006), from: around(1700, 420), to: 1300, sharpness: 2.2, attack: 0.002, release: 0.03, gain: 0.1 + fiber * 0.012 })
    }
    rub(stage, { from: 900, to: 1500, attack: 0.05, release: 0.2, gain: 0.12 })
  },
  /** A book stands down in a crate of thin boards: a hollow knock, and the boards answer. */
  crate: (stage) => {
    const { weight } = stage
    knock(stage, { frequency: 172 - weight * 40, release: 0.13, gain: 0.45 + weight * 0.3 })
    knock(stage, { at: 0.055, frequency: 236, release: 0.05, gain: 0.16 })
    rub(stage, { from: 420, sharpness: 1.4, attack: 0.003, release: 0.07, gain: 0.3 })
  },
  /** The ring pulls, and the boards under the books go down a little: brass, and wood that creaks. */
  gap: (stage) => {
    knock(stage, { frequency: 1420, release: 0.09, gain: 0.05 })
    for (let part = 0; part < 4; part++) rub(stage, { at: 0.04 + part * 0.045 + around(0, 0.008), from: around(520, 60), to: 380, sharpness: 5, attack: 0.012, release: 0.03, gain: 0.26 })
    knock(stage, { at: 0.24, frequency: 128, release: 0.12, gain: 0.4 })
  },
  /** A book falls through the floor: air and paper, and a dull sound from far below. */
  plunge: (stage) => {
    rub(stage, { from: 820, to: 260, attack: 0.05, release: 0.24, gain: 0.26 })
    knock(stage, { at: 0.5 + around(0, 0.03), frequency: 74 - stage.weight * 14, release: 0.2, gain: 0.34 + stage.weight * 0.2 })
  },
  /** The small bell of the desk: a soft tap, and a tone that dies away. */
  bell: (stage) => {
    knock(stage, { frequency: 1180, release: 0.5, gain: 0.16 })
    knock(stage, { frequency: 2790, release: 0.22, gain: 0.05 })
    rub(stage, { from: 1400, sharpness: 4, attack: 0.001, release: 0.012, gain: 0.12 })
  },
  /** A heavy door on brass wheels: a low roll that gets faster and slower, and the wheels over the screws of the rail. */
  door: (stage) => {
    rub(stage, { from: 92, to: 150, sharpness: 1.2, attack: 0.3, release: 0.75, gain: 0.5 })
    rub(stage, { from: 260, to: 380, attack: 0.35, release: 0.6, gain: 0.14 })
    for (let wheel = 0; wheel < 4; wheel++) knock(stage, { at: 0.22 + wheel * 0.17 + around(0, 0.02), frequency: around(150, 16), release: 0.03, gain: 0.07 })
  },
  /** The catch of the slot takes a cartridge: it slides in, and a plastic case clicks against a spring. */
  cartridge: (stage) => {
    rub(stage, { from: 560, to: 700, attack: 0.01, release: 0.05, gain: 0.2 })
    knock(stage, { at: 0.03, frequency: around(240, 14), release: 0.035, gain: 0.34 })
    rub(stage, { at: 0.03, from: around(1300, 100), sharpness: 4, attack: 0.001, release: 0.014, gain: 0.3 })
    knock(stage, { at: 0.1, frequency: around(170, 10), release: 0.04, gain: 0.14 })
  },
  /** Two dull pushes against the post of the cart. */
  refusal: (stage) => {
    knock(stage, { frequency: 112, release: 0.08, gain: 0.45 })
    knock(stage, { at: 0.13, frequency: 96, release: 0.1, gain: 0.32 })
    rub(stage, { from: 230, sharpness: 2, attack: 0.003, release: 0.05, gain: 0.3 })
  },
}

/** Noise in a band of frequencies. */
function rub(stage: Stage, { at = 0, from, to = from, sharpness = 0.9, attack, release, gain }: Rub) {
  const { context, tokens } = stage
  // A part can start a little earlier than its sound, but not before the start of the audio.
  const start = Math.max(context.currentTime, stage.start + at)
  const end = start + attack + release
  const source = context.createBufferSource()
  source.buffer = stage.noise
  const band = context.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.value = sharpness
  const shift = vary(tokens)
  const limit = tokens['sound.brightness']
  band.frequency.setValueAtTime(Math.min(limit, from * shift), start)
  band.frequency.linearRampToValueAtTime(Math.min(limit, to * shift), end)
  source.connect(band).connect(envelope(stage, start, attack, release, gain * vary(tokens) * tokens['sound.friction']))
  // Each play starts at another place of the noise.
  source.start(start, Math.random() * (stage.noise.duration - 1), attack + release + 0.05)
}

/** A low tone that falls, as from a struck board. */
function knock(stage: Stage, { at = 0, frequency, release, gain }: Knock) {
  const { context, tokens } = stage
  // A part can start a little earlier than its sound, but not before the start of the audio.
  const start = Math.max(context.currentTime, stage.start + at)
  const tone = context.createOscillator()
  const shifted = frequency * vary(tokens)
  tone.frequency.setValueAtTime(shifted * 1.35, start)
  tone.frequency.exponentialRampToValueAtTime(shifted, start + release * 0.5)
  tone.connect(envelope(stage, start, 0.003, release, gain * vary(tokens) * tokens['sound.impact']))
  tone.start(start)
  tone.stop(start + release + 0.05)
}

function envelope({ context, output }: Stage, start: number, attack: number, release: number, gain: number): GainNode {
  const node = context.createGain()
  node.gain.setValueAtTime(0, start)
  node.gain.linearRampToValueAtTime(gain, start + attack)
  node.gain.setTargetAtTime(0, start + attack, release / 3.5)
  node.connect(output)
  return node
}

function vary(tokens: Tokens): number {
  return around(1, tokens['sound.variation'])
}

function around(value: number, spread: number): number {
  return value + (Math.random() * 2 - 1) * spread
}

/** Two seconds of noise with less energy at high frequencies, as the noise of soft materials has. */
export function createNoiseBuffer(context: BaseAudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
  const samples = buffer.getChannelData(0)
  let last = 0
  for (let index = 0; index < samples.length; index++) {
    last = last * 0.82 + (Math.random() * 2 - 1) * 0.36
    samples[index] = last
  }
  return buffer
}

/** No design and no number of sounds at the same time is louder than this. The full scale is 1. */
const CEILING = 0.5

/** All sounds go through one soft low-pass filter, one volume, and a limiter. */
export function createOutput(context: BaseAudioContext, tokens: Tokens): AudioNode {
  const filter = context.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = tokens['sound.brightness']
  filter.Q.value = 0.4
  const volume = context.createGain()
  volume.gain.value = tokens['sound.volume']
  const limiter = context.createWaveShaper()
  limiter.curve = limiterCurve()
  filter.connect(volume).connect(limiter).connect(context.destination)
  return filter
}

/** Quiet sounds pass without a change. Loud ones bend to the ceiling, so they don't click. */
export function limiterCurve(): Float32Array<ArrayBuffer> {
  const knee = CEILING * 0.6
  const room = CEILING - knee
  return Float32Array.from({ length: 2049 }, (_, index) => {
    const input = index / 1024 - 1
    const size = Math.abs(input)
    return size <= knee ? input : Math.sign(input) * (knee + room * Math.tanh((size - knee) / room))
  })
}
