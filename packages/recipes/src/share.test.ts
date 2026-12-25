import { describe, expect, it } from 'vitest'

import { shareMessage } from './share.ts'
import { STARTER_RECIPES } from './starters.ts'

const recipe = STARTER_RECIPES[0]!
const url = 'https://fujixweekly.com/2024/01/01/kodachrome-64/'

describe('shareMessage', () => {
  it('credits the author and site with the link', () => {
    const msg = shareMessage(recipe, {
      title: 'Kodachrome 64',
      url,
      author: 'Ritchie Roesch',
      site: 'Fuji X Weekly',
    })
    expect(msg.endsWith(`Recipe: Kodachrome 64 by Ritchie Roesch (Fuji X Weekly)\n${url}`)).toBe(
      true,
    )
  })

  it('keeps just the title and link when there is no author or site', () => {
    expect(
      shareMessage(recipe, { title: 'Kodachrome 64', url }).endsWith(
        `Recipe: Kodachrome 64\n${url}`,
      ),
    ).toBe(true)
  })

  it('adds nothing for a recipe with no page', () => {
    expect(shareMessage(recipe)).not.toContain('Recipe:')
  })
})
