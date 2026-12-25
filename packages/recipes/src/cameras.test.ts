import { describe, expect, it } from 'vitest'

import { cameraByModel, CAMERAS, fitOf, recipeIssues } from './cameras.ts'
import { importRecipeText } from './importText.ts'
import { normalize, type Recipe } from './recipe.ts'
import { recipeLines } from './share.ts'
import { STARTER_RECIPES } from './starters.ts'

const xm5 = cameraByModel('X-M5')!
const x100v = cameraByModel('X100V')!

describe('cameras', () => {
  it('finds a profile however the model is spelled', () => {
    expect(cameraByModel('X100VI')?.id).toBe('x100vi')
    expect(cameraByModel('Fujifilm x-t30 ii')?.name).toBe('X-T30 II')
    expect(cameraByModel('X-T6')).toBeUndefined()
    expect(new Set(CAMERAS.map((c) => c.id)).size).toBe(CAMERAS.length)
  })

  it('rates a recipe label against a camera', () => {
    expect(fitOf('X-T5 (X-Trans V)', xm5)).toBe('fits')
    expect(fitOf('X100V (X-Trans IV)', xm5)).toBe('older')
    expect(fitOf('X-T5 (X-Trans V)', x100v)).toBe('newer')
    expect(fitOf('X-T6', xm5)).toBe('newer')
    expect(fitOf(null, xm5)).toBe('unknown')
    expect(fitOf('X-Trans', xm5)).toBe('unknown')
    expect(fitOf('X-T3 (X-Trans III)', xm5)).toBe('older')
    expect(fitOf('X100F', xm5)).toBe('older')
  })

  it('lists what a camera cannot do', () => {
    const reala: Recipe = { name: 'R', film: 'Reala Ace', clarity: -2 }
    expect(recipeIssues(reala, xm5)).toEqual([])
    expect(recipeIssues(reala, x100v).map((i) => i.level)).toEqual(['error'])
    expect(recipeIssues(reala, cameraByModel('X-Pro3')!).map((i) => i.level)).toEqual(['error'])
    const noClarity = { ...x100v, clarity: false }
    expect(recipeIssues(reala, noClarity).map((i) => i.level)).toEqual(['error', 'warn'])
  })
})

describe('share text', () => {
  it('reads back into the same recipe', () => {
    const withShoot: Recipe = {
      ...STARTER_RECIPES[0]!,
      wb: 'auto-white',
      shoot: { iso: { auto: true, min: 320, max: 6400 }, ev: [-0.33, 0.67], dr_priority: 'off' },
    }
    for (const r of [
      ...STARTER_RECIPES,
      withShoot,
      { name: 'K', film: 'Provia', wb: 5250 } as Recipe,
    ]) {
      const back = importRecipeText(recipeLines(r).join('\n'))
      expect(back.recipe).not.toBeNull()
      expect(normalize(back.recipe!)).toEqual(normalize(r))
    }
  })
})
