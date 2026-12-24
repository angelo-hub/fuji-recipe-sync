import {
  DR_PRIORITIES,
  DR_VALUES,
  EV_RANGE,
  ISO_STEPS,
  FILMS,
  GRAINS,
  KELVIN_RANGE,
  LEVELS,
  TONES,
  WB_MODES,
  WB_SHIFT_RANGE,
  type Film,
  snapEv,
  type Recipe,
  type Shooting,
  type ToneKey,
} from './recipe.ts'

export type ParseResult = { ok: true; recipe: Recipe } | { ok: false; errors: string[] }

function pick<T extends string>(list: readonly T[], value: unknown): T | undefined {
  if (typeof value !== 'string') return undefined
  const lower = value.trim().toLowerCase()
  return list.find((v) => v.toLowerCase() === lower)
}

function onStep(value: number, min: number, max: number, step: number): boolean {
  if (value < min || value > max) return false
  const n = (value - min) / step
  return Math.abs(n - Math.round(n)) < 1e-6
}

/**
 * Reads a recipe from untrusted JSON (an import, the device's reply). Film, grain and
 * white-balance names are matched case-insensitively, like the firmware does; the
 * result uses the canonical spelling. Out-of-range values are errors, not clamped.
 */
export function parseRecipe(input: unknown): ParseResult {
  const errors: string[] = []
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, errors: ['not an object'] }
  }
  const o = input as Record<string, unknown>

  const name = typeof o.name === 'string' ? o.name.trim() : ''
  if (name === '') errors.push('name is missing')

  // The firmware also accepts "Eterna Bleach Bypass".
  const filmRaw =
    typeof o.film === 'string' && /^eterna bleach bypass$/i.test(o.film.trim())
      ? 'Eterna Bleach'
      : o.film
  const film = pick(FILMS, filmRaw) as Film | undefined
  if (film === undefined) errors.push(`unknown film "${String(o.film)}"`)

  const recipe: Recipe = { name, film: film ?? 'Provia' }

  if (o.grain !== undefined) {
    const g = pick(GRAINS, o.grain)
    if (g === undefined) errors.push(`unknown grain "${String(o.grain)}"`)
    else recipe.grain = g
  }
  for (const key of ['color_chrome', 'fx_blue'] as const) {
    if (o[key] === undefined) continue
    const l = pick(LEVELS, o[key])
    if (l === undefined) errors.push(`${key} must be off, weak or strong`)
    else recipe[key] = l
  }

  if (o.wb !== undefined) {
    if (typeof o.wb === 'number') {
      if (!onStep(o.wb, KELVIN_RANGE.min, KELVIN_RANGE.max, KELVIN_RANGE.step))
        errors.push(`white balance ${o.wb}K is outside ${KELVIN_RANGE.min}–${KELVIN_RANGE.max}K`)
      else recipe.wb = o.wb
    } else {
      const wb = pick(WB_MODES, o.wb)
      if (wb === undefined) errors.push(`unknown white balance "${String(o.wb)}"`)
      else recipe.wb = wb
    }
  }

  if (o.wb_shift !== undefined) {
    const s = o.wb_shift
    if (
      !Array.isArray(s) ||
      s.length !== 2 ||
      !s.every(
        (v) =>
          Number.isInteger(v) &&
          (v as number) >= WB_SHIFT_RANGE.min &&
          (v as number) <= WB_SHIFT_RANGE.max,
      )
    )
      errors.push('wb_shift must be [red, blue], whole numbers -9..9')
    else recipe.wb_shift = [s[0] as number, s[1] as number]
  }

  if (o.dr !== undefined && o.dr !== 0) {
    const dr = DR_VALUES.find((v) => v === o.dr)
    if (dr === undefined) errors.push('dr must be 100, 200 or 400')
    else recipe.dr = dr
  }

  for (const key of Object.keys(TONES) as ToneKey[]) {
    const v = o[key]
    if (v === undefined) continue
    const t = TONES[key]
    if (typeof v !== 'number' || !onStep(v, t.min, t.max, t.step))
      errors.push(`${key} must be ${t.min}..${t.max} in steps of ${t.step}`)
    else recipe[key] = v
  }

  if (o.shoot !== undefined) {
    const shoot = parseShooting(o.shoot, errors)
    if (shoot !== undefined) recipe.shoot = shoot
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, recipe }
}

const isIso = (v: unknown): v is number => ISO_STEPS.some((s) => s === v)
const isEv = (v: unknown): v is number =>
  typeof v === 'number' && v >= EV_RANGE.min && v <= EV_RANGE.max && snapEv(v) === v

function parseShooting(input: unknown, errors: string[]): Shooting | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    errors.push('shoot must be an object')
    return undefined
  }
  const o = input as Record<string, unknown>
  const out: Shooting = {}

  if (o.iso !== undefined) {
    const iso = o.iso as Record<string, unknown> | null
    const ok =
      typeof iso === 'object' &&
      iso !== null &&
      typeof iso.auto === 'boolean' &&
      (iso.min === undefined || isIso(iso.min)) &&
      (iso.max === undefined || isIso(iso.max)) &&
      (iso.auto || iso.min !== undefined) &&
      (iso.min === undefined || iso.max === undefined || (iso.min as number) <= (iso.max as number))
    if (!ok) errors.push('shoot.iso must be {auto, min?, max?} with ISO values the camera offers')
    else {
      out.iso = { auto: iso.auto as boolean }
      if (iso.min !== undefined) out.iso.min = iso.min as number
      if (iso.max !== undefined) out.iso.max = iso.max as number
    }
  }

  if (o.ev !== undefined) {
    const ev = o.ev
    const [from, to] = Array.isArray(ev) && ev.length === 2 ? ev : []
    if (!isEv(from) || !isEv(to) || from > to)
      errors.push(`shoot.ev must be [from, to] in 1/3 stops, ${EV_RANGE.min}..+${EV_RANGE.max}`)
    else out.ev = [from, to]
  }

  if (o.dr_priority !== undefined) {
    const p = pick(DR_PRIORITIES, o.dr_priority)
    if (p === undefined) errors.push('shoot.dr_priority must be off, weak, strong or auto')
    else out.dr_priority = p
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export interface LibraryParse {
  recipes: Recipe[]
  /** One line per recipe that was skipped, e.g. `"Mono Punch": unknown film "Acros R"`. */
  skipped: string[]
}

/** Reads a library file: `{"recipes": [...]}` (the firmware's recipes.json) or a bare array. */
export function parseLibrary(input: unknown): LibraryParse {
  const list = Array.isArray(input)
    ? input
    : typeof input === 'object' &&
        input !== null &&
        Array.isArray((input as { recipes?: unknown }).recipes)
      ? (input as { recipes: unknown[] }).recipes
      : null
  if (list === null) return { recipes: [], skipped: ['no "recipes" list in the file'] }
  const recipes: Recipe[] = []
  const skipped: string[] = []
  list.forEach((item, i) => {
    const r = parseRecipe(item)
    if (r.ok) recipes.push(r.recipe)
    else {
      const label =
        typeof item === 'object' &&
        item !== null &&
        typeof (item as { name?: unknown }).name === 'string'
          ? `"${(item as { name: string }).name}"`
          : `#${i + 1}`
      skipped.push(`${label}: ${r.errors.join(', ')}`)
    }
  })
  return { recipes, skipped }
}
