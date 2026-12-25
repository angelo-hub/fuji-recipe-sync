// The recipe model. Field names and values match the firmware's data/recipes.json
// and docs/protocol.md exactly, so a Recipe goes over the wire as is.

export const FILMS = [
  'Provia',
  'Velvia',
  'Astia',
  'Pro Neg Hi',
  'Pro Neg Std',
  'Monochrome',
  'Mono+Ye',
  'Mono+R',
  'Mono+G',
  'Sepia',
  'Classic Chrome',
  'Acros',
  'Acros+Ye',
  'Acros+R',
  'Acros+G',
  'Eterna',
  'Classic Neg',
  'Eterna Bleach',
  'Nostalgic Neg',
  'Reala Ace',
] as const
export type Film = (typeof FILMS)[number]

/** Films the camera treats as monochrome: Color Chrome, FX Blue, colour and WB shift do not apply. */
export const MONO_FILMS: ReadonlySet<Film> = new Set<Film>([
  'Monochrome',
  'Mono+Ye',
  'Mono+R',
  'Mono+G',
  'Sepia',
  'Acros',
  'Acros+Ye',
  'Acros+R',
  'Acros+G',
])

export const GRAINS = ['off', 'weak-small', 'strong-small', 'weak-large', 'strong-large'] as const
export type Grain = (typeof GRAINS)[number]

export const LEVELS = ['off', 'weak', 'strong'] as const
export type Level = (typeof LEVELS)[number]

export const WB_MODES = [
  'auto',
  'auto-white',
  'auto-ambience',
  'daylight',
  'shade',
  'incandescent',
  'fluor1',
  'fluor2',
  'fluor3',
  'underwater',
] as const
export type WbMode = (typeof WB_MODES)[number]
/** A named white balance, or a colour temperature in Kelvin. */
export type WhiteBalance = WbMode | number

export const DR_VALUES = [100, 200, 400] as const
export type DynamicRange = (typeof DR_VALUES)[number]

export interface Recipe {
  name: string
  film: Film
  grain?: Grain
  color_chrome?: Level
  fx_blue?: Level
  wb?: WhiteBalance
  /** [red, blue], each -9..9. */
  wb_shift?: [number, number]
  /** 0 or missing leaves the camera's DR setting alone. */
  dr?: DynamicRange | 0
  highlight?: number
  shadow?: number
  color?: number
  sharpness?: number
  nr?: number
  clarity?: number
  /**
   * How the recipe is meant to be shot. A custom slot can't hold these, so the
   * remote never writes them; they travel with the recipe for you to set.
   */
  shoot?: Shooting
}

export const DR_PRIORITIES = ['off', 'weak', 'strong', 'auto'] as const
export type DrPriority = (typeof DR_PRIORITIES)[number]

/** ISO: Auto with an optional range, or one fixed value (min === max). */
export interface IsoSetting {
  auto: boolean
  min?: number
  max?: number
}

export interface Shooting {
  iso?: IsoSetting
  /** Exposure compensation in EV, [from, to]; equal for a single value. Thirds are 0.33 / 0.67. */
  ev?: [number, number]
  /** D-Range Priority. When on, the camera locks dynamic range and tone. */
  dr_priority?: DrPriority
}

/** ISO values the X-M5 offers, extended range included. */
export const ISO_STEPS = [
  64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200,
  4000, 5000, 6400, 8000, 10000, 12800, 25600, 51200,
] as const
export const EV_RANGE = { min: -5, max: 5 } as const

/** EV snapped to the camera's 1/3 stops, stored with two decimals (0.33, 0.67). */
export function snapEv(v: number): number {
  return Math.round(Math.round(v * 3) * (100 / 3)) / 100
}

/** Settings a custom slot holds: every recipe field except `shoot`. */
export type SlotSettings = Required<Omit<Recipe, 'shoot'>>

export function hasShooting(s: Shooting | undefined): s is Shooting {
  return (
    s !== undefined && (s.iso !== undefined || s.ev !== undefined || s.dr_priority !== undefined)
  )
}

/** Numeric tone fields with their range and step, for steppers and validation. */
export const TONES = {
  highlight: { min: -2, max: 4, step: 0.5, label: 'Highlight' },
  shadow: { min: -2, max: 4, step: 0.5, label: 'Shadow' },
  color: { min: -4, max: 4, step: 1, label: 'Color' },
  sharpness: { min: -4, max: 4, step: 1, label: 'Sharpness' },
  nr: { min: -4, max: 4, step: 1, label: 'Noise reduction' },
  clarity: { min: -5, max: 5, step: 1, label: 'Clarity' },
} as const
export type ToneKey = keyof typeof TONES

export const WB_SHIFT_RANGE = { min: -9, max: 9 } as const
export const KELVIN_RANGE = { min: 2500, max: 10000, step: 10 } as const

/** Characters of the name the camera keeps (printable ASCII). */
export const CAMERA_NAME_MAX = 14
/** Recipes the remote stores. */
export const LIBRARY_MAX = 32
/** Custom slots the remote manages. */
export const SLOTS = [1, 2, 3] as const
export type Slot = (typeof SLOTS)[number]

export function isMono(film: Film): boolean {
  return MONO_FILMS.has(film)
}

/** A complete recipe with every optional field filled with the camera's neutral value. */
export function withDefaults(r: Recipe): SlotSettings {
  return {
    name: r.name,
    film: r.film,
    grain: r.grain ?? 'off',
    color_chrome: r.color_chrome ?? 'off',
    fx_blue: r.fx_blue ?? 'off',
    wb: r.wb ?? 'auto',
    wb_shift: r.wb_shift ?? [0, 0],
    dr: r.dr ?? 0,
    highlight: r.highlight ?? 0,
    shadow: r.shadow ?? 0,
    color: r.color ?? 0,
    sharpness: r.sharpness ?? 0,
    nr: r.nr ?? 0,
    clarity: r.clarity ?? 0,
  }
}

/** A new recipe to start editing from. */
export function blankRecipe(name = 'New recipe'): Recipe {
  return withDefaults({ name, film: 'Provia' })
}

/** Only what a custom slot holds: monochrome films drop the colour-only fields. */
function slotOnly(r: Recipe): Recipe {
  const full = withDefaults(r)
  if (!isMono(full.film)) return full
  const { color_chrome: _cc, fx_blue: _fx, wb_shift: _ws, color: _c, ...mono } = full
  return mono
}

/**
 * The recipe as it goes over the wire: monochrome films drop the colour-only
 * fields (the firmware skips them anyway) so a read-back compares equal. Shooting
 * notes are kept when there are any.
 */
export function normalize(r: Recipe): Recipe {
  const out = slotOnly(r)
  return hasShooting(r.shoot) ? { ...out, shoot: r.shoot } : out
}

/** True when two recipes would put the same settings on the camera (names compared as the camera stores them). */
export function sameSettings(a: Recipe, b: Recipe): boolean {
  const x = slotOnly(a)
  const y = slotOnly(b)
  return (
    cameraName(x.name) === cameraName(y.name) &&
    JSON.stringify({ ...x, name: '' }) === JSON.stringify({ ...y, name: '' })
  )
}

/** The slot name the camera will show for this recipe name. */
export function cameraName(name: string): string {
  return name
    .replace(/[^\x20-\x7e]/g, '')
    .trim()
    .slice(0, CAMERA_NAME_MAX)
}
