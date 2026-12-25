import { describe, expect, it } from 'vitest'

import { adaptRecipe, isAdaptRequest, needsAdapting } from './adapt.ts'
import { cameraByModel, sourceFamily } from './cameras.ts'
import { cameraFromTitle } from './sources.ts'
import { unknownFilmIn } from './knowledge.ts'
import type { Recipe } from './recipe.ts'

const xt4 = cameraByModel('X-T4')!
const xpro3 = cameraByModel('X-Pro3')!
const xm5 = cameraByModel('X-M5')!

describe('adapting a recipe to the camera', () => {
  it('swaps a missing film for the nearest, keeping its character', () => {
    const r: Recipe = { name: 'Reala', film: 'Reala Ace', highlight: -1, shadow: 0 }
    const p = adaptRecipe(r, xt4, 'X-Trans V')
    expect(p.recipe.film).toBe('Provia')
    expect(p.recipe.highlight).toBe(-0.5)
    expect(p.recipe.shadow).toBe(0.5)
    expect(p.reply).toMatch(/^Reala Ace isn't on the X-T4, so I used Provia/)
  })

  it('uses the next stand-in when the first is missing too', () => {
    const r: Recipe = { name: 'Bleach', film: 'Eterna Bleach', clarity: -3, sharpness: 0 }
    const p = adaptRecipe(r, xpro3)
    expect(p.recipe.film).toBe('Eterna')
    expect(p.recipe.color).toBe(-2)
    expect(p.recipe.clarity).toBe(-3) // the X-Pro3 has Clarity
  })

  it('turns Clarity into sharpness on a camera without it', () => {
    const r: Recipe = { name: 'Soft', film: 'Provia', clarity: -3, sharpness: 0 }
    const p = adaptRecipe(r, { ...xt4, clarity: false })
    expect(p.recipe.clarity).toBe(0)
    expect(p.recipe.sharpness).toBe(-1)
    expect(p.reply).toContain('no Clarity, so I lowered sharpness')
  })

  it('moves FX Blue a step between X-Trans IV and V', () => {
    const r: Recipe = { name: 'Chrome', film: 'Classic Chrome', fx_blue: 'weak' }
    expect(adaptRecipe(r, xt4, 'X-Trans V').recipe.fx_blue).toBe('strong')
    expect(adaptRecipe(r, xm5, 'X-Trans IV').recipe.fx_blue).toBe('off')
    expect(adaptRecipe({ ...r, film: 'Provia' }, xt4, 'X-Trans V').changes).toEqual([])
  })

  it('says when there is nothing to do', () => {
    const r: Recipe = { name: 'Fine', film: 'Classic Chrome' }
    expect(needsAdapting(r, xm5)).toBe(false)
    expect(needsAdapting({ ...r, film: 'Reala Ace' }, xt4)).toBe(true)
    expect(needsAdapting(r, xt4, 'X-Trans V')).toBe(true)
    const p = adaptRecipe(r, xm5)
    expect(p.changes).toEqual([])
    expect(p.reply).toBe('This recipe already works on your X-M5; nothing to change.')
  })

  it('reads where a recipe came from', () => {
    expect(sourceFamily('X-T5 (X-Trans V)')).toBe('X-Trans V')
    expect(sourceFamily('X100F')).toBe('older')
    expect(sourceFamily('Fujifilm X-T30 II')).toBe('X-Trans IV')
    expect(sourceFamily(undefined)).toBeUndefined()
    const title = 'Fujifilm X-T30 II (X-Trans IV)'
    expect(sourceFamily(cameraFromTitle(title) ?? title)).toBe('X-Trans IV')
  })

  it('knows an adapt request', () => {
    for (const t of [
      'Adapt this for my X-T4',
      'make it work on my camera',
      'convert it for my X100V',
      'port this to X-Trans IV',
      'is this compatible?',
      'adapt this',
      'Convert it.',
      'please port this recipe',
    ])
      expect(isAdaptRequest(t)).toBe(true)
    for (const t of ['a bit warmer', 'convert it to black and white', 'adapt the tones'])
      expect(isAdaptRequest(t)).toBe(false)
  })

  it('stays fast on padded input', () => {
    const start = Date.now()
    expect(isAdaptRequest(`adapt it for ${' '.repeat(64000)}z`)).toBe(false)
    expect(isAdaptRequest(`adapt it for${'  \n'.repeat(20)}my camera`)).toBe(true)
    expect(Date.now() - start).toBeLessThan(50)
  })
})

describe('films the knowledge base lacks', () => {
  it('finds a film worth looking up', () => {
    expect(unknownFilmIn('make it look like Natura 1600')).toBe('natura 1600')
    expect(unknownFilmIn('an aerochrome vibe')).toBe('aerochrome')
    expect(unknownFilmIn('like lomography film')).toBe('lomography film')
    expect(unknownFilmIn('compare Kodachrome and Aerochrome')).toBe('aerochrome')
    expect(unknownFilmIn('kodachrome 64 or natura 1600')).toBe('natura 1600')
    expect(unknownFilmIn('Portra 400 or Natura 1600')).toBe('natura 1600')
  })

  it('leaves known films and plain words alone', () => {
    expect(unknownFilmIn('like portra 400')).toBeUndefined()
    expect(unknownFilmIn('kodachrome please')).toBeUndefined()
    expect(unknownFilmIn('shoot at 400')).toBeUndefined()
    expect(unknownFilmIn('set ISO 400')).toBeUndefined()
    expect(unknownFilmIn('white balance 3200')).toBeUndefined()
    expect(unknownFilmIn('exposure 100 and highlights 200')).toBeUndefined()
    expect(unknownFilmIn('the old film look')).toBeUndefined()
    expect(unknownFilmIn('warmer and monochrome')).toBeUndefined()
    expect(unknownFilmIn('a bit warmer')).toBeUndefined()
  })
})

describe('when to offer adapting', () => {
  it('only when it would change something', () => {
    const provia: Recipe = { name: 'P', film: 'Provia', fx_blue: 'weak' }
    expect(needsAdapting(provia, xt4, 'X-Trans V')).toBe(false)
    const mono: Recipe = { name: 'M', film: 'Acros' }
    expect(needsAdapting(mono, xt4, 'X-Trans V')).toBe(false)
    const maxed: Recipe = { name: 'C', film: 'Classic Chrome', fx_blue: 'strong' }
    expect(needsAdapting(maxed, xt4, 'X-Trans V')).toBe(false)
    expect(needsAdapting({ ...maxed, fx_blue: 'weak' }, xt4, 'X-Trans V')).toBe(true)
  })
})
