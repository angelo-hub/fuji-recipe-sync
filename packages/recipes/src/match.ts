import type { FujiShot } from './fujiExif.ts'
import { formatSigned, grainLabel, levelLabel, wbLabel } from './format.ts'
import { MONO_FILMS, withDefaults, type Recipe, type SlotSettings } from './recipe.ts'

// Which library recipe a photo was shot with, judged only by the look a custom
// slot holds. ISO, shutter, aperture and exposure compensation change shot to
// shot, so they never count. Dynamic range is compared to the DR you set, and a
// lower DR is accepted: the camera can't use DR200/400 below their minimum ISO.

export interface LookDiff {
  field: keyof SlotSettings
  label: string
  /** What the recipe says, and what the photo recorded, both formatted. */
  want: string
  got: string
}

export type MatchKind = 'exact' | 'close'

export interface RecipeMatch {
  kind: MatchKind
  diffs: LookDiff[]
}

/** Up to this many differing settings still counts as "close" (a quick tweak on the camera). */
export const CLOSE_LIMIT = 2

const LABEL: Partial<Record<keyof SlotSettings, string>> = {
  grain: 'Grain',
  color_chrome: 'Color Chrome',
  fx_blue: 'Color Chrome FX Blue',
  wb: 'White balance',
  wb_shift: 'WB shift',
  dr: 'Dynamic range',
  highlight: 'Highlight',
  shadow: 'Shadow',
  color: 'Color',
  sharpness: 'Sharpness',
  nr: 'Noise reduction',
  clarity: 'Clarity',
}

/**
 * The lowest ISO each DR works at. Bodies with a base ISO of 125 (40 MP) allow
 * 250 and 500, those at 160 need 320 and 640; the higher is used so either fits.
 */
const DR_MIN_ISO: Record<100 | 200 | 400, number> = { 100: 0, 200: 320, 400: 640 }

const signed = formatSigned
const shift = ([r, b]: [number, number]): string => `R${signed(r)} B${signed(b)}`

/**
 * How a photo compares with one recipe: null when the film simulation differs
 * (a different recipe altogether) or more than CLOSE_LIMIT settings differ.
 */
export function compareShot(shot: FujiShot, recipe: Recipe): RecipeMatch | null {
  if (shot.film === undefined || shot.film !== recipe.film) return null
  const r = withDefaults(recipe)
  const mono = MONO_FILMS.has(r.film)
  const diffs: LookDiff[] = []
  const add = (field: keyof SlotSettings, want: string, got: string): void => {
    diffs.push({ field, label: LABEL[field] ?? field, want, got })
  }

  // Settings the photo doesn't record (older bodies) are skipped, not counted.
  if (shot.grain !== undefined && shot.grain !== r.grain)
    add('grain', grainLabel(r.grain), grainLabel(shot.grain))
  if (!mono) {
    if (shot.color_chrome !== undefined && shot.color_chrome !== r.color_chrome)
      add('color_chrome', levelLabel(r.color_chrome), levelLabel(shot.color_chrome))
    if (shot.fx_blue !== undefined && shot.fx_blue !== r.fx_blue)
      add('fx_blue', levelLabel(r.fx_blue), levelLabel(shot.fx_blue))
    if (shot.color !== undefined && shot.color !== r.color)
      add('color', signed(r.color), signed(shot.color))
  }
  if (shot.wb !== undefined && shot.wb !== r.wb) add('wb', wbLabel(r.wb), wbLabel(shot.wb))
  if (
    !mono &&
    shot.wb_shift !== undefined &&
    (shot.wb_shift[0] !== r.wb_shift[0] || shot.wb_shift[1] !== r.wb_shift[1])
  )
    add('wb_shift', shift(r.wb_shift), shift(shot.wb_shift))
  for (const k of ['highlight', 'shadow', 'sharpness', 'nr', 'clarity'] as const) {
    const v = shot[k]
    if (v !== undefined && v !== r[k]) add(k, signed(r[k]), signed(v))
  }
  // DR: 0 in a recipe leaves the camera's DR alone. D-Range Priority overrides it.
  // A lower DR only counts as the same when the ISO was below that DR's minimum.
  if (r.dr !== 0 && shot.dr_priority !== true) {
    if (shot.dr_setting === 'auto') add('dr', `DR${r.dr}`, 'Auto')
    else if (shot.dr !== undefined && shot.dr !== r.dr) {
      const tooLowIso = shot.dr < r.dr && shot.iso !== undefined && shot.iso < DR_MIN_ISO[r.dr]
      if (!tooLowIso) add('dr', `DR${r.dr}`, `DR${shot.dr}`)
    }
  }

  if (diffs.length > CLOSE_LIMIT) return null
  return { kind: diffs.length === 0 ? 'exact' : 'close', diffs }
}

export interface Candidate<T> {
  item: T
  match: RecipeMatch
}

/** Library items whose look fits the photo, exact matches first, then fewest differences. */
export function matchShot<T extends { recipe: Recipe }>(
  shot: FujiShot,
  items: readonly T[],
): Candidate<T>[] {
  const out: Candidate<T>[] = []
  for (const item of items) {
    const match = compareShot(shot, item.recipe)
    if (match !== null) out.push({ item, match })
  }
  return out.sort((a, b) => a.match.diffs.length - b.match.diffs.length)
}

// ------------------------------------------------------------ looks to recipes

/** The settings that make a look, as one comparable string (DR left out: it moves with ISO). */
export function lookKey(shot: FujiShot): string | null {
  if (shot.film === undefined) return null
  const mono = MONO_FILMS.has(shot.film)
  return JSON.stringify([
    shot.film,
    shot.grain,
    mono ? null : shot.color_chrome,
    mono ? null : shot.fx_blue,
    mono ? null : shot.color,
    shot.wb_custom !== undefined ? `custom${shot.wb_custom}` : shot.wb,
    mono ? null : shot.wb_shift,
    shot.highlight,
    shot.shadow,
    shot.sharpness,
    shot.nr,
    shot.clarity,
  ])
}

export interface Look<T> {
  key: string
  /** A recipe with the look's settings, named after its film. */
  recipe: Recipe
  /** Custom white balance slot, which a recipe can't hold: the photos don't record its Kelvin. */
  wbCustom?: number
  items: T[]
}

/**
 * Groups photos by look and writes each look as a recipe. Settings a photo
 * doesn't record stay out (the camera's defaults apply). Dynamic range is the
 * highest DR set by hand in the group, since the camera drops to a lower one
 * below its minimum ISO; Auto DR leaves it alone (0). Biggest groups first.
 */
export function groupLooks<T>(items: readonly T[], shotOf: (item: T) => FujiShot): Look<T>[] {
  const looks = new Map<string, Look<T>>()
  for (const item of items) {
    const shot = shotOf(item)
    const key = lookKey(shot)
    if (key === null || shot.film === undefined) continue
    let look = looks.get(key)
    if (look === undefined) {
      const mono = MONO_FILMS.has(shot.film)
      const recipe: Recipe = { name: shot.film, film: shot.film, dr: 0 }
      if (shot.grain !== undefined) recipe.grain = shot.grain
      if (!mono) {
        if (shot.color_chrome !== undefined) recipe.color_chrome = shot.color_chrome
        if (shot.fx_blue !== undefined) recipe.fx_blue = shot.fx_blue
        if (shot.color !== undefined) recipe.color = shot.color
        if (shot.wb_shift !== undefined) recipe.wb_shift = shot.wb_shift
      }
      if (shot.wb !== undefined && shot.wb_custom === undefined) recipe.wb = shot.wb
      for (const k of ['highlight', 'shadow', 'sharpness', 'nr', 'clarity'] as const) {
        const v = shot[k]
        if (v !== undefined) recipe[k] = v
      }
      look = {
        key,
        recipe,
        items: [],
        ...(shot.wb_custom !== undefined ? { wbCustom: shot.wb_custom } : {}),
      }
      looks.set(key, look)
    }
    if (shot.dr_setting === 'manual' && shot.dr_priority !== true && shot.dr !== undefined)
      look.recipe.dr = Math.max(look.recipe.dr ?? 0, shot.dr) as Recipe['dr']
    look.items.push(item)
  }
  return [...looks.values()].sort((a, b) => b.items.length - a.items.length)
}
