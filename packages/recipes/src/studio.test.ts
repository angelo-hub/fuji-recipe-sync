import { describe, expect, it } from 'vitest'

import type { LanguageModel } from './agent.ts'
import { cameraByModel } from './cameras.ts'
import type { Recipe } from './recipe.ts'
import { STARTER_RECIPES } from './starters.ts'
import {
  briefJson,
  pickReferences,
  readStudioReply,
  runStudio,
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
