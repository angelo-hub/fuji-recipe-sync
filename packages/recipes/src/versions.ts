import { describe, describeShooting } from './format.ts'
import { CAMERA_NAME_MAX, cameraName, normalize, type Recipe } from './recipe.ts'

// Recipe history and forks. Every save adds a version, whoever made the change
// (you in the editor, the assistant, a restore), so any edit can be compared and
// rolled back. A fork is a new library recipe that remembers where it came from.

/** Who made a version. `original` is the recipe as it was before history began. */
export type VersionAuthor = 'original' | 'you' | 'assistant' | 'restore' | 'fork'

export interface RecipeVersion {
  id: string
  /** Milliseconds since the epoch. */
  at: number
  recipe: Recipe
  author: VersionAuthor
  /** What changed, in words: the assistant's reply, "Restored from …". */
  note?: string
  /** Camera id this version was adapted for (the adapt tool), if any. */
  adaptedFor?: string
}

/** Where a fork came from. */
export interface ForkOrigin {
  /** Library id of the recipe it was forked from (it may since have been deleted). */
  id: string
  name: string
  versionId?: string
}

/** Versions kept per recipe: the first one and the newest. */
export const HISTORY_MAX = 30

function same(a: Recipe, b: Recipe): boolean {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b))
}

/**
 * Appends a version for `recipe`. When there is no history yet, `previous` (the
 * recipe before this save) becomes the first, `original` version. Saving a recipe
 * identical to the newest version adds nothing, unless it is a restore. Past HISTORY_MAX the oldest
 * versions after the first are dropped, so the starting point is never lost.
 */
export function commitVersion(
  history: readonly RecipeVersion[],
  recipe: Recipe,
  meta: { id: string; at: number; author: VersionAuthor; note?: string; adaptedFor?: string },
  previous?: Recipe,
): RecipeVersion[] {
  const out = [...history]
  if (out.length === 0 && previous !== undefined && !same(previous, recipe)) {
    out.push({ id: `${meta.id}-0`, at: meta.at, recipe: normalize(previous), author: 'original' })
  }
  const last = out[out.length - 1]
  // A save that changes nothing adds nothing, except a restore: restoring an
  // older version equal to the current one is still recorded, as promised.
  if (
    last !== undefined &&
    meta.author !== 'restore' &&
    same(last.recipe, recipe) &&
    last.adaptedFor === meta.adaptedFor
  )
    return out
  out.push({
    id: meta.id,
    at: meta.at,
    recipe: normalize(recipe),
    author: meta.author,
    ...(meta.note !== undefined && meta.note !== '' ? { note: meta.note } : {}),
    ...(meta.adaptedFor !== undefined ? { adaptedFor: meta.adaptedFor } : {}),
  })
  if (out.length > HISTORY_MAX) out.splice(1, out.length - HISTORY_MAX)
  return out
}

/** One setting that differs between two recipes, as the recipe screen shows it. */
export interface RecipeChange {
  label: string
  /** Empty when the setting did not apply before (e.g. Color for a monochrome film). */
  from: string
  to: string
}

/** The settings that differ from `a` to `b`, in menu order; the name first. */
export function diffRecipes(a: Recipe, b: Recipe): RecipeChange[] {
  const out: RecipeChange[] = []
  if (a.name.trim() !== b.name.trim()) out.push({ label: 'Name', from: a.name, to: b.name })
  const before = new Map([...describe(a), ...describeShooting(a)].map((l) => [l.label, l.value]))
  const after = [...describe(b), ...describeShooting(b)]
  const seen = new Set<string>()
  for (const line of after) {
    seen.add(line.label)
    const from = before.get(line.label) ?? ''
    if (from !== line.value) out.push({ label: line.label, from, to: line.value })
  }
  for (const [label, from] of before) {
    if (!seen.has(label)) out.push({ label, from, to: '' })
  }
  return out
}

/**
 * A name for a fork of `name` that no recipe in `taken` uses, and that stays
 * distinct on the camera (which keeps 14 characters): "Kodachrome 2",
 * "Classic Neg L 3" for a long name.
 */
export function forkName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => cameraName(t).toLowerCase()))
  const base = name.trim().replace(/\s+\d+$/, '')
  for (let n = 2; n < 100; n++) {
    const suffix = ` ${n}`
    const fits = base.slice(0, CAMERA_NAME_MAX - suffix.length).trimEnd()
    const candidate = `${fits}${suffix}`
    if (!used.has(cameraName(candidate).toLowerCase())) return candidate
  }
  return `${base} copy`
}

/**
 * `name` if the camera would show it differently from every name in `taken`
 * (first 14 characters, case ignored), otherwise a numbered fork name of it.
 * Names may be longer than the camera keeps; only what it shows must differ.
 */
export function uniqueName(name: string, taken: readonly string[]): string {
  const trimmed = name.trim()
  const shown = cameraName(trimmed).toLowerCase()
  const clash = shown === '' || taken.some((t) => cameraName(t).toLowerCase() === shown)
  return clash ? forkName(trimmed === '' ? 'New recipe' : trimmed, taken) : trimmed
}
