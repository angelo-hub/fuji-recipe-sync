import {
  CAMERA_NAME_MAX,
  DR_PRIORITIES,
  EV_RANGE,
  ISO_STEPS,
  KELVIN_RANGE,
  TONES,
  WB_SHIFT_RANGE,
  snapEv,
  type DrPriority,
  type Film,
  type Grain,
  type IsoSetting,
  type Level,
  type Recipe,
  type ToneKey,
  type WbMode,
} from './recipe.ts'
import { parseRecipe } from './validate.ts'

// Reads a recipe from the way recipe sites write them: one "Label: value" line
// per setting, e.g.
//
//   Film Simulation: Classic Chrome
//   Grain Effect: Strong, Small
//   White Balance: 5200K, +1 Red & -6 Blue
//   Dynamic Range: DR400
//   Highlight: -1.5
//
// Works on plain text (pasted) and on HTML (a fetched page): htmlToText turns
// the page into lines first. ISO, exposure compensation and D-Range Priority are
// kept in `shoot` (the remote shows them; a slot can't hold them). Other settings
// a slot cannot hold (toning, Area Optimal DR…) are reported as notes, not errors.

export interface TextImport {
  /** The recipe, when at least the film simulation was found. */
  recipe: Recipe | null
  /** Settings that were adjusted or ignored, one line each, for the user to read. */
  notes: string[]
  /** How many setting lines were recognised. */
  matched: number
}

// ---------------------------------------------------------------- HTML → text

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  minus: '−',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
}

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const n =
        code[1] === 'x' || code[1] === 'X'
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10)
      return Number.isFinite(n) ? String.fromCodePoint(n) : m
    }
    return ENTITIES[code.toLowerCase()] ?? m
  })
}

/** Page HTML as text, one line per paragraph, list item or <br>. */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|li|div|h[1-6]|tr|figcaption|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l !== '')
    .join('\n')
}

// ---------------------------------------------------------------- value parsing

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[−–]/g, '-')
    .replace(/[.’'"]/g, '')
    .replace(/\s*\+\s*/g, '+')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Site spellings of film simulations, normalised (see norm), to the camera's. */
const FILM_ALIASES: [RegExp, Film][] = [
  [/^provia|^standard/, 'Provia'],
  [/^velvia|^vivid/, 'Velvia'],
  [/^astia|^soft/, 'Astia'],
  [/^pro ?neg ?hi/, 'Pro Neg Hi'],
  [/^pro ?neg ?(std|standard)/, 'Pro Neg Std'],
  [/^classic chrome/, 'Classic Chrome'],
  [/^classic neg/, 'Classic Neg'],
  [/^nostalgic neg/, 'Nostalgic Neg'],
  [/^eterna bleach|^bleach bypass/, 'Eterna Bleach'],
  [/^eterna/, 'Eterna'],
  [/^reala/, 'Reala Ace'],
  [/^acros ?\+ ?ye|^acros ?\+ ?yellow/, 'Acros+Ye'],
  [/^acros ?\+ ?r/, 'Acros+R'],
  [/^acros ?\+ ?g/, 'Acros+G'],
  [/^acros/, 'Acros'],
  [/^(monochrome|mono) ?\+ ?ye|^(monochrome|mono) ?\+ ?yellow/, 'Mono+Ye'],
  [/^(monochrome|mono) ?\+ ?r/, 'Mono+R'],
  [/^(monochrome|mono) ?\+ ?g/, 'Mono+G'],
  [/^monochrome|^mono\b/, 'Monochrome'],
  [/^sepia/, 'Sepia'],
]

function film(v: string): Film | undefined {
  const n = norm(v)
  return FILM_ALIASES.find(([re]) => re.test(n))?.[1]
}

function level(v: string): Level | undefined {
  const n = norm(v)
  if (n.startsWith('off')) return 'off'
  if (n.startsWith('weak')) return 'weak'
  if (n.startsWith('strong')) return 'strong'
  return undefined
}

function grain(v: string): { grain?: Grain; note?: string } {
  const n = norm(v)
  const l = level(n)
  if (l === undefined) return {}
  if (l === 'off') return { grain: 'off' }
  if (n.includes('large')) return { grain: l === 'weak' ? 'weak-large' : 'strong-large' }
  if (n.includes('small')) return { grain: l === 'weak' ? 'weak-small' : 'strong-small' }
  // Older cameras have no grain size; Small is the same look.
  return {
    grain: l === 'weak' ? 'weak-small' : 'strong-small',
    note: `Grain "${v}" has no size; using Small`,
  }
}

/** First signed decimal number in the text, accepting "+1", "-1.5", "−2", "+1/2". */
function number(v: string): number | undefined {
  const m = /([+-]?)\s*(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+))?/.exec(v.replace(/[−–]/g, '-'))
  if (m === null) return undefined
  const sign = m[1] === '-' ? -1 : 1
  const value = m[3] !== undefined ? Number(m[2]) / Number(m[3]) : Number(m[2])
  return sign * value
}

const WB_NAMES: [RegExp, WbMode][] = [
  [/auto.*white/, 'auto-white'],
  [/auto.*ambience/, 'auto-ambience'],
  [/^auto/, 'auto'],
  [/daylight|fine|sunny/, 'daylight'],
  [/shade/, 'shade'],
  [/incandescent|tungsten/, 'incandescent'],
  [/fluorescent ?(light )?1|fluor ?1/, 'fluor1'],
  [/fluorescent ?(light )?2|fluor ?2/, 'fluor2'],
  [/fluorescent ?(light )?3|fluor ?3/, 'fluor3'],
  [/underwater/, 'underwater'],
]

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

function whiteBalance(v: string, notes: string[]): Pick<Recipe, 'wb' | 'wb_shift'> {
  const out: Pick<Recipe, 'wb' | 'wb_shift'> = {}
  const n = norm(v)
  const kelvin = /(\d{4,5})\s*k\b|kelvin\D*(\d{4,5})/.exec(n)
  if (kelvin !== null) {
    const k = Number(kelvin[1] ?? kelvin[2])
    const snapped = clamp(
      Math.round(k / KELVIN_RANGE.step) * KELVIN_RANGE.step,
      KELVIN_RANGE.min,
      KELVIN_RANGE.max,
    )
    if (snapped !== k)
      notes.push(`White balance ${k}K is outside the camera's range; using ${snapped}K`)
    out.wb = snapped
  } else {
    const named = WB_NAMES.find(([re]) => re.test(n))?.[1]
    if (named !== undefined) out.wb = named
    else if (/custom|measure/.test(n)) {
      out.wb = 'auto'
      notes.push('A custom (measured) white balance cannot be stored; using Auto')
    }
  }
  // "+1 Red & -6 Blue", "R:+1 B:-6", "+1R -6B"
  const red = /([+-]?\d+)\s*r(?:ed)?\b|\br(?:ed)?\s*:?\s*([+-]?\d+)/.exec(n)
  const blue = /([+-]?\d+)\s*b(?:lue)?\b|\bb(?:lue)?\s*:?\s*([+-]?\d+)/.exec(n)
  if (red !== null || blue !== null) {
    const r = Number(red?.[1] ?? red?.[2] ?? 0)
    const b = Number(blue?.[1] ?? blue?.[2] ?? 0)
    out.wb_shift = [
      clamp(r, WB_SHIFT_RANGE.min, WB_SHIFT_RANGE.max),
      clamp(b, WB_SHIFT_RANGE.min, WB_SHIFT_RANGE.max),
    ]
  }
  return out
}

function nearestIso(v: number): number {
  return ISO_STEPS.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a))
}

/** "Auto, up to ISO 6400" · "Auto, ISO 320 to 3200" · "ISO 400" · "Auto" */
function iso(v: string, notes: string[]): IsoSetting | undefined {
  const n = norm(v).replace(/,(?=\d{3}\b)/g, '')
  const auto = /auto/.test(n)
  const nums = [...n.matchAll(/\b(\d{2,5})\b/g)].map((m) => Number(m[1]))
  const snapped = nums.map(nearestIso)
  snapped.forEach((s, i) => {
    if (s !== nums[i]) notes.push(`ISO ${nums[i]} isn't a camera step; using ${s}`)
  })
  if (snapped.length >= 2) {
    const [a, b] = [Math.min(snapped[0]!, snapped[1]!), Math.max(snapped[0]!, snapped[1]!)]
    return a === b ? { auto: false, min: a, max: a } : { auto: true, min: a, max: b }
  }
  const one = snapped[0]
  if (one === undefined) return auto ? { auto: true } : undefined
  if (!auto) return { auto: false, min: one, max: one }
  return /\b(from|min(imum)?|at least)\b/.test(n)
    ? { auto: true, min: one }
    : { auto: true, max: one }
}

/** "+1/3 to +1 (typically)" · "+1 1/3" · "-2/3" · "0 to +2/3" → [from, to] in 1/3 stops. */
function exposure(v: string, notes: string[]): [number, number] | undefined {
  const text = v.replace(/[−–]/g, '-').replace(/\(.*?\)/g, '')
  const re = /([+-]?)\s*(\d+)(?:\s+(\d)\s*\/\s*(\d)|\s*\/\s*(\d)|\.(\d+))?/g
  const values: number[] = []
  for (const m of text.matchAll(re)) {
    const sign = m[1] === '-' ? -1 : 1
    let x: number
    if (m[3] !== undefined) x = Number(m[2]) + Number(m[3]) / Number(m[4])
    else if (m[5] !== undefined) x = Number(m[2]) / Number(m[5])
    else if (m[6] !== undefined) x = Number(`${m[2]}.${m[6]}`)
    else x = Number(m[2])
    values.push(sign * x)
    if (values.length === 2) break
  }
  if (values.length === 0) return undefined
  const out = values.map((x) => clamp(snapEv(x), EV_RANGE.min, EV_RANGE.max))
  out.forEach((x, i) => {
    if (Math.abs(x - values[i]!) > 0.01)
      notes.push(`Exposure ${values[i]} rounded to ${x} (1/3 stops, ±${EV_RANGE.max})`)
  })
  const [a, b] = [out[0]!, out[1] ?? out[0]!]
  return [Math.min(a, b), Math.max(a, b)]
}

function drPriority(v: string): DrPriority | undefined {
  const n = norm(v)
  return DR_PRIORITIES.find((p) => new RegExp(`\\b${p}\\b`).test(n))
}

// ---------------------------------------------------------------- lines

type Field =
  | 'film'
  | 'grain'
  | 'color_chrome'
  | 'fx_blue'
  | 'wb'
  | 'dr'
  | ToneKey
  | 'iso'
  | 'ev'
  | 'dr_priority'
  | 'ignore'

/** Label patterns, checked in order (FX Blue before Color Chrome, Color Chrome before Color). */
const LABELS: [RegExp, Field][] = [
  [/^film ?sim(ulation)?$/, 'film'],
  [/^grain( effect)?( roughness)?$/, 'grain'],
  [/^colou?r chrome (effect )?(fx )?blue$|^cc ?fx ?blue$|^fx blue$/, 'fx_blue'],
  [/^colou?r chrome( effect)?$/, 'color_chrome'],
  [/^white balance( shift)?$|^wb$/, 'wb'],
  [/^dynamic range( setting)?$|^dr$/, 'dr'],
  [/^highlights?( tone)?$/, 'highlight'],
  [/^shadows?( tone)?$/, 'shadow'],
  [/^colou?r( saturation)?$|^saturation$/, 'color'],
  [/^sharp(ness|ening)$/, 'sharpness'],
  [/^(high iso )?(nr|noise reduction)$|^high iso nr$/, 'nr'],
  [/^clarity$/, 'clarity'],
  [/^(auto )?iso( setting| range)?$/, 'iso'],
  [/^exposure( compensation| comp)?$|^ec$|^ev$/, 'ev'],
  [/^d[ -]?range priority$/, 'dr_priority'],
  [
    /^(toning|monochromatic colou?r|smooth skin( effect)?|area optimal.*|tone curve|long exposure nr|lens modulation optimizer|colou?r space|mono ?(wc|mg))$/,
    'ignore',
  ],
]

export interface TextImportOptions {
  /** Name to use, e.g. the page title; otherwise a "Name:" line, otherwise "Imported recipe". */
  name?: string
}

/** Parses recipe settings out of text or HTML. */
export function importRecipeText(input: string, options: TextImportOptions = {}): TextImport {
  const text = /<[a-z][\s\S]*>/i.test(input) ? htmlToText(input) : decodeEntities(input)
  const notes: string[] = []
  const r: Partial<Recipe> = {}
  const seen = new Set<Field>()
  let lineName: string | undefined
  let matched = 0

  for (const raw of text.split('\n')) {
    const m = /^[\s•*\-–·]*([A-Za-z][A-Za-z ()+.\-/]*?)\s*[:：]\s*(.+)$/.exec(raw)
    if (m === null) continue
    const label = norm(m[1]!).replace(/[()]/g, '')
    const value = m[2]!.trim()
    if (label === 'name' || label === 'recipe') {
      lineName ??= value
      continue
    }
    const field = LABELS.find(([re]) => re.test(label))?.[1]
    if (field === undefined) continue
    // The first block of settings wins; posts often repeat lines further down.
    if (seen.has(field) && field !== 'ignore') continue
    seen.add(field)
    matched++

    switch (field) {
      case 'ignore':
        notes.push(`${m[1]!.trim()} (${value}) is not part of a custom slot; set it on the camera`)
        break
      case 'iso': {
        const v = iso(value, notes)
        if (v === undefined) notes.push(`Could not read ISO "${value}"`)
        else r.shoot = { ...r.shoot, iso: v }
        break
      }
      case 'ev': {
        const v = exposure(value, notes)
        if (v === undefined) notes.push(`Could not read exposure compensation "${value}"`)
        else r.shoot = { ...r.shoot, ev: v }
        break
      }
      case 'dr_priority': {
        const v = drPriority(value)
        if (v === undefined) notes.push(`Could not read D-Range Priority "${value}"`)
        else r.shoot = { ...r.shoot, dr_priority: v }
        break
      }
      case 'film': {
        const f = film(value)
        if (f === undefined) notes.push(`Unknown film simulation "${value}"`)
        else r.film = f
        break
      }
      case 'grain': {
        const g = grain(value)
        if (g.grain !== undefined) r.grain = g.grain
        else notes.push(`Could not read grain "${value}"`)
        if (g.note !== undefined) notes.push(g.note)
        break
      }
      case 'color_chrome':
      case 'fx_blue': {
        const l = level(value)
        if (l !== undefined) r[field] = l
        else notes.push(`Could not read ${m[1]!.trim()} "${value}"`)
        break
      }
      case 'wb':
        Object.assign(r, whiteBalance(value, notes))
        break
      case 'dr': {
        const n = norm(value)
        const dr = /(100|200|400)/.exec(n)?.[1]
        if (dr !== undefined) r.dr = Number(dr) as 100 | 200 | 400
        else if (n.includes('auto'))
          notes.push('DR Auto cannot be stored in a slot; the camera keeps its current setting')
        break
      }
      default: {
        const v = number(value)
        const t = TONES[field]
        if (v === undefined) {
          notes.push(`Could not read ${t.label} "${value}"`)
          break
        }
        const snapped = clamp(Math.round(v / t.step) * t.step, t.min, t.max)
        if (snapped !== v)
          notes.push(`${t.label} ${value} adjusted to ${snapped} (camera range ${t.min}..${t.max})`)
        r[field] = snapped
      }
    }
  }

  if (r.film === undefined) return { recipe: null, notes, matched }
  const name = (options.name ?? lineName ?? 'Imported recipe').trim() || 'Imported recipe'
  const candidate = { ...r, name, film: r.film }
  const checked = parseRecipe(candidate)
  if (!checked.ok) return { recipe: null, notes: [...notes, ...checked.errors], matched }
  if (name.length > CAMERA_NAME_MAX)
    notes.push(
      `The camera shows the first ${CAMERA_NAME_MAX} characters of the name; you can shorten it`,
    )
  return { recipe: checked.recipe, notes, matched }
}

/**
 * A recipe name from a post title: "Kodak Portra 400 v2 — Fujifilm X-T5 (X-Trans V)
 * Film Simulation Recipe" → "Kodak Portra 400 v2".
 */
export function nameFromTitle(title: string): string {
  const t = decodeEntities(title).trim()
  const cut = t.split(/\s+[—–|]\s+|\s+-\s+/)[0] ?? t
  return cut.replace(/\s*(film simulation )?recipe$/i, '').trim() || t
}
