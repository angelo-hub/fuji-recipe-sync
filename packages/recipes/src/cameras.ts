import { FILMS, type Film, type Recipe } from './recipe.ts'

// What each camera can do with a recipe. Recipe sites group recipes by sensor /
// processor generation ("X-Trans V recipes"), so profiles carry that family too.
// Lists follow Fujifilm's spec pages with current firmware; a profile only says
// what the camera offers, not whether the remote has been tested on it.

export type Family = 'X-Trans V' | 'X-Trans IV'

export interface CameraProfile {
  /** Stable id, also the setting's stored value. */
  id: string
  /** As the camera reports it over USB (PTP device info), e.g. "X-M5". */
  name: string
  family: Family
  films: readonly Film[]
  clarity: boolean
  /** Custom setting slots the camera has (the remote manages C1–C3). */
  slots: number
  /** Shown under the picker, e.g. what needs a firmware update. */
  note?: string
}

const ALL_FILMS = FILMS
const WITHOUT = (...missing: Film[]): readonly Film[] => FILMS.filter((f) => !missing.includes(f))

const X_TRANS_IV = WITHOUT('Nostalgic Neg', 'Reala Ace')

export const CAMERAS: readonly CameraProfile[] = [
  { id: 'x-m5', name: 'X-M5', family: 'X-Trans V', films: ALL_FILMS, clarity: true, slots: 7 },
  { id: 'x100vi', name: 'X100VI', family: 'X-Trans V', films: ALL_FILMS, clarity: true, slots: 7 },
  { id: 'x-t50', name: 'X-T50', family: 'X-Trans V', films: ALL_FILMS, clarity: true, slots: 7 },
  { id: 'x-e5', name: 'X-E5', family: 'X-Trans V', films: ALL_FILMS, clarity: true, slots: 7 },
  ...(['X-T5', 'X-H2', 'X-H2S', 'X-S20'] as const).map((name): CameraProfile => ({
    id: name.toLowerCase(),
    name,
    family: 'X-Trans V',
    films: ALL_FILMS,
    clarity: true,
    slots: 7,
    note: 'Reala Ace needs the latest camera firmware.',
  })),
  ...(['X100V', 'X-T4', 'X-S10', 'X-E4', 'X-T30 II'] as const).map((name): CameraProfile => ({
    id: name.toLowerCase().replace(/ /g, '-'),
    name,
    family: 'X-Trans IV',
    films: X_TRANS_IV,
    clarity: true,
    slots: 7,
  })),
  {
    id: 'x-pro3',
    name: 'X-Pro3',
    family: 'X-Trans IV',
    films: WITHOUT('Nostalgic Neg', 'Reala Ace', 'Eterna Bleach'),
    clarity: true,
    slots: 7,
  },
]

export const DEFAULT_CAMERA = CAMERAS[0]!

const key = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, '')

export function cameraById(id: string | undefined): CameraProfile | undefined {
  return CAMERAS.find((c) => c.id === id)
}

/** The profile for a model name as the camera or a recipe title spells it ("X100VI", "x-t30 ii"). */
export function cameraByModel(model: string | undefined): CameraProfile | undefined {
  if (model === undefined) return undefined
  const k = key(model.replace(/^fujifilm\s*/i, ''))
  return CAMERAS.find((c) => key(c.name) === k)
}

export type Fit = 'fits' | 'older' | 'newer' | 'unknown'

/**
 * The generation a recipe's camera label names ("X-T5 (X-Trans V)", "X100F"):
 * a family, 'older' for bodies before X-Trans IV, undefined when it says nothing.
 */
export function sourceFamily(label: string | null | undefined): Family | 'older' | undefined {
  if (label === undefined || label === null || label === '') return undefined
  const name = label.replace(/\s*\(.*\)\s*$/, '')
  const model = cameraByModel(name)
  if (model !== undefined) return model.family
  if (IV_MODELS.has(key(name))) return 'X-Trans IV'
  if (/x-?trans\s*v\b/i.test(label)) return 'X-Trans V'
  if (/x-?trans\s*iv\b/i.test(label)) return 'X-Trans IV'
  if (/x-?trans\s*(iii|ii|i)\b/i.test(label) || OLDER_MODELS.has(key(name))) return 'older'
  return undefined
}

/**
 * How a recipe written for `camera` (a site's camera label, e.g. "X-T5 (X-Trans V)")
 * suits `mine`. Older-generation recipes usually work on newer bodies; newer ones
 * may use films or settings the camera lacks.
 */
export function fitOf(label: string | null | undefined, mine: CameraProfile): Fit {
  if (label === undefined || label === null || label === '') return 'unknown'
  const family = sourceFamily(label)
  if (family === 'older') return 'older'
  if (family !== undefined) return compare(family, mine.family)
  const name = label.replace(/\s*\(.*\)\s*$/, '')
  // A model the app doesn't know is almost always a new one (recipe sites follow
  // new releases); a bare "X-Trans" says nothing.
  return /^x-?[a-z]*\d/i.test(name.trim()) ? 'newer' : 'unknown'
}

/**
 * X-Trans IV bodies without a profile of their own, or that titles shorten
 * ("Fujifilm X-T30 II" reads as X-T30).
 */
const IV_MODELS = new Set(['X-T3', 'X-T30', 'X-Pro3', 'X100V', 'X-T4', 'X-S10', 'X-E4'].map(key))

/** Bodies before X-Trans IV that recipe sites still write for. */
const OLDER_MODELS = new Set(
  ['X-H1', 'X-Pro2', 'X-E3', 'X100F', 'X-T2', 'X-T20', 'X-E2', 'X100T'].map(key),
)

const RANK: Record<Family, number> = { 'X-Trans IV': 4, 'X-Trans V': 5 }

function compare(theirs: Family, mine: Family): Fit {
  return RANK[theirs] === RANK[mine] ? 'fits' : RANK[theirs] < RANK[mine] ? 'older' : 'newer'
}

export interface FitIssue {
  level: 'error' | 'warn'
  text: string
}

/** What a camera can't do with a recipe; empty when it writes as is. */
export function recipeIssues(r: Recipe, camera: CameraProfile): FitIssue[] {
  const out: FitIssue[] = []
  if (!camera.films.includes(r.film))
    out.push({ level: 'error', text: `${camera.name} doesn't have the ${r.film} film simulation` })
  if (!camera.clarity && (r.clarity ?? 0) !== 0)
    out.push({ level: 'warn', text: `${camera.name} has no Clarity setting; it will be skipped` })
  return out
}
