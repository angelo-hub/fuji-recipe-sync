import { describe, expect, it } from 'vitest'

import { runAgent, topicAllowed, type LanguageModel, type LookupResult } from './agent.ts'
import { cameraByModel } from './cameras.ts'
import {
  GENERATIONS,
  SIMULATIONS,
  STOCKS,
  knowledgeFor,
  simulationsIn,
  stockSketch,
  stocksIn,
} from './knowledge.ts'
import { FILMS, type Recipe } from './recipe.ts'
import { suggestByRules } from './rules.ts'
import { STARTER_RECIPES } from './starters.ts'
import { runStudio, studioByRules, studioContext } from './studio.ts'
import { parseRecipe } from './validate.ts'

const xm5 = cameraByModel('X-M5')!
const xt4 = cameraByModel('X-T4')!
const base: Recipe = { name: 'Mine', film: 'Provia', sharpness: 2 }

function fakeModel(answers: string[]): LanguageModel & { prompts: string[]; system: string[] } {
  const prompts: string[] = []
  const system: string[] = []
  return {
    prompts,
    system,
    generate: async ({ prompt, instructions }) => {
      prompts.push(prompt)
      system.push(instructions)
      return answers.shift() ?? ''
    },
  }
}

describe('the knowledge base', () => {
  it('describes every film simulation', () => {
    for (const f of FILMS) expect(SIMULATIONS[f].look.length).toBeGreaterThan(10)
  })

  it('has a valid starting point for every stock, on every camera', () => {
    for (const s of STOCKS)
      for (const cam of [xm5, xt4]) {
        const sketch = stockSketch(s, cam)
        expect(parseRecipe(sketch).ok).toBe(true)
        expect(cam.films).toContain(sketch.film)
      }
  })

  it('finds stocks by the names people use', () => {
    expect(stocksIn('like tri-x pushed')[0]?.name).toBe('Kodak Tri-X 400')
    expect(stocksIn('Portra 160 for portraits')[0]?.name).toBe('Kodak Portra 160')
    expect(stocksIn('portra but warmer')[0]?.name).toBe('Kodak Portra 400')
    expect(stocksIn('cinestill 800t at night')[0]?.name).toBe('CineStill 800T')
    expect(stocksIn('Superia Reala')).toEqual([])
    expect(stocksIn('golden hour')).toEqual([])
    expect(stocksIn('Kodachrome then Ektar').map((s) => s.name)).toEqual([
      'Kodachrome 64',
      'Kodak Ektar 100',
    ])
  })

  it('finds simulations, longest name first', () => {
    expect(simulationsIn('classic negative vs classic chrome').toSorted()).toEqual([
      'Classic Chrome',
      'Classic Neg',
    ])
    expect(simulationsIn('an Acros recipe with Acros grain')).toEqual(['Acros'])
    expect(simulationsIn('acros + r')).toEqual(['Acros+R'])
    expect(stocksIn('warmer under tungsten lighting')).toEqual([])
    expect(stocksIn('my vision for this')).toEqual([])
    expect(stocksIn('Vision3 500T at night').map((x) => x.name)).toEqual(['CineStill 800T'])
    expect(stocksIn('Vision3 250D').map((x) => x.name)).toEqual(['CineStill 50D'])
    expect(simulationsIn('eterna bleach bypass')).toEqual(['Eterna Bleach'])
    expect(simulationsIn('acros+r')).toEqual(['Acros+R'])
  })

  it('places each supported camera in its generation', () => {
    expect(GENERATIONS.find((g) => g.test.test('X-M5'))?.id).toBe('X-Trans V')
    expect(GENERATIONS.find((g) => g.test.test('X-T30 II'))?.id).toBe('X-Trans IV')
    expect(GENERATIONS.find((g) => g.test.test('X100F'))?.id).toBe('X-Trans III')
  })

  it('sends only the notes a request needs', () => {
    expect(knowledgeFor('warmer please', xm5).lines).toEqual([])
    const k = knowledgeFor('make it look like Portra 400', xm5)
    expect(k.lines[0]).toMatch(/^Kodak Portra 400 \(colour negative/)
    expect(k.lines[0]).toContain('"film":"Classic Chrome"')
    expect(k.lines[1]).toMatch(/^Classic Chrome film simulation/)
    const port = knowledgeFor('I have an X-T2 recipe, will it work?', xm5).lines
    expect(port[0]).toMatch(/^X-Trans III/)
    expect(port[1]).toMatch(/^The user's X-M5: X-Trans V/)
  })

  it('says when the camera lacks a simulation and falls back', () => {
    expect(knowledgeFor('nostalgic neg', xt4).lines[0]).toContain('Not on the X-T4')
    const seventies = STOCKS.find((s) => s.name.startsWith('1970s'))!
    expect(stockSketch(seventies, xt4).film).toBe('Classic Neg')
    expect(stockSketch(seventies, xm5).film).toBe('Nostalgic Neg')
  })
})

describe('the assistant with knowledge', () => {
  it('puts notes in the prompt', async () => {
    const model = fakeModel(['{"reply":"ok","set":{"color":1}}'])
    await runAgent(model, { recipe: base, request: 'more like kodachrome', camera: xm5 })
    expect(model.prompts[0]).toContain('Notes:\n- Kodachrome 64 (slide')
    expect(model.system[0]).not.toContain('"lookup"')
  })

  it('looks a topic up once, without using an attempt', async () => {
    const model = fakeModel([
      '{"lookup": "Wes Anderson"}',
      '{"reply":"False colour infrared: reds for green.","set":{"color":4}}',
    ])
    const asked: string[] = []
    const lookup = async (topic: string): Promise<LookupResult> => {
      asked.push(topic)
      return {
        title: 'Wes Anderson',
        url: 'https://en.wikipedia.org/wiki/Wes_Anderson',
        text: 'Pastel.',
      }
    }
    const p = await runAgent(model, {
      recipe: base,
      request: 'a wes anderson look',
      camera: xm5,
      lookup,
      attempts: 1,
    })
    expect(asked).toEqual(['Wes Anderson'])
    expect(model.system[0]).toContain('"lookup"')
    expect(model.prompts[1]).toContain('Lookup "Wes Anderson": Wes Anderson. Pastel.')
    expect(p.recipe.color).toBe(4)
    expect(p.sources).toEqual([
      { title: 'Wes Anderson', url: 'https://en.wikipedia.org/wiki/Wes_Anderson' },
    ])
  })

  it('looks up a film the notes lack before asking, and shows it', async () => {
    const model = fakeModel(['{"reply":"Soft and warm.","set":{"color":-1}}'])
    const shown: string[] = []
    const lookup = async (topic: string): Promise<LookupResult> => ({
      title: 'Fujicolor Natura 1600',
      url: 'https://en.wikipedia.org/wiki/Natura',
      text: `About ${topic}.`,
    })
    const p = await runAgent(model, {
      recipe: base,
      request: 'like Natura 1600 at night',
      camera: xm5,
      lookup,
      onLookup: (t) => shown.push(t),
    })
    expect(shown).toEqual(['natura 1600'])
    expect(model.prompts[0]).toContain('Lookup "natura 1600": Fujicolor Natura 1600. About')
    expect(p.sources?.[0]?.title).toBe('Fujicolor Natura 1600')
  })

  it('refuses a second lookup and survives a failing one', async () => {
    const model = fakeModel([
      '{"lookup": "a"}',
      '{"lookup": "b"}',
      '{"reply":"done","set":{"shadow":1}}',
    ])
    const lookup = async (): Promise<LookupResult> => {
      throw new Error('offline')
    }
    const p = await runAgent(model, { recipe: base, request: 'a or b', camera: xm5, lookup })
    expect(model.prompts[1]).toContain('Lookup "a": nothing found.')
    expect(model.prompts[2]).toContain('No more lookups')
    expect(p.recipe.shadow).toBe(1)
    expect(p.sources).toBeUndefined()
  })

  it('offers a named stock to the studio as a reference', async () => {
    const req = {
      request: 'a tri-x look for street',
      references: STARTER_RECIPES.map((recipe) => ({ recipe })),
      camera: xm5,
      taken: [],
    }
    const ctx = studioContext(req)
    expect(ctx.refs[0]?.recipe.name).toBe('Tri-X 400')
    expect(ctx.notes[0]).not.toContain('Starting point')
    const model = fakeModel(['{"reply":"Gritty.","name":"Street X","base":"Tri-X 400","set":{}}'])
    const p = await runStudio(model, req)
    expect(p.recipe.film).toBe('Acros+Ye')
    expect(p.basedOn).toBe('Tri-X 400')
  })
})

describe('basic suggestions with knowledge', () => {
  it('moves toward a named stock, then applies the other words', () => {
    const p = suggestByRules(base, 'like portra 400 but warmer', xm5)
    expect(p.recipe.film).toBe('Classic Chrome')
    expect(p.recipe.sharpness).toBe(2) // settings the stock leaves alone stay
    expect(p.recipe.wb_shift).toEqual([5, -6])
    expect(p.recipe.shoot?.ev).toEqual([0.33, 0.33])
    expect(p.reply).toBe('Moved toward Kodak Portra 400, warmed the white balance.')
  })

  it('keeps black and white when asked', () => {
    const p = suggestByRules(base, 'portra but black and white', xm5)
    expect(p.recipe.film).toBe('Acros')
  })

  it('starts a studio draft from a named stock', () => {
    const p = studioByRules({
      request: 'Ektar 100',
      references: STARTER_RECIPES.map((recipe) => ({ recipe })),
      camera: xm5,
      taken: [],
    })
    expect(p.recipe.film).toBe('Velvia')
    expect(p.recipe.name).toBe('Ektar 100')
    expect(p.reply).toMatch(/^A Kodak Ektar 100 look: the most saturated negative/)
  })
})

describe('stocks and your own recipes', () => {
  const mine: Recipe = { name: 'Portra 400', film: 'Astia', color: -1 }
  const req = {
    request: 'portra 400 for the beach',
    references: [{ id: 'lib-1', recipe: mine }, ...STARTER_RECIPES.map((recipe) => ({ recipe }))],
    camera: xm5,
    taken: ['Portra 400'],
  }

  it('uses your recipe of the same name instead of the sketch', () => {
    const ctx = studioContext(req)
    expect(ctx.refs.filter((r) => r.recipe.name === 'Portra 400')).toEqual([
      { id: 'lib-1', recipe: mine },
    ])
    const p = studioByRules(req)
    expect(p.recipe.film).toBe('Astia')
    expect(p.basedOnId).toBe('lib-1')
  })

  it('names the library recipe only when it was the start', async () => {
    const sketchOnly = { ...req, references: STARTER_RECIPES.map((recipe) => ({ recipe })) }
    expect(studioByRules(sketchOnly).basedOnId).toBeUndefined()
    const model = fakeModel(['{"reply":"ok","name":"Beach","base":"Portra 400","set":{}}'])
    expect((await runStudio(model, req)).basedOnId).toBe('lib-1')
  })

  it('stops before the model when the request is cancelled during a lookup', async () => {
    const model = fakeModel(['{"reply":"ok","set":{"color":1}}'])
    let cancelled = false
    const lookup = async (): Promise<LookupResult> => {
      cancelled = true // the chat was cleared while Wikipedia answered
      return { title: 'Natura', url: 'https://en.wikipedia.org/wiki/N', text: 'x' }
    }
    await expect(
      runAgent(model, {
        recipe: base,
        request: 'like natura 1600',
        camera: xm5,
        lookup,
        cancelled: () => cancelled,
      }),
    ).rejects.toThrow('cancelled')
    expect(model.prompts).toEqual([])
  })
})

describe('what a lookup may send', () => {
  it("allows the user's words and film vocabulary only", () => {
    expect(topicAllowed('Kodak Aerochrome', 'an aerochrome look')).toBe(true)
    expect(topicAllowed('aerochrome', "aerochrome's colours")).toBe(true)
    expect(topicAllowed('Summer Beach recipe Classic Chrome', 'aerochrome look')).toBe(false)
    expect(topicAllowed('film', 'aerochrome look')).toBe(false)
    expect(topicAllowed('Aerochrome 秘密の旅行', 'an aerochrome look')).toBe(false)
    expect(topicAllowed('Aerochrome 🎂', 'an aerochrome look')).toBe(false)
    expect(topicAllowed('フジカラー', 'フジカラー みたいに')).toBe(true)
  })

  it('refuses a topic from the context and tells the model why', async () => {
    const model = fakeModel([
      '{"lookup": "Grandma birthday Velvia"}',
      '{"reply":"ok","set":{"color":1}}',
    ])
    const sent: string[] = []
    const lookup = async (t: string): Promise<LookupResult | undefined> => {
      sent.push(t)
      return undefined
    }
    await runAgent(model, { recipe: base, request: 'more saturated', camera: xm5, lookup })
    expect(sent).toEqual([])
    expect(model.prompts[1]).toContain('was not made')
  })

  it('reports when a lookup settles', async () => {
    const events: string[] = []
    const model = fakeModel(['{"reply":"ok","set":{"color":1}}'])
    await runAgent(model, {
      recipe: base,
      request: 'like natura 1600',
      camera: xm5,
      lookup: async () => undefined,
      onLookup: (t) => events.push(`start ${t}`),
      onLookupDone: () => events.push('done'),
    })
    expect(events).toEqual(['start natura 1600', 'done'])
  })
})

describe('stocks against recipes the camera cannot use', () => {
  it('keeps the sketch when your same-named recipe does not suit the camera', () => {
    const reala: Recipe = { name: 'Ektar 100', film: 'Reala Ace' }
    const xt4 = cameraByModel('X-T4')!
    const req = {
      request: 'ektar 100',
      references: [{ id: 'lib-9', recipe: reala }],
      camera: xt4,
      taken: ['Ektar 100'],
    }
    expect(studioContext(req).refs[0]).toEqual({
      recipe: stockSketch(
        STOCKS.find((s) => s.name === 'Kodak Ektar 100')!,
        xt4,
      ),
    })
    const p = studioByRules(req)
    expect(p.recipe.film).toBe('Velvia')
    expect(p.basedOnId).toBeUndefined()
  })
})

describe('the studio reference limit', () => {
  it('keeps a stand-in for a named stock inside the limit', () => {
    const portras = Array.from({ length: 9 }, (_, i) => ({
      id: `p${i}`,
      recipe: { name: `Portra ${i}`, film: 'Classic Chrome' } as Recipe,
    }))
    const trix = { id: 't', recipe: { name: 'Tri-X 400', film: 'Acros' } as Recipe }
    const refs = studioContext({
      request: 'portra 400 and tri-x',
      references: [...portras, trix],
      camera: xm5,
      taken: [],
    }).refs
    expect(refs).toHaveLength(10)
    expect(refs.map((r) => r.recipe.name)).toContain('Tri-X 400')
    expect(refs[0]?.recipe.name).toBe('Portra 400')
  })
})
