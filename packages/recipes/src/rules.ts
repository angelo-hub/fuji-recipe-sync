import type { AgentProposal } from './agent.ts'
import { applySettings } from './agent.ts'
import type { CameraProfile } from './cameras.ts'
import { stockSketch, stocksIn } from './knowledge.ts'
import { GRAINS, isMono, withDefaults, type Recipe, type SlotSettings } from './recipe.ts'
import { diffRecipes } from './versions.ts'

// Basic suggestions without a language model, for phones that have none (older
// iPhones, Apple Intelligence switched off, Android phones without Gemini Nano).
// It understands the common requests: warmer / cooler, more or less contrast,
// saturation, grain, sharpness, softness, brighter / darker, black and white,
// faded. "A bit" halves a step, "much" doubles it. The result goes through the
// same applySettings as the model's answer, so it always writes.

/**
 * How far to move: `step` for whole-step settings, `fine` for highlight and
 * shadow (half steps), `shift` for the white balance shift.
 */
interface Amount {
  step: number
  fine: number
  shift: number
}

/** The recipe as changed so far, with its exposure compensation as one number. */
type Current = SlotSettings & { ev: number }

interface Rule {
  /** Matches the request; a "less"/"lower"/"reduce" in front flips the direction. */
  test: RegExp
  /** Applies the change in the given direction (+1 more, -1 less) by the given amounts. */
  apply: (r: Current, dir: 1 | -1, n: Amount) => Record<string, unknown>
  /** What was done, for the reply. */
  say: (dir: 1 | -1) => string
}

const RULES: Rule[] = [
  {
    test: /\b(warm(er|th)?|golden|cozy)\b/,
    apply: (r, dir, n) => ({
      wb_shift: [r.wb_shift[0] + n.shift * dir, r.wb_shift[1] - n.shift * dir],
    }),
    say: (d) => (d > 0 ? 'warmed the white balance' : 'cooled the white balance'),
  },
  {
    test: /\b(cool(er)?|cold(er)?|bluer|blue tint)\b/,
    apply: (r, dir, n) => ({
      wb_shift: [r.wb_shift[0] - n.shift * dir, r.wb_shift[1] + n.shift * dir],
    }),
    say: (d) => (d > 0 ? 'cooled the white balance' : 'warmed the white balance'),
  },
  {
    test: /\b(contrast(y)?|punch(y|ier)?|moody|dramatic)\b/,
    apply: (r, dir, n) => ({
      highlight: r.highlight + n.fine * dir,
      shadow: r.shadow + n.fine * dir,
    }),
    say: (d) => (d > 0 ? 'raised contrast' : 'lowered contrast'),
  },
  {
    test: /\b(flat(ter)?|fad(e|ed|ing)|matte|washed)\b/,
    apply: (r, dir, n) => ({
      highlight: r.highlight - n.fine * dir,
      shadow: r.shadow - n.fine * dir,
    }),
    say: (d) => (d > 0 ? 'flattened the tones for a faded look' : 'raised contrast'),
  },
  {
    test: /\b(saturat(ed|ion)?|vivid|colou?rful|vibrant|pop)\b/,
    apply: (r, dir, n) => ({ color: r.color + n.step * dir }),
    say: (d) => (d > 0 ? 'added saturation' : 'reduced saturation'),
  },
  {
    test: /\b(muted|desaturat(ed|e)|subdued|pastel)\b/,
    apply: (r, dir, n) => ({ color: r.color - n.step * dir }),
    say: (d) => (d > 0 ? 'muted the colours' : 'added saturation'),
  },
  {
    test: /\bgrain(y|ier)?\b/,
    apply: (r, dir, n) => {
      const i = GRAINS.indexOf(r.grain) + dir * n.step
      return { grain: GRAINS[Math.min(GRAINS.length - 1, Math.max(0, i))] }
    },
    say: (d) => (d > 0 ? 'added grain' : 'reduced grain'),
  },
  {
    test: /\b(clean(er)?|smooth(er)?)\b/,
    apply: () => ({ grain: 'off' }),
    say: () => 'turned grain off',
  },
  {
    test: /\b(sharp(er|ness)?|crisp(er)?|detail(ed)?)\b/,
    apply: (r, dir, n) => ({
      sharpness: r.sharpness + n.step * dir,
      clarity: r.clarity + n.step * dir,
    }),
    say: (d) => (d > 0 ? 'sharpened it' : 'softened it'),
  },
  {
    test: /\b(soft(er)?|dreamy|dreamier|glow(y)?)\b/,
    apply: (r, dir, n) => ({
      sharpness: r.sharpness - n.step * dir,
      clarity: r.clarity - n.step * dir,
    }),
    say: (d) => (d > 0 ? 'softened it' : 'sharpened it'),
  },
  {
    test: /\b(bright(er)?|light(er)?|airy)\b/,
    apply: (r, dir, n) => ({ ev: r.ev + (n.step * dir) / 3 }),
    say: (d) => (d > 0 ? 'suggested brighter exposure' : 'suggested darker exposure'),
  },
  {
    test: /\b(dark(er)?|underexpos(e|ed))\b/,
    apply: (r, dir, n) => ({ ev: r.ev - (n.step * dir) / 3 }),
    say: (d) => (d > 0 ? 'suggested darker exposure' : 'suggested brighter exposure'),
  },
]

const MONO = /\b(black and white|black & white|b&w|b\/w|monochrome|mono|bw)\b/
const LESS = /\b(less|lower|reduce|reduced|decrease|not so|too|tone down|without|no)\s+(\w+\s+)?$/
const LITTLE = /\b(a (little|touch|bit|tad)|slightly|subtle|subtly|bit)\b/
const LOTS = /\b(much|lot|lots|very|way|really|super|extra|heavy|heavily|strong(er|ly)?)\b/

/** Suggests a change for a plain-words request without a model; changes is empty when nothing matched. */
export function suggestByRules(
  base: Recipe,
  request: string,
  camera: CameraProfile,
): AgentProposal {
  const text = ` ${request.toLowerCase()} `
  const lots = LOTS.test(text) ? 2 : 1
  const n: Amount = LITTLE.test(text)
    ? { step: 1, fine: 0.5, shift: 1 }
    : { step: lots, fine: lots, shift: 2 * lots }
  let set: Record<string, unknown> = {}
  const said: string[] = []

  // "Like Portra 400": the stock's starting point first, then the words on top.
  const stock = stocksIn(request)[0]
  if (stock !== undefined) {
    const { name: _name, shoot, ...look } = stockSketch(stock, camera)
    set = { ...look, ...(shoot?.ev !== undefined ? { ev: shoot.ev[0] } : {}) }
    said.push(`moved toward ${stock.name}`)
  }

  if (MONO.test(text) && !/\b(colou?r|no (more )?(black|mono))\b/.test(text)) {
    if (!isMono((set.film as Recipe['film'] | undefined) ?? base.film)) {
      const film = camera.films.includes('Acros') ? 'Acros' : 'Monochrome'
      set.film = film
      said.push(`switched to ${film}`)
    }
  }

  for (const rule of RULES) {
    const m = rule.test.exec(text)
    if (m === null) continue
    const before = text.slice(0, m.index)
    const dir: 1 | -1 = LESS.test(before) ? -1 : 1
    // Each rule reads from the recipe as already changed by earlier rules.
    const changed = applySettings(base, set, camera).recipe
    const current: Current = { ...withDefaults(changed), ev: changed.shoot?.ev?.[0] ?? 0 }
    set = { ...set, ...rule.apply(current, dir, n) }
    said.push(rule.say(dir))
  }

  if (said.length === 0) {
    return {
      recipe: base,
      changes: [],
      reply:
        'Basic suggestions understand things like "warmer", "less contrast", "more grain", "softer", "brighter", "black and white" or a film stock such as "Portra 400". Try one of those.',
      notes: [],
    }
  }
  const { recipe, notes } = applySettings(base, set, camera)
  const changes = diffRecipes(base, recipe)
  const sentence = said.join(', ').replace(/^./, (c) => c.toUpperCase())
  return {
    recipe,
    changes,
    reply: changes.length > 0 ? `${sentence}.` : 'Those settings are already at their limit.',
    notes,
  }
}
