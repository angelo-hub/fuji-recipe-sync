import { describe, expect, it } from 'vitest'

import {
  agentPrompt,
  applySettings,
  extractJson,
  matchFilm,
  readAgentReply,
  runAgent,
  type LanguageModel,
} from './agent.ts'
import { cameraByModel } from './cameras.ts'
import { withDefaults, type Recipe } from './recipe.ts'
import { suggestByRules } from './rules.ts'
import {
  commitVersion,
  diffRecipes,
  forkName,
  HISTORY_MAX,
  uniqueName,
  type RecipeVersion,
} from './versions.ts'

const xm5 = cameraByModel('X-M5')!
const xpro3 = cameraByModel('X-Pro3')!
const base: Recipe = withDefaults({ name: 'Test', film: 'Classic Chrome', wb_shift: [2, -4] })

/** A model that answers from a list, recording what it was asked. */
function fakeModel(answers: string[]): LanguageModel & { prompts: string[] } {
  const prompts: string[] = []
  return {
    prompts,
    generate: async ({ prompt }) => {
      prompts.push(prompt)
      return answers.shift() ?? ''
    },
  }
}

describe('versions', () => {
  const meta = (id: string, author: RecipeVersion['author'] = 'you') => ({ id, at: 1, author })

  it('keeps the recipe before the first save as the original', () => {
    const edited = { ...base, highlight: -1 }
    const h = commitVersion([], edited, meta('a'), base)
    expect(h.map((v) => v.author)).toEqual(['original', 'you'])
    expect(h[0]!.recipe.highlight).toBe(0)
  })

  it('skips a save that changes nothing', () => {
    const h = commitVersion([], base, meta('a'), base)
    expect(h).toHaveLength(1)
    expect(commitVersion(h, { ...base }, meta('b'))).toHaveLength(1)
  })

  it('records a restore even when it matches the current recipe', () => {
    const a = { ...base, highlight: -1 }
    let h = commitVersion([], a, meta('a'), base)
    h = commitVersion(h, { ...a, highlight: 1 }, meta('b'))
    h = commitVersion(h, a, meta('c'))
    expect(
      commitVersion(h, a, meta('d', 'restore'))
        .map((v) => v.author)
        .at(-1),
    ).toBe('restore')
  })

  it('drops the oldest versions but never the first', () => {
    let h: RecipeVersion[] = []
    for (let i = 0; i < HISTORY_MAX + 5; i++)
      h = commitVersion(h, { ...base, color: (i % 9) - 4, sharpness: i % 2 }, meta(`v${i}`))
    expect(h).toHaveLength(HISTORY_MAX)
    expect(h[0]!.id).toBe('v0')
    expect(h[h.length - 1]!.id).toBe(`v${HISTORY_MAX + 4}`)
  })

  it('diffs what the recipe screen shows', () => {
    const changes = diffRecipes(base, { ...base, name: 'New', film: 'Acros', highlight: 1 })
    expect(changes.map((c) => c.label)).toEqual([
      'Name',
      'Film simulation',
      // Monochrome films show no white balance shift.
      'White balance',
      'Highlight',
      'Color Chrome',
      'Color Chrome FX Blue',
      'Color',
    ])
    expect(changes.find((c) => c.label === 'Color')!.to).toBe('')
  })

  it('keeps a supplied name only when the camera shows it distinctly', () => {
    expect(uniqueName('Velvia Pop', ['Kodachrome'])).toBe('Velvia Pop')
    expect(uniqueName('kodachrome', ['Kodachrome'])).toBe('kodachrome 2')
    // Same first 14 characters on the camera.
    expect(uniqueName('Classic Negative B', ['Classic Negative A'])).toBe('Classic Nega 2')
  })

  it('names forks so they stay distinct on the camera', () => {
    expect(forkName('Kodachrome', ['Kodachrome'])).toBe('Kodachrome 2')
    expect(forkName('Kodachrome 2', ['Kodachrome', 'Kodachrome 2'])).toBe('Kodachrome 3')
    const long = forkName('Classic Negative Summer', ['Classic Negative Summer'])
    expect(long).toBe('Classic Nega 2')
    expect(long.length).toBeLessThanOrEqual(14)
  })
})

describe('reading model answers', () => {
  it('finds JSON in fences and prose', () => {
    expect(extractJson('Sure!\n```json\n{"a": 1}\n```')).toEqual({ a: 1 })
    expect(extractJson('Here you go: {"a": {"b": 2}} hope that helps')).toEqual({ a: { b: 2 } })
    expect(() => extractJson('no json here')).toThrow('no JSON object')
  })

  it('matches film names loosely', () => {
    expect(matchFilm('classic negative')).toBe('Classic Neg')
    expect(matchFilm('ACROS + R')).toBe('Acros+R')
    expect(matchFilm('Fujifilm Velvia')).toBe('Velvia')
    expect(matchFilm('Portra')).toBeUndefined()
  })

  it('snaps values onto the camera steps and says so', () => {
    const { recipe, notes } = applySettings(
      base,
      { highlight: 1.3, shadow: '9', wb_shift: { red: 12, blue: -1.4 }, wb: '5555K', dr: 'DR400' },
      xm5,
    )
    expect(recipe).toMatchObject({
      highlight: 1.5,
      shadow: 4,
      wb_shift: [9, -1],
      wb: 5560,
      dr: 400,
    })
    expect(notes.length).toBeGreaterThanOrEqual(3)
  })

  it('records a save that only changes the adaptation marker', () => {
    const r: Recipe = { name: 'A', film: 'Provia' }
    const one = commitVersion([], r, { id: 'v1', at: 1, author: 'you' })
    const two = commitVersion(one, r, { id: 'v2', at: 2, author: 'assistant', adaptedFor: 'x-t4' })
    expect(two.map((v) => v.adaptedFor)).toEqual([undefined, 'x-t4'])
    expect(
      commitVersion(two, r, { id: 'v3', at: 3, author: 'you', adaptedFor: 'x-t4' }),
    ).toHaveLength(2)
  })

  it('skips what the camera cannot do', () => {
    const { recipe, notes } = applySettings(
      base,
      { film: 'Reala Ace', clarity: -2, iso: 400 },
      { ...xpro3, clarity: false },
    )
    expect(recipe.film).toBe('Classic Chrome')
    expect(recipe.clarity).toBe(0)
    expect(notes).toHaveLength(3)
  })

  it('keeps exposure in shooting notes', () => {
    const { recipe } = applySettings(base, { ev: 0.4 }, xm5)
    expect(recipe.shoot).toEqual({ ev: [0.33, 0.33] })
    expect(applySettings(recipe, { ev: 0 }, xm5).recipe.shoot).toBeUndefined()
  })

  it('turns an answer into a proposal with its changes', () => {
    const p = readAgentReply(
      '{"reply": "Warmer and softer.", "set": {"wb_shift": [4, -6], "highlight": -1}}',
      base,
      xm5,
    )
    expect(p.reply).toBe('Warmer and softer.')
    expect(p.changes.map((c) => c.label)).toEqual(['White balance', 'Highlight'])
    expect(p.recipe.highlight).toBe(-1)
  })

  it('rejects a set that is not an object, so the model is asked again', () => {
    expect(() =>
      readAgentReply('{"reply": "Warmed it.", "set": [{"wb_shift": [4, -6]}]}', base, xm5),
    ).toThrow(/"set" must be an object/)
  })

  it('allows an answer with no changes', () => {
    const p = readAgentReply('{"reply": "Classic Chrome is muted.", "set": {}}', base, xm5)
    expect(p.changes).toEqual([])
  })
})

describe('runAgent', () => {
  it('sends the recipe and recent conversation', async () => {
    const model = fakeModel(['{"reply": "ok", "set": {"color": 2}}'])
    const p = await runAgent(model, {
      recipe: base,
      request: 'more colour',
      history: [
        { role: 'user', text: 'hi' },
        { role: 'assistant', text: 'hello' },
      ],
      camera: xm5,
    })
    expect(p.recipe.color).toBe(2)
    expect(model.prompts[0]).toContain('"film":"Classic Chrome"')
    expect(model.prompts[0]).toContain('You: hello')
    expect(model.prompts[0]).toMatch(/User: more colour$/)
  })

  it('retries once with what was wrong', async () => {
    const model = fakeModel([
      'I would add grain.',
      '{"reply": "Added grain.", "set": {"grain": "weak"}}',
    ])
    const p = await runAgent(model, { recipe: base, request: 'grain', camera: xm5 })
    expect(p.recipe.grain).toBe('weak-small')
    expect(model.prompts[1]).toContain('could not be used (the answer had no JSON object)')
  })

  it('gives up after the attempts', async () => {
    const model = fakeModel(['nope', '{"set": {"film": "Portra"}}'])
    await expect(runAgent(model, { recipe: base, request: 'portra', camera: xm5 })).rejects.toThrow(
      /no film called "Portra"/,
    )
  })

  it('keeps the prompt short', () => {
    const history = Array.from({ length: 20 }, (_, i) => ({
      role: 'user' as const,
      text: `turn ${i}`,
    }))
    const prompt = agentPrompt(base, 'x', history)
    expect(prompt).not.toContain('turn 13')
    expect(prompt).toContain('turn 14')
  })
})

describe('suggestByRules', () => {
  it('understands common requests', () => {
    const p = suggestByRules(base, 'make it warmer with less contrast', xm5)
    expect(p.recipe.wb_shift).toEqual([4, -6])
    expect(p.recipe).toMatchObject({ highlight: -1, shadow: -1 })
    expect(p.reply).toBe('Warmed the white balance, lowered contrast.')
  })

  it('scales with a bit and a lot', () => {
    expect(suggestByRules(base, 'a bit more contrast', xm5).recipe.highlight).toBe(0.5)
    expect(suggestByRules(base, 'much more grain', xm5).recipe.grain).toBe('strong-small')
    expect(suggestByRules(base, 'too warm', xm5).recipe.wb_shift).toEqual([0, -2])
  })

  it('switches to black and white', () => {
    expect(suggestByRules(base, 'black and white please', xm5).recipe.film).toBe('Acros')
  })

  it('nudges exposure from where it is', () => {
    const once = suggestByRules(base, 'brighter', xm5).recipe
    expect(suggestByRules(once, 'brighter', xm5).recipe.shoot?.ev).toEqual([0.67, 0.67])
  })

  it('says what it understands when nothing matched', () => {
    const p = suggestByRules(base, 'like a summer afternoon in Rome', xm5)
    expect(p.changes).toEqual([])
    expect(p.reply).toMatch(/warmer/)
  })
})
