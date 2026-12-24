import type { CameraProfile } from './cameras.ts'
import {
  DR_VALUES,
  EV_RANGE,
  FILMS,
  GRAINS,
  KELVIN_RANGE,
  LEVELS,
  TONES,
  WB_MODES,
  WB_SHIFT_RANGE,
  isMono,
  normalize,
  snapEv,
  withDefaults,
  type Film,
  type Recipe,
  type ToneKey,
} from './recipe.ts'
import { parseRecipe } from './validate.ts'
import { diffRecipes, type RecipeChange } from './versions.ts'

// The recipe assistant. A small on-device model (Apple Intelligence on iOS,
// Gemini Nano on Android) never writes a recipe itself: it answers with a short
// reply and the settings it wants to change, as JSON. This file builds the
// prompt, reads the reply leniently (snapping values onto the camera's steps,
// matching film names loosely) and validates the result, so whatever the model
// says, a proposal always writes. A reply that can't be used is sent back once
// with what was wrong.

/** The one thing the assistant needs from a model; the native module implements it. */
export interface LanguageModel {
  generate(request: {
    instructions: string
    prompt: string
    temperature: number
    maxTokens: number
  }): Promise<string>
}

export interface AgentTurn {
  role: 'user' | 'assistant'
  text: string
}

export interface AgentProposal {
  /** The recipe with the changes applied; equal to the input when nothing changed. */
  recipe: Recipe
  changes: RecipeChange[]
  /** What the assistant says back. */
  reply: string
  /** Values that were adjusted or ignored to fit the camera. */
  notes: string[]
}

const fmt = (n: number): string => (n > 0 ? `+${n}` : String(n))
const toneLine = (k: ToneKey): string => {
  const t = TONES[k]
  return `- ${k}: ${fmt(t.min)}..${fmt(t.max)} in steps of ${t.step}`
}

/** What each setting means and the values it takes, for any prompt that sets them. */
export function settingsGuide(camera: CameraProfile): string[] {
  return [
    'Settings (keys and allowed values):',
    `- film: one of ${camera.films.join(', ')}`,
    `- grain: ${GRAINS.join(', ')}`,
    `- color_chrome, fx_blue: ${LEVELS.join(', ')} (colour films only)`,
    `- wb: ${WB_MODES.join(', ')}, or a Kelvin number ${KELVIN_RANGE.min}..${KELVIN_RANGE.max}`,
    `- wb_shift: [red, blue], whole numbers ${WB_SHIFT_RANGE.min}..${fmt(WB_SHIFT_RANGE.max)}. Warmer = more red, less blue; cooler = less red, more blue. Green = less red and less blue; magenta = more of both.`,
    `- dr: 0 (leave), ${DR_VALUES.join(', ')}. Higher keeps more highlight detail.`,
    toneLine('highlight') + '. Higher = brighter, harsher highlights; lower = softer.',
    toneLine('shadow') + '. Higher = darker, deeper shadows; lower = lifted, faded shadows.',
    toneLine('color') + '. Saturation; not used by monochrome films.',
    toneLine('sharpness'),
    toneLine('nr') + '. Noise reduction.',
    camera.clarity
      ? toneLine('clarity') + '. Lower = softer, dreamier; higher = crisper midtones.'
      : '- clarity: not on this camera, never set it',
    `- ev: exposure compensation in 1/3 stops (e.g. 0.33, -0.67), ${EV_RANGE.min}..${fmt(EV_RANGE.max)}. Brighter or darker pictures.`,
    '',
    'More contrast = raise highlight and shadow; less contrast or a faded look = lower them.',
    'Black and white means a monochrome film such as Acros or Monochrome.',
  ]
}

/** The system instructions: what each setting means, its values, and the reply format. */
export function agentInstructions(camera: CameraProfile): string {
  return [
    `You edit Fujifilm film simulation recipes for a ${camera.name}.`,
    'The user asks for a change in plain words. Answer with ONE JSON object and nothing else:',
    '{"reply": "<one or two short sentences>", "set": {<only the settings you change>}}',
    'Use "set": {} when you only answer a question. Change as few settings as possible, in small steps.',
    '',
    ...settingsGuide(camera),
    '- name: a new recipe name, only if the user asks',
    '',
    'Example. User: "make it a bit warmer with softer highlights"',
    '{"reply": "Shifted white balance toward red and softened the highlights.", "set": {"wb_shift": [3, -3], "highlight": -1}}',
  ].join('\n')
}

/** The current recipe in the same keys the model answers with. */
export function recipeJson(r: Recipe): string {
  const f = withDefaults(r)
  const out: Record<string, unknown> = { ...normalize(f) }
  delete out.shoot
  if (r.shoot?.ev !== undefined)
    out.ev = r.shoot.ev[0] === r.shoot.ev[1] ? r.shoot.ev[0] : r.shoot.ev
  return JSON.stringify(out)
}

/** Conversation turns sent with each request: a small model has a small context. */
export const HISTORY_TURNS = 6

export function agentPrompt(
  recipe: Recipe,
  request: string,
  history: readonly AgentTurn[],
): string {
  const lines = [`Current recipe: ${recipeJson(recipe)}`]
  const recent = history.slice(-HISTORY_TURNS)
  if (recent.length > 0) {
    lines.push('', 'Conversation so far:')
    for (const t of recent) lines.push(`${t.role === 'user' ? 'User' : 'You'}: ${t.text}`)
  }
  lines.push('', `User: ${request.trim()}`)
  return lines.join('\n')
}

/** The JSON object in a model's answer, which may come in a code fence or with words around it. */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const body = fenced?.[1] ?? text
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('the answer had no JSON object')
  try {
    return JSON.parse(body.slice(start, end + 1))
  } catch {
    throw new Error('the JSON in the answer could not be read')
  }
}

const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9+]/g, '')

const FILM_ALIASES: Record<string, Film> = {
  classicnegative: 'Classic Neg',
  proneghigh: 'Pro Neg Hi',
  pronegstandard: 'Pro Neg Std',
  eternableachbypass: 'Eterna Bleach',
  bleachbypass: 'Eterna Bleach',
  nostalgicnegative: 'Nostalgic Neg',
  reala: 'Reala Ace',
  realaace: 'Reala Ace',
  mono: 'Monochrome',
  blackandwhite: 'Acros',
  bw: 'Acros',
  'acros+yellow': 'Acros+Ye',
  'acros+red': 'Acros+R',
  'acros+green': 'Acros+G',
  'monochrome+yellow': 'Mono+Ye',
  'monochrome+red': 'Mono+R',
  'monochrome+green': 'Mono+G',
  'monochrome+ye': 'Mono+Ye',
  'monochrome+r': 'Mono+R',
  'monochrome+g': 'Mono+G',
  velviavivid: 'Velvia',
  astiasoft: 'Astia',
  proviastandard: 'Provia',
}

/** A film from a loosely written name ("classic negative", "ACROS + R"). */
export function matchFilm(value: unknown): Film | undefined {
  if (typeof value !== 'string') return undefined
  const k = squash(value.replace(/^fuji(film)?\s*/i, ''))
  return FILMS.find((f) => squash(f) === k) ?? FILM_ALIASES[k]
}

function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v.trim())))
    return Number(v.trim())
  return undefined
}

function fit(v: number, min: number, max: number, step: number): number {
  const snapped = Math.round((v - min) / step) * step + min
  return Math.min(max, Math.max(min, Math.round(snapped * 100) / 100))
}

/**
 * Applies a model's "set" object to a recipe. Values are matched and snapped onto
 * what the camera accepts; anything else is skipped with a note. Returns the new
 * recipe and the notes; throws only when nothing in `set` could be used at all
 * while something was asked for.
 */
export function applySettings(
  base: Recipe,
  set: Record<string, unknown>,
  camera: CameraProfile,
): { recipe: Recipe; notes: string[] } {
  const r: Recipe = { ...withDefaults(base), ...(base.shoot ? { shoot: { ...base.shoot } } : {}) }
  const notes: string[] = []
  const skip = (key: string, why: string): void => void notes.push(`Skipped ${key}: ${why}`)

  for (const [key, value] of Object.entries(set)) {
    switch (key) {
      case 'name': {
        if (typeof value === 'string' && value.trim() !== '') r.name = value.trim()
        else skip('name', 'not text')
        break
      }
      case 'film': {
        const film = matchFilm(value)
        if (film === undefined) skip('film', `no film called "${String(value)}"`)
        else if (!camera.films.includes(film)) skip('film', `${camera.name} doesn't have ${film}`)
        else r.film = film
        break
      }
      case 'grain': {
        const s =
          typeof value === 'string'
            ? value
                .trim()
                .toLowerCase()
                .replace(/[\s_,]+/g, '-')
            : ''
        const g =
          GRAINS.find((x) => x === s) ??
          (s === 'weak' ? 'weak-small' : s === 'strong' ? 'strong-small' : undefined)
        if (g === undefined) skip('grain', `"${String(value)}" is not a grain setting`)
        else r.grain = g
        break
      }
      case 'color_chrome':
      case 'fx_blue': {
        const l = LEVELS.find((x) => typeof value === 'string' && x === value.trim().toLowerCase())
        if (l === undefined) skip(key, 'must be off, weak or strong')
        else r[key] = l
        break
      }
      case 'wb': {
        const k = num(typeof value === 'string' ? value.replace(/k$/i, '') : value)
        if (k !== undefined) {
          r.wb = fit(k, KELVIN_RANGE.min, KELVIN_RANGE.max, KELVIN_RANGE.step)
          if (r.wb !== k) notes.push(`White balance set to ${r.wb}K, the nearest the camera offers`)
          break
        }
        const mode = WB_MODES.find((m) => typeof value === 'string' && squash(m) === squash(value))
        if (mode === undefined) skip('wb', `"${String(value)}" is not a white balance`)
        else r.wb = mode
        break
      }
      case 'wb_shift': {
        const pair = Array.isArray(value)
          ? value
          : typeof value === 'object' && value !== null
            ? [(value as { red?: unknown }).red, (value as { blue?: unknown }).blue]
            : []
        const red = num(pair[0])
        const blue = num(pair[1])
        if (red === undefined || blue === undefined) {
          skip('wb_shift', 'must be [red, blue]')
          break
        }
        const shift: [number, number] = [
          fit(red, WB_SHIFT_RANGE.min, WB_SHIFT_RANGE.max, 1),
          fit(blue, WB_SHIFT_RANGE.min, WB_SHIFT_RANGE.max, 1),
        ]
        if (shift[0] !== red || shift[1] !== blue)
          notes.push(
            `White balance shift kept within ${WB_SHIFT_RANGE.min}..+${WB_SHIFT_RANGE.max}`,
          )
        r.wb_shift = shift
        break
      }
      case 'dr': {
        const d = num(typeof value === 'string' ? value.replace(/^dr/i, '') : value)
        const dr = d === 0 ? 0 : DR_VALUES.find((v) => v === d)
        if (dr === undefined) skip('dr', 'must be 0, 100, 200 or 400')
        else r.dr = dr
        break
      }
      case 'ev': {
        const pair = Array.isArray(value) ? value.map(num) : [num(value), num(value)]
        const [from, to] = pair
        if (from === undefined || to === undefined) {
          skip('exposure', 'not a number')
          break
        }
        const clamp = (v: number): number =>
          snapEv(Math.min(EV_RANGE.max, Math.max(EV_RANGE.min, v)))
        const ev: [number, number] = [clamp(Math.min(from, to)), clamp(Math.max(from, to))]
        r.shoot = { ...r.shoot, ev }
        if (ev[0] === 0 && ev[1] === 0) delete r.shoot.ev
        if (
          r.shoot.iso === undefined &&
          r.shoot.ev === undefined &&
          r.shoot.dr_priority === undefined
        )
          delete r.shoot
        break
      }
      default: {
        if (key in TONES) {
          const t = TONES[key as ToneKey]
          const v = num(value)
          if (v === undefined) {
            skip(t.label, 'not a number')
            break
          }
          if (key === 'clarity' && !camera.clarity) {
            skip('Clarity', `${camera.name} has no Clarity setting`)
            break
          }
          const snapped = fit(v, t.min, t.max, t.step)
          if (snapped !== v) notes.push(`${t.label} set to ${fmt(snapped)}, the nearest allowed`)
          r[key as ToneKey] = snapped
        } else {
          skip(key, 'not a recipe setting')
        }
      }
    }
  }
  if (isMono(r.film)) {
    for (const k of ['color_chrome', 'fx_blue', 'wb_shift', 'color'] as const) {
      if (k in set)
        notes.push(`${k === 'wb_shift' ? 'White balance shift' : k} is not used by ${r.film}`)
    }
  }
  return { recipe: normalize(r), notes }
}

/**
 * The answer's "set": missing means no changes, an object is the changes, and
 * anything else (a list, a string) is an error, so the model is asked again
 * rather than its changes being dropped without a word.
 */
export function readSet(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {}
  if (typeof value !== 'object' || Array.isArray(value))
    throw new Error('"set" must be an object of settings, like {"highlight": -1}')
  return { ...(value as Record<string, unknown>) }
}

/** Reads one model answer into a proposal; throws with what was wrong. */
export function readAgentReply(text: string, base: Recipe, camera: CameraProfile): AgentProposal {
  const json = extractJson(text)
  if (typeof json !== 'object' || json === null || Array.isArray(json))
    throw new Error('the answer was not a JSON object')
  const o = json as { reply?: unknown; set?: unknown }
  const reply = typeof o.reply === 'string' ? o.reply.trim() : ''
  const set = readSet(o.set)
  if (reply === '' && Object.keys(set).length === 0) throw new Error('the answer was empty')

  const { recipe, notes } = applySettings(base, set, camera)
  const parsed = parseRecipe(recipe)
  if (!parsed.ok) throw new Error(parsed.errors.join('; '))
  const changes = diffRecipes(base, parsed.recipe)
  if (Object.keys(set).length > 0 && changes.length === 0 && notes.length > 0)
    throw new Error(notes.join('; '))
  return {
    recipe: parsed.recipe,
    changes,
    reply: reply === '' ? 'Here is the change.' : reply,
    notes,
  }
}

export interface AgentRequest {
  recipe: Recipe
  request: string
  history?: readonly AgentTurn[]
  camera: CameraProfile
  /** Model calls before giving up; the second and later ones say what was wrong. */
  attempts?: number
}

/**
 * Asks the model and reads its answer with `read`. An answer `read` rejects is
 * sent back with the problem, up to `attempts` calls in all.
 */
export async function generateWithRetry<T>(
  model: LanguageModel,
  opts: { instructions: string; prompt: string; attempts?: number; maxTokens?: number },
  read: (text: string) => T,
): Promise<T> {
  const attempts = Math.max(1, opts.attempts ?? 2)
  let prompt = opts.prompt
  let lastError = 'no answer'
  for (let i = 0; i < attempts; i++) {
    // A little randomness on a retry so the model doesn't repeat itself exactly.
    const text = await model.generate({
      instructions: opts.instructions,
      prompt,
      temperature: i === 0 ? 0.2 : 0.5,
      maxTokens: opts.maxTokens ?? 300,
    })
    try {
      return read(text)
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e)
      prompt = `${opts.prompt}\n\nYour last answer could not be used (${lastError}). Answer again with only the JSON object.`
    }
  }
  throw new Error(`The assistant's answer could not be used: ${lastError}`)
}

/** Asks the model for a change and reads its answer, retrying once with the problem. */
export function runAgent(model: LanguageModel, req: AgentRequest): Promise<AgentProposal> {
  return generateWithRetry(
    model,
    {
      instructions: agentInstructions(req.camera),
      prompt: agentPrompt(req.recipe, req.request, req.history ?? []),
      attempts: req.attempts,
    },
    (text) => readAgentReply(text, req.recipe, req.camera),
  )
}
