const HEAT_SECONDS = 0.055
const COOL_SECONDS = 0.11
/** The light grows much faster than the temperature. */
const LIGHT_POWER = 6
/** Less light than this isn't visible beside the light of the night. */
const DARK = 0.004
/** The heat of the wire with `DARK`. */
const COLD = DARK ** (1 / LIGHT_POWER)

/**
 * The wire in the bulb. The current heats it in about a fifth of a second. Without the current, it cools by its own
 * radiation: fast while it is white, and slowly while it is red. So the light goes away with a long tail.
 */
export class Filament {
  isOn = false
  private readonly pace: number
  /** 1 is the temperature with the current. */
  heat = 0

  /** @param pace 1 is a usual bulb, and a larger number is a slower one */
  constructor(pace = 1) {
    this.pace = pace
  }

  /** The light of the wire, from 0 to 1. */
  get light(): number {
    return Math.max(0, (this.heat ** LIGHT_POWER - DARK) / (1 - DARK))
  }

  /** The glow that the eye sees in the wire itself, from 0 to 1. It is still orange and red when it lights nothing anymore. */
  get ember(): number {
    return Math.max(0, (this.heat - COLD) / (1 - COLD)) ** 2.4
  }

  jump() {
    this.heat = Number(this.isOn)
  }

  /** Returns `false` when the temperature doesn't change anymore. */
  step(seconds: number): boolean {
    if (this.heat === Number(this.isOn)) return false
    if (this.isOn) this.heat = 1 - (1 - this.heat) * Math.exp(-seconds / (HEAT_SECONDS * this.pace))
    else this.heat = (this.heat ** -3 + seconds / (COOL_SECONDS * this.pace)) ** (-1 / 3)
    if (this.isOn ? this.heat > 0.9995 : this.light === 0) this.jump()
    return true
  }
}
