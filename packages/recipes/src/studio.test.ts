import { describe, expect, it } from 'vitest'

import type { LanguageModel } from './agent.ts'
import { cameraByModel } from './cameras.ts'
import type { Recipe } from './recipe.ts'
import { STARTER_RECIPES } from './starters.ts'
import {
  briefJson,
  pickReferences,
  asksForMoreGrain,
  asksForNewRecipe,
  readStudioReply,
  runStudio,
  studioContext,
  studioByRules,
  studioPrompt,
  type Reference,
} from './studio.ts'

const xm5 = cameraByModel('X-M5')!
const kodachrome: Recipe = {
  name: 'Kodachrome 64',
  film: 'Classic Chrome',
  wb_shift: [2, -5],
  shadow: 1,
  grain: 'weak-small',
}
const acros: Recipe = { name: 'Street Acros', film: 'Acros', shadow: 2, grain: 'strong-small' }
const refs: Reference[] = [
  { id: 'a', recipe: kodachrome },
  { id: 'b', recipe: acros },
  ...STARTER_RECIPES.map((recipe) => ({ recipe })),
]
const taken = refs.map((r) => r.recipe.name)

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

describe('studio references', () => {
  it('writes recipes compactly, leaving out neutral settings', () => {
    expect(briefJson({ name: 'X', film: 'Provia', highlight: 0, grain: 'off', color: 2 })).toBe(
      '{"name":"X","film":"Provia","color":2}',
    )
  })

  it('picks references by name and by look', () => {
    expect(pickReferences('like kodachrome but colder', refs, xm5, 1)[0]!.recipe.name).toBe(
      'Kodachrome 64',
    )
    expect(pickReferences('gritty black and white', refs, xm5, 1)[0]!.recipe.film).toMatch(
      /Acros|Mono/,
    )
  })

  it('keeps the prompt to a few references', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      recipe: { ...kodachrome, name: `R${i}` },
    }))
    const prompt = studioPrompt('x', pickReferences('x', many, xm5), undefined, [])
    expect(prompt.split('\n').filter((l) => l.startsWith('{')).length).toBe(10)
  })
})

describe('readStudioReply', () => {
  it('starts from the named reference and applies the changes', () => {
    const p = readStudioReply(
      '{"reply":"Colder.","name":"Winter Chrome","base":"kodachrome 64","set":{"wb_shift":[-1,2]}}',
      refs,
      undefined,
      xm5,
      taken,
    )
    expect(p.basedOn).toBe('Kodachrome 64')
    expect(p.recipe).toMatchObject({
      name: 'Winter Chrome',
      film: 'Classic Chrome',
      shadow: 1,
      wb_shift: [-1, 2],
    })
    expect(p.changes.map((c) => c.label)).toEqual(['White balance'])
  })

  it('starts blank for null and keeps names unique', () => {
    const p = readStudioReply(
      '{"reply":"Bright.","name":"Kodachrome 64","base":null,"set":{"film":"Velvia","color":3}}',
      refs,
      undefined,
      xm5,
      taken,
    )
    expect(p.basedOn).toBeUndefined()
    expect(p.recipe).toMatchObject({ film: 'Velvia', color: 3, name: 'Kodachrome 2' })
  })

  it('refines the draft and keeps its name', () => {
    const draft = { ...kodachrome, name: 'Winter Chrome' }
    const p = readStudioReply(
      '{"reply":"More grain.","base":"draft","set":{"grain":"strong-small"}}',
      refs,
      draft,
      xm5,
      taken,
    )
    expect(p.recipe).toMatchObject({ name: 'Winter Chrome', grain: 'strong-small' })
  })

  it('rejects a base that is not a reference', () => {
    expect(() =>
      readStudioReply(
        '{"reply":"x","name":"y","base":"Portra 400","set":{}}',
        refs,
        undefined,
        xm5,
        taken,
      ),
    ).toThrow(/not one of the reference recipes/)
  })
})

describe('refining a draft', () => {
  // A warm Classic Chrome draft with no grain, as the first answer of a chat.
  const draft: Recipe = {
    name: 'Summer Fade',
    film: 'Classic Chrome',
    wb_shift: [2, -4],
    shadow: -1,
  }

  it('keeps the draft when the model picks a reference for a tweak', () => {
    // "add film grain" made the model start from a recipe that has grain.
    const p = readStudioReply(
      '{"reply":"Added grain.","name":"Grainy Street","base":"Street Acros","set":{"grain":"weak-small"}}',
      refs,
      draft,
      xm5,
      taken,
      'add film grain',
    )
    expect(p.basedOn).toBeUndefined()
    expect(p.recipe).toMatchObject({
      name: 'Summer Fade',
      film: 'Classic Chrome',
      wb_shift: [2, -4],
      shadow: -1,
      grain: 'weak-small',
    })
    expect(p.changes.map((c) => c.label)).toEqual(['Grain'])
  })

  it('keeps the draft when the model starts blank for a tweak', () => {
    const p = readStudioReply(
      '{"reply":"Grain.","base":null,"set":{"grain":"weak-small"}}',
      refs,
      draft,
      xm5,
      taken,
      'add film grain',
    )
    expect(p.recipe).toMatchObject({ film: 'Classic Chrome', shadow: -1, grain: 'weak-small' })
  })

  it('keeps the draft when the base is not a reference at all', () => {
    const p = readStudioReply(
      '{"reply":"Grain.","base":"Portra 400","set":{"grain":"weak-small"}}',
      refs,
      draft,
      xm5,
      taken,
      'more grain',
    )
    expect(p.recipe).toMatchObject({ name: 'Summer Fade', grain: 'weak-small' })
  })

  it('switches to a reference the user names', () => {
    const p = readStudioReply(
      '{"reply":"Kodachrome instead.","name":"Kodachrome Fade","base":"Kodachrome 64","set":{"shadow":-1}}',
      refs,
      draft,
      xm5,
      taken,
      'make it from Kodachrome 64',
    )
    expect(p.basedOn).toBe('Kodachrome 64')
    expect(p.recipe).toMatchObject({ name: 'Kodachrome Fade', wb_shift: [2, -5], shadow: -1 })
  })

  it('starts over when asked', () => {
    const p = readStudioReply(
      '{"reply":"Fresh start.","name":"Velvia Pop","base":null,"set":{"film":"Velvia","color":3}}',
      refs,
      draft,
      xm5,
      taken,
      'start over with something vivid',
    )
    expect(p.recipe).toMatchObject({ name: 'Velvia Pop', film: 'Velvia', color: 3 })
    expect(p.recipe.shadow ?? 0).toBe(0)
  })

  it('keeps the name unless asked to rename', () => {
    const answer =
      '{"reply":"Grain.","name":"Grainy Fade","base":"draft","set":{"grain":"weak-small"}}'
    expect(readStudioReply(answer, refs, draft, xm5, taken, 'add grain').recipe.name).toBe(
      'Summer Fade',
    )
    expect(
      readStudioReply(answer, refs, draft, xm5, taken, 'add grain and call it something new').recipe
        .name,
    ).toBe('Grainy Fade')
  })

  it('leads the prompt with the draft and sends fewer references', () => {
    const req = { request: 'add film grain', references: refs, draft, camera: xm5, taken }
    const ctx = studioContext(req)
    expect(ctx.refs.length).toBeLessThanOrEqual(4)
    const prompt = studioPrompt(req.request, ctx.refs, draft, [])
    expect(prompt.startsWith('Current draft (refine this): {"name":"Summer Fade"')).toBe(true)
  })

  it('reads the draft named by its own name, and steps grain up (the reported chat)', () => {
    // From a phone: a monochrome draft with strong-small grain, "add some film grain?",
    // and the model answered with the draft's name as the base.
    const subtle: Recipe = {
      name: 'Subtle Acros',
      film: 'Acros',
      grain: 'strong-small',
      dr: 400,
      highlight: -1,
      shadow: 1,
      sharpness: -2,
      nr: -4,
      clarity: -1,
    }
    for (const set of ['{"grain":"strong-small"}', '{}']) {
      const p = readStudioReply(
        `{"reply":"More grain.","name":"Subtle Acros","base":"Subtle Acros","set":${set}}`,
        refs,
        subtle,
        xm5,
        taken,
        'add some film grain?',
      )
      expect(p.recipe).toMatchObject({ ...subtle, grain: 'weak-large' })
      expect(p.changes.map((c) => c.label)).toEqual(['Grain'])
    }
  })

  it('leaves grain alone when asked for less', () => {
    const grainy = { ...draft, grain: 'strong-large' as const }
    const p = readStudioReply(
      '{"reply":"Less.","base":"draft","set":{"grain":"weak-small"}}',
      refs,
      grainy,
      xm5,
      taken,
      'less grain',
    )
    expect(p.recipe.grain).toBe('weak-small')
  })

  it('adds grain only for a part of the request that asks for it', () => {
    // From review: grain must not change for these.
    expect(asksForMoreGrain('more contrast, keep grain unchanged')).toBe(false)
    expect(asksForMoreGrain('make it warmer, but do not add grain')).toBe(false)
    expect(asksForMoreGrain('less grain')).toBe(false)
    // And must step up for these.
    expect(asksForMoreGrain('less contrast and more grain')).toBe(true)
    expect(asksForMoreGrain('add grain, no color cast')).toBe(true)
    expect(asksForMoreGrain('add some film grain?')).toBe(true)
    expect(asksForMoreGrain('make it grainier')).toBe(true)

    const p = readStudioReply(
      '{"reply":"Deeper shadows.","base":"draft","set":{"shadow":1}}',
      refs,
      draft,
      xm5,
      taken,
      'more contrast, keep grain unchanged',
    )
    expect(p.recipe.grain ?? 'off').toBe('off')
  })

  it('keeps the draft for a tweak that says "different"', () => {
    const p = readStudioReply(
      '{"reply":"Shade.","base":"Street Acros","set":{"wb":"shade"}}',
      refs,
      draft,
      xm5,
      taken,
      'use a different white balance',
    )
    expect(p.recipe).toMatchObject({ name: 'Summer Fade', film: 'Classic Chrome', wb: 'shade' })
  })

  it('switches to a film stock named by a short alias', () => {
    const req = { request: 'use Tri-X', references: refs, draft, camera: xm5, taken }
    const { refs: sent } = studioContext(req)
    const trix = sent.find((r) => /tri-?x/i.test(r.recipe.name))
    expect(trix).toBeDefined()
    const p = readStudioReply(
      `{"reply":"Tri-X.","base":"${trix!.recipe.name}","set":{}}`,
      sent,
      draft,
      xm5,
      taken,
      req.request,
    )
    expect(p.basedOn).toBe(trix!.recipe.name)
    expect(p.recipe.film).toBe(trix!.recipe.film)
  })

  it('lets a restart pick a reference that shares the draft name', () => {
    const named = { ...draft, name: 'Street Acros' }
    const answer = '{"reply":"Again.","base":"Street Acros","set":{}}'
    expect(readStudioReply(answer, refs, named, xm5, taken, 'add grain').recipe.film).toBe(
      'Classic Chrome',
    )
    const p = readStudioReply(answer, refs, named, xm5, taken, 'start over from Street Acros')
    expect(p.basedOn).toBe('Street Acros')
    expect(p.recipe.film).toBe('Acros')
  })

  it('tells a tweak from a request for another recipe', () => {
    expect(asksForNewRecipe('add film grain')).toBe(false)
    expect(asksForNewRecipe('warmer and less contrast')).toBe(false)
    expect(asksForNewRecipe('try a different one')).toBe(true)
    expect(asksForNewRecipe('use a different white balance')).toBe(false)
    expect(asksForNewRecipe('a new look please')).toBe(true)
    expect(asksForNewRecipe('use Tri-X', 'Tri-X 400')).toBe(true)
    expect(asksForNewRecipe('use HP5', 'HP5 Plus')).toBe(true)
    expect(asksForNewRecipe("I'd like more grain", 'Street Acros')).toBe(false)
    expect(asksForNewRecipe('use street acros', 'Street Acros')).toBe(true)
    expect(asksForNewRecipe('more like portra', 'Portra 400')).toBe(true)
  })
})

describe('runStudio', () => {
  it('sends references and retries with the problem', async () => {
    const model = fakeModel([
      '{"reply":"x","name":"Cold","base":"Portra","set":{}}',
      '{"reply":"Cold Kodachrome.","name":"Cold Chrome","base":"Kodachrome 64","set":{"wb_shift":[0,3]}}',
    ])
    const p = await runStudio(model, {
      request: 'a cold kodachrome',
      references: refs,
      camera: xm5,
      taken,
    })
    expect(p.recipe.name).toBe('Cold Chrome')
    expect(model.prompts[0]).toContain('"name":"Kodachrome 64"')
    expect(model.prompts[1]).toContain('not one of the reference recipes')
  })
})

describe('studioByRules', () => {
  it('starts from the closest reference', () => {
    const p = studioByRules({
      request: 'kodachrome but cooler',
      references: refs,
      camera: xm5,
      taken,
    })
    expect(p.basedOn).toBe('Kodachrome 64')
    expect(p.recipe.name).toBe('Kodachrome 2')
    expect(p.recipe.wb_shift).toEqual([0, -3])
  })
})
