import {
  applySettings,
  extractJson,
  generateWithRetry,
  knowledgeGuide,
  lookupOptions,
  notesBlock,
  readSet,
  settingsGuide,
  type AgentTurn,
  type LanguageModel,
  type Lookup,
  type Source,
} from './agent.ts'
import type { CameraProfile } from './cameras.ts'
import {
  CAMERA_NAME_MAX,
  GRAINS,
  blankRecipe,
  isMono,
  normalize,
  withDefaults,
  type Recipe,
} from './recipe.ts'
import { knowledgeFor, stockSketch, stocksIn } from './knowledge.ts'
import { suggestByRules } from './rules.ts'
import { parseRecipe } from './validate.ts'
import { diffRecipes, uniqueName, type RecipeChange } from './versions.ts'

// The studio: the assistant that writes new recipes, with your library and the
// starter recipes as references. A small on-device model can't hold 32 recipes
// in its few thousand tokens, so each request carries the handful that match it
// best, one compact line each. The model writes a recipe the way a person
// would: it picks the closest reference as a starting point (or none) and says
// what to change, which a small model does far more reliably than inventing all
// fourteen settings. Follow-ups refine the current draft: the prompt leads with
// it, and an answer that wanders off to a reference or a blank start for a
// plain tweak ("add film grain") is read as a change to the draft instead.

/** A recipe the studio may start from: one of yours, or a starter you don't have. */
export interface Reference {
  recipe: Recipe
  /** Library id when it's yours. */
  id?: string
}

export interface StudioProposal {
  recipe: Recipe
  reply: string
  /** The reference it started from, by name; undefined for a draft refined or a blank start. */
  basedOn?: string
  /** Library id of that reference when it is one of yours; a stock or starter has none. */
  basedOnId?: string
  /** Settings that differ from where it started. */
  changes: RecipeChange[]
  notes: string[]
  /** Pages the assistant looked up on the way. */
  sources?: Source[]
}

/** References sent with a request. */
export const STUDIO_REFERENCES = 10
/** References sent while refining a draft: a few, for when the user asks for another recipe. */
export const STUDIO_REFINE_REFERENCES = 4

/** A recipe as a compact JSON line: neutral settings (0, off, auto) are left out. */
export function briefJson(r: Recipe): string {
  const f = withDefaults(r)
  const out: Record<string, unknown> = { name: f.name, film: f.film }
  for (const [k, v] of Object.entries(normalize(f))) {
    if (k === 'name' || k === 'film' || k === 'shoot') continue
    if (v === 0 || v === 'off' || v === 'auto') continue
    if (Array.isArray(v) && v.every((x) => x === 0)) continue
    out[k] = v
  }
  return JSON.stringify(out)
}

const WORDS = /[a-z0-9+]+/g
const STOP = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'with',
  'for',
  'of',
  'to',
  'in',
  'on',
  'me',
  'my',
  'make',
  'recipe',
  'look',
  'like',
  'some',
  'something',
  'that',
  'this',
  'it',
  'more',
  'less',
  'bit',
  'new',
  'write',
  'create',
  'please',
  'want',
  'i',
  'film',
])
const tokens = (s: string): string[] =>
  (s.toLowerCase().match(WORDS) ?? []).filter((w) => w.length > 1 && !STOP.has(w))

/** Words in a request that point at a look, mapped to what recipes with that look share. */
const HINTS: [RegExp, (r: Recipe) => boolean][] = [
  [/\b(b&w|bw|black|mono|monochrome|noir|grey|gray)\b/, (r) => isMono(r.film)],
  [
    /\b(warm|golden|sunset|summer|vintage|70s|retro|kodak|portra|gold)\b/,
    (r) => (r.wb_shift?.[0] ?? 0) > 0,
  ],
  [/\b(cool|cold|winter|blue|teal|night|cyan)\b/, (r) => (r.wb_shift?.[1] ?? 0) > 0],
  [
    /\b(fade|faded|soft|muted|pastel|matte|dreamy)\b/,
    (r) => (r.shadow ?? 0) < 0 || (r.color ?? 0) < 0,
  ],
  [/\b(punch|contrast|moody|dramatic|gritty|street)\b/, (r) => (r.shadow ?? 0) > 0],
  [/\b(vivid|saturated|colorful|colourful|velvia|vibrant)\b/, (r) => (r.color ?? 0) > 0],
  [/\b(grain|grainy|film|analog|analogue)\b/, (r) => (r.grain ?? 'off') !== 'off'],
]

/** The references that best match a request, best first. Ties keep library order. */
export function pickReferences(
  request: string,
  refs: readonly Reference[],
  camera: CameraProfile,
  max = STUDIO_REFERENCES,
): Reference[] {
  const words = tokens(request)
  const text = request.toLowerCase()
  const scored = refs
    .filter((r) => camera.films.includes(r.recipe.film))
    .map((ref, i) => {
      const hay = tokens(`${ref.recipe.name} ${ref.recipe.film}`)
      let score =
        words.filter((w) => hay.some((h) => h.startsWith(w) || w.startsWith(h))).length * 3
      for (const [re, has] of HINTS) if (re.test(text) && has(ref.recipe)) score += 1
      if (ref.id !== undefined) score += 0.5 // your own recipes first among equals
      return { ref, score, i }
    })
  scored.sort((a, b) => b.score - a.score || a.i - b.i)
  return scored.slice(0, max).map((s) => s.ref)
}

export function studioInstructions(camera: CameraProfile, opts: { lookup?: boolean } = {}): string {
  return [
    `You write new Fujifilm film simulation recipes for a ${camera.name}.`,
    "You get reference recipes (the user's own and starters) and maybe a current draft.",
    'Start from the reference closest to what the user wants and change what differs. Answer with ONE JSON object and nothing else:',
    '{"reply": "<one or two short sentences on the look>", "name": "<short new name>", "base": "<exact name of a reference, or \\"draft\\", or null>", "set": {<settings that differ from the base>}}',
    'Use "base": "draft" to change the current draft. Use null only to start from Provia with everything neutral, then set every setting you need.',
    `A new recipe's name must be new, at most ${CAMERA_NAME_MAX} characters. Settings missing from a reference are 0 or off.`,
    '',
    'When there is a current draft, the user is refining it. Answer with "base": "draft", leave "name" out, and set ONLY the settings they ask to change. Pick a reference or null only when they ask for a different or new recipe.',
    'Grain from weakest to strongest: off, weak-small, strong-small, weak-large, strong-large. "Add" or "more" grain on a draft that already has some means the next one up.',
    '',
    ...settingsGuide(camera),
    '',
    ...knowledgeGuide(opts.lookup === true),
    'A film stock the user names may be among the references as a starting point; it is a good base.',
    '',
    'Example. References include {"name":"Kodachrome 64","film":"Classic Chrome","wb_shift":[2,-5],"shadow":1}. User: "something like Kodachrome but for winter"',
    '{"reply": "Kodachrome 64 with a cooler white balance and softer shadows.", "name": "Winter Chrome", "base": "Kodachrome 64", "set": {"wb_shift": [-1, 2], "shadow": 0}}',
  ].join('\n')
}

export function studioPrompt(
  request: string,
  refs: readonly Reference[],
  draft: Recipe | undefined,
  history: readonly AgentTurn[],
  notes: readonly string[] = [],
): string {
  // A draft leads, so the model edits it rather than picking a reference that
  // happens to have what was asked for.
  const lines =
    draft !== undefined
      ? [
          `Current draft (refine this): ${briefJson(draft)}`,
          '',
          'Other recipes, only if the user asks for a different one:',
          ...refs.map((r) => briefJson(r.recipe)),
        ]
      : ['Reference recipes:', ...refs.map((r) => briefJson(r.recipe))]
  const recent = history.slice(-4)
  if (recent.length > 0) {
    lines.push('', 'Conversation so far:')
    for (const t of recent) lines.push(`${t.role === 'user' ? 'User' : 'You'}: ${t.text}`)
  }
  lines.push(...notesBlock(notes), '', `User: ${request.trim()}`)
  return lines.join('\n')
}

const key = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * "Add grain" or "more grain" on a draft: at least one step stronger than the
 * draft had. A small model tends to answer with the grain the draft already has.
 */
function moreGrainIfAsked(draft: Recipe, recipe: Recipe, request: string): Recipe {
  if (!asksForMoreGrain(request)) return recipe
  const before = GRAINS.indexOf(draft.grain ?? 'off')
  if (GRAINS.indexOf(recipe.grain ?? 'off') > before) return recipe
  return { ...recipe, grain: GRAINS[Math.min(GRAINS.length - 1, before + 1)] }
}

/** Where one part of a request ends: "less contrast and more grain" is two. */
const CLAUSE = /[,;.!?]|\b(?:and|but|then|also|while|with)\b/i
const MORE = /\b(add|more|stronger|heavier|extra|bump|increase|boost)\b|\bgrain(y|ier)\b/i
const NOT_MORE =
  /\b(not|no|don'?t|never|without|less|remove|off|weaker|lighter|reduce|keep|same|unchanged|leave)\b/i

/**
 * Whether a request asks for more grain: a part of it about grain asks for
 * more and doesn't negate it. "more contrast, keep grain unchanged" and "do not
 * add grain" don't; "less contrast and more grain" does.
 */
export function asksForMoreGrain(request: string): boolean {
  return request
    .split(CLAUSE)
    .some((part) => /\bgrain/i.test(part) && MORE.test(part) && !NOT_MORE.test(part))
}

/**
 * Phrases that ask for another recipe. A bare "different" or "new" isn't one:
 * "use a different white balance" is a change to the draft.
 */
const NEW_RECIPE =
  /\b(start(ing)? (over|again|fresh)|from scratch|something else|try another|another one|based on|(new|different|another|other|fresh) (recipe|one|look|style|idea))\b/i

/**
 * Whether a follow-up asks for a different recipe: it says so, or names the
 * recipe to start from. "add film grain" or "warmer" is a change to the draft.
 */
export function asksForNewRecipe(request: string, base?: string): boolean {
  if (NEW_RECIPE.test(request)) return true
  if (base === undefined) return false
  // A film stock the request names, by any of its aliases: "use Tri-X" names
  // the "Tri-X 400" sketch, whose words are too short for the check below.
  const b = key(base)
  if (
    stocksIn(request).some(
      (s) => key(s.sketch.name) === b || key(s.name) === b || s.test.test(base),
    )
  )
    return true
  // Any distinctive word of the base's name: "like Portra" names "Portra 400".
  const asked = new Set(tokens(request))
  return tokens(base).some((w) => w.length >= 4 && asked.has(w))
}

/** A name that no recipe in `taken` shows the same on the camera; adds a number when needed. */
function freshName(name: string, taken: readonly string[]): string {
  return uniqueName(name, taken)
}

export interface StudioRequest {
  request: string
  /** Everything the studio may start from; pickReferences chooses what is sent. */
  references: readonly Reference[]
  draft?: Recipe
  history?: readonly AgentTurn[]
  camera: CameraProfile
  /** Names already in the library, so a new recipe gets its own. */
  taken: readonly string[]
  attempts?: number
  /** The web tool: the model may ask for one lookup, and an unknown film is looked up first. */
  lookup?: Lookup
  onLookup?: (topic: string) => void
  onLookupDone?: () => void
  cancelled?: () => boolean
}

/**
 * What goes with a studio request: the stocks it names as references (their
 * starting points) ahead of the best-matching recipes, and the notes. The
 * notes leave the starting points out, since the references carry them.
 */
export function studioContext(req: StudioRequest): { refs: Reference[]; notes: string[] } {
  // A recipe of the same name that is being sent (so it suits the camera)
  // stands in for the stock's sketch, so a base name always means one recipe.
  const picked = pickReferences(req.request, req.references, req.camera)
  const sent = new Set(picked.map((r) => key(r.recipe.name)))
  const stockRefs = stocksIn(req.request)
    .slice(0, 2)
    .map((s) => ({ recipe: stockSketch(s, req.camera) }))
    .filter((r) => !sent.has(key(r.recipe.name)))
  // A recipe standing in for a named stock keeps its place ahead of the rest,
  // so trimming to the limit can't drop both it and the sketch it replaced.
  const named = new Set(
    stocksIn(req.request)
      .slice(0, 2)
      .map((s) => key(stockSketch(s, req.camera).name)),
  )
  const standIns = picked.filter((r) => named.has(key(r.recipe.name)))
  const rest = picked.filter((r) => !named.has(key(r.recipe.name)))
  const max = req.draft !== undefined ? STUDIO_REFINE_REFERENCES : STUDIO_REFERENCES
  const refs = [...stockRefs, ...standIns, ...rest].slice(0, max)
  const { lines } = knowledgeFor(req.request, req.camera, {
    ...(req.draft !== undefined ? { film: req.draft.film } : {}),
    sketches: false,
  })
  return { refs, notes: lines }
}

/** Reads one model answer into a new recipe; throws with what was wrong. */
export function readStudioReply(
  text: string,
  refs: readonly Reference[],
  draft: Recipe | undefined,
  camera: CameraProfile,
  taken: readonly string[],
  /** The user's words; with a draft, a plain tweak keeps the draft as the base. */
  request = '',
): StudioProposal {
  const json = extractJson(text)
  if (typeof json !== 'object' || json === null || Array.isArray(json))
    throw new Error('the answer was not a JSON object')
  const o = json as { reply?: unknown; name?: unknown; base?: unknown; set?: unknown }
  const set = readSet(o.set)
  delete set.name

  let start: Recipe
  let basedOn: string | undefined
  let basedOnId: string | undefined
  const baseName = typeof o.base === 'string' ? o.base.trim() : ''
  const blank = baseName === '' || /^(null|none|blank|scratch)$/i.test(baseName)
  const namedRef = refs.find((r) => key(r.recipe.name) === key(baseName))
  // The model often names the draft itself ("Subtle Acros") rather than "draft".
  // A reference of the same name wins only when the user asked to start over.
  const isDraft =
    /^(the )?(current )?draft$/i.test(baseName) ||
    (draft !== undefined &&
      key(baseName) === key(draft.name) &&
      !(namedRef !== undefined && NEW_RECIPE.test(request)))
  // A small model often answers a tweak ("add film grain") with a reference
  // that has the setting, or a blank start, and loses the draft. Unless the
  // user asked for another recipe, apply the settings to the draft.
  const keepDraft =
    draft !== undefined && !isDraft && !asksForNewRecipe(request, blank ? undefined : baseName)
  if (keepDraft) {
    start = draft
  } else if (blank) {
    start = draft !== undefined && o.base === undefined ? draft : blankRecipe()
  } else if (isDraft) {
    if (draft === undefined) throw new Error('there is no draft yet; pick a reference or null')
    start = draft
  } else {
    const ref = namedRef
    if (ref === undefined)
      throw new Error(`"${baseName}" is not one of the reference recipes; use its exact name`)
    start = ref.recipe
    basedOn = ref.recipe.name
    basedOnId = ref.id
  }

  const applied = applySettings(start, set, camera)
  const { notes } = applied
  const recipe = start === draft ? moreGrainIfAsked(draft, applied.recipe, request) : applied.recipe
  const draftName = draft !== undefined && start === draft ? draft.name : undefined
  // A refined draft keeps its name unless the user asks to rename it.
  const renaming = draftName === undefined || /\b(name|call|rename|title)\b/i.test(request)
  const asked = typeof o.name === 'string' && renaming ? o.name.trim() : ''
  const name =
    asked !== '' && key(asked) !== key(draftName ?? '')
      ? freshName(asked, taken)
      : (draftName ?? freshName(basedOn ?? 'New recipe', taken))
  const parsed = parseRecipe({ ...recipe, name })
  if (!parsed.ok) throw new Error(parsed.errors.join('; '))
  const reply =
    typeof o.reply === 'string' && o.reply.trim() !== '' ? o.reply.trim() : 'Here is a recipe.'
  return {
    recipe: parsed.recipe,
    reply,
    ...(basedOn !== undefined ? { basedOn } : {}),
    ...(basedOnId !== undefined ? { basedOnId } : {}),
    changes: diffRecipes(start, parsed.recipe).filter((c) => c.label !== 'Name'),
    notes,
  }
}

/** Writes a new recipe (or refines the draft) with the model, retrying once with the problem. */
export async function runStudio(model: LanguageModel, req: StudioRequest): Promise<StudioProposal> {
  const { refs, notes } = studioContext(req)
  const sources: Source[] = []
  const proposal = await generateWithRetry(
    model,
    {
      instructions: studioInstructions(req.camera, { lookup: req.lookup !== undefined }),
      prompt: studioPrompt(req.request, refs, req.draft, req.history ?? [], notes),
      attempts: req.attempts,
      maxTokens: 400,
      ...lookupOptions(req),
      onSource: (s) => sources.push(s),
    },
    (text) => readStudioReply(text, refs, req.draft, req.camera, req.taken, req.request),
  )
  return sources.length > 0 ? { ...proposal, sources } : proposal
}

/**
 * The studio without a model: refines the draft when there is one, otherwise
 * starts from the best-matching reference, then applies the basic rules.
 */
export function studioByRules(req: StudioRequest): StudioProposal {
  // A film stock by name starts from its starting point; the rest of the words apply on top.
  const stock = req.draft === undefined ? stocksIn(req.request)[0] : undefined
  const sketch = stock !== undefined ? stockSketch(stock, req.camera) : undefined
  const ref: Reference | undefined =
    sketch !== undefined
      ? (req.references.find(
          (r) =>
            key(r.recipe.name) === key(sketch.name) && req.camera.films.includes(r.recipe.film),
        ) ?? { recipe: sketch })
      : req.draft === undefined
        ? pickReferences(req.request, req.references, req.camera, 1)[0]
        : undefined
  const start = req.draft ?? ref?.recipe ?? blankRecipe()
  const rest = stock !== undefined ? req.request.replace(stock.test, ' ') : req.request
  const p = suggestByRules(start, rest, req.camera)
  const name = req.draft !== undefined ? req.draft.name : freshName(start.name, req.taken)
  const recipe = { ...p.recipe, name }
  const changed = p.changes.length > 0
  return {
    recipe,
    reply:
      req.draft !== undefined
        ? p.reply
        : stock !== undefined
          ? `A ${stock.name} look: ${stock.look}.${changed ? ` Then I ${p.reply.charAt(0).toLowerCase()}${p.reply.slice(1)}` : ''}`
          : changed
            ? `Started from ${start.name}: ${p.reply.charAt(0).toLowerCase()}${p.reply.slice(1)}`
            : `${start.name} is the closest match I have. ${p.reply}`,
    ...(ref !== undefined ? { basedOn: ref.recipe.name } : {}),
    ...(ref?.id !== undefined ? { basedOnId: ref.id } : {}),
    changes: p.changes,
    notes: p.notes,
  }
}
