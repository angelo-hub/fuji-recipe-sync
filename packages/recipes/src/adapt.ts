import { applySettings, type AgentProposal } from './agent.ts'
import type { CameraProfile, Family } from './cameras.ts'
import { LEVELS, isMono, withDefaults, type Film, type Level, type Recipe } from './recipe.ts'
import { diffRecipes } from './versions.ts'

// The assistant's adapt tool: makes a recipe written for another camera work on
// yours. It is deterministic, so it works without a model and the model can't
// get it wrong; the chat can refine the result afterwards. What it does:
// - a film simulation the camera lacks becomes the nearest one it has, with
//   the tone and colour moved toward what the missing one did;
// - Clarity on a camera without it is dropped, its direction kept in sharpness;
// - between X-Trans IV and V, Color Chrome FX Blue moves one step, since V
//   renders blue deeper on most films.

interface Substitute {
  film: Film
  /** Settings moved relative to the recipe, to keep the missing film's character. */
  shift: { highlight?: number; shadow?: number; color?: number; wb_shift?: [number, number] }
  why: string
}

/** Stand-ins for each film a supported camera may lack, best first. */
const SUBSTITUTES: Partial<Record<Film, Substitute[]>> = {
  'Reala Ace': [
    {
      film: 'Provia',
      shift: { highlight: 0.5, shadow: 0.5 },
      why: 'Provia with a little more contrast for Reala Ace’s harder tonality',
    },
  ],
  'Nostalgic Neg': [
    {
      film: 'Classic Neg',
      shift: { highlight: -0.5, wb_shift: [2, -2] },
      why: 'Classic Neg, warmer and with softer highlights for Nostalgic Neg’s amber glow',
    },
    {
      film: 'Eterna',
      shift: { shadow: 0.5, color: 1, wb_shift: [2, -2] },
      why: 'Eterna, warmer and richer for Nostalgic Neg’s amber glow',
    },
  ],
  'Eterna Bleach': [
    {
      film: 'Eterna',
      shift: { highlight: 1, shadow: 1, color: -2 },
      why: 'Eterna with more contrast and less colour, like a bleach bypass',
    },
    {
      film: 'Classic Chrome',
      shift: { highlight: 1, shadow: 1, color: -3 },
      why: 'Classic Chrome with more contrast and much less colour, like a bleach bypass',
    },
  ],
  'Classic Neg': [
    {
      film: 'Classic Chrome',
      shift: { highlight: 0.5, shadow: 0.5, color: 1 },
      why: 'Classic Chrome with a little more contrast and colour for Classic Neg',
    },
  ],
}

const step = (level: Level, by: 1 | -1): Level =>
  LEVELS[Math.min(LEVELS.length - 1, Math.max(0, LEVELS.indexOf(level) + by))]!

/** Films whose blues X-Trans V renders like X-Trans IV, per side-by-side tests. */
const SAME_BLUE: ReadonlySet<Film> = new Set<Film>(['Provia', 'Astia', 'Classic Neg'])

/**
 * True when adapting would change something: a film or setting the camera
 * lacks, or a generation step (FX Blue) that applies to this recipe. Not for a
 * Provia recipe from another generation, or FX Blue already at its limit.
 */
export function needsAdapting(
  recipe: Recipe,
  camera: CameraProfile,
  from?: Family | 'older',
): boolean {
  return adaptRecipe(recipe, camera, from).changes.length > 0
}

/**
 * The recipe made to fit `camera`. `from` is the generation it was written for,
 * when known (a site's camera label, see sourceFamily). The reply says what
 * changed and why; with nothing to do, changes is empty.
 */
export function adaptRecipe(
  recipe: Recipe,
  camera: CameraProfile,
  from?: Family | 'older',
): AgentProposal {
  const r = withDefaults(recipe)
  const set: Record<string, unknown> = {}
  const said: string[] = []

  let film: Film = r.film
  if (!camera.films.includes(r.film)) {
    const sub = SUBSTITUTES[r.film]?.find((s) => camera.films.includes(s.film))
    if (sub !== undefined) {
      film = sub.film
      set.film = sub.film
      if (sub.shift.highlight !== undefined) set.highlight = r.highlight + sub.shift.highlight
      if (sub.shift.shadow !== undefined) set.shadow = r.shadow + sub.shift.shadow
      if (sub.shift.color !== undefined) set.color = r.color + sub.shift.color
      if (sub.shift.wb_shift !== undefined)
        set.wb_shift = [
          r.wb_shift[0] + sub.shift.wb_shift[0],
          r.wb_shift[1] + sub.shift.wb_shift[1],
        ]
      said.push(`${r.film} isn't on the ${camera.name}, so I used ${sub.why}`)
    } else {
      film = isMono(r.film) ? 'Monochrome' : 'Provia'
      set.film = film
      said.push(`${r.film} isn't on the ${camera.name}, so I used ${film}`)
    }
  }

  // applySettings won't touch Clarity on a camera without it, so it's cleared on the start.
  let start = recipe
  if (!camera.clarity && r.clarity !== 0) {
    start = { ...recipe, clarity: 0 }
    if (Math.abs(r.clarity) >= 2) {
      const dir = r.clarity > 0 ? 1 : -1
      set.sharpness = r.sharpness + dir
      said.push(
        `the ${camera.name} has no Clarity, so I ${dir > 0 ? 'raised' : 'lowered'} sharpness a step instead`,
      )
    } else {
      said.push(`the ${camera.name} has no Clarity, so I left it out`)
    }
  }

  if (!isMono(film) && !SAME_BLUE.has(film) && from !== undefined && from !== 'older') {
    const by =
      from === 'X-Trans V' && camera.family === 'X-Trans IV'
        ? 1
        : from === 'X-Trans IV' && camera.family === 'X-Trans V'
          ? -1
          : 0
    const next = by === 0 ? r.fx_blue : step(r.fx_blue, by)
    if (by !== 0 && next !== r.fx_blue) {
      set.fx_blue = next
      said.push(
        `${camera.family} renders blues ${by > 0 ? 'lighter' : 'deeper'} than ${from}, so Color Chrome FX Blue went to ${next}`,
      )
    }
  }

  if (from === 'older' && said.length === 0)
    said.push(
      `recipes for older cameras carry over as they are; grain reads as small, and FX Blue and Clarity stay off`,
    )

  const { recipe: out, notes } = applySettings(start, set, camera)
  const changes = diffRecipes(recipe, out)
  const sentence = said.join('; ').replace(/^./, (c) => c.toUpperCase())
  return {
    recipe: out,
    changes,
    reply:
      said.length > 0
        ? `${sentence}.`
        : `This recipe already works on your ${camera.name}; nothing to change.`,
    notes,
    ...(changes.length > 0 ? { adaptedFor: camera.id } : {}),
  }
}

/** Words that point at a camera: "my camera", "my X-T4", "X-Trans IV", "sensor". */
const CAMERA_WORDS = String.raw`(camera|body|sensor|generation|x-?trans|x-?[a-z]{0,3}\d+\w*|x100\w*)`

/**
 * A request to make the recipe fit a camera: "adapt this for my X-T4", "make
 * it work on my camera", "port it to X-Trans IV", "is it compatible". Plain
 * conversions ("convert it to black and white") are not: they go to the model
 * or the basic rules.
 */
const ADAPT_REQUEST = new RegExp(
  String.raw`\b(adapt|conform|convert|port|translate)\b.*\b(for|to|on)\s+(my|the|this|an?)?\s*${CAMERA_WORDS}` +
    String.raw`|\b(work|fit)s?\s+(on|with|for)\s+(my|the|this|an?)?\s*${CAMERA_WORDS}` +
    String.raw`|\bcompatib` +
    // The whole request is just "adapt this" / "convert it": the recipe page's meaning.
    String.raw`|^\s*(please\s+)?(adapt|convert|port)\s+(it|this)(\s+recipe)?(\s+please)?\s*[.!?]*\s*$`,
  'i',
)

/** Requests longer than this aren't checked; an adapt request is a short sentence. */
const ADAPT_REQUEST_MAX = 200

/**
 * Whether a request asks to adapt the recipe to a camera. Whitespace is
 * collapsed and the length bounded first, so no input makes the match slow.
 */
export function isAdaptRequest(request: string): boolean {
  const text = request.replace(/\s+/g, ' ').trim()
  return text.length <= ADAPT_REQUEST_MAX && ADAPT_REQUEST.test(text)
}
