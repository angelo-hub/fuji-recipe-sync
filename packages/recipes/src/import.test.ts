import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { htmlToText, importRecipeText, nameFromTitle } from './importText.ts'
import {
  cameraFromTitle,
  fxwSlug,
  imagesIn,
  isRecipeTitle,
  pageTitle,
  parseFxwList,
  parseRecipePage,
} from './sources.ts'

// The settings paragraph of a Fuji X Weekly post, as the API returns it.
const FXW = readFileSync(new URL('./fixtures/fxw-settings.html', import.meta.url), 'utf8')

describe('importRecipeText', () => {
  it('reads the settings block of a recipe post', () => {
    const r = importRecipeText(FXW, { name: 'Kodak Portra 160 v2' })
    expect(r.recipe).toEqual({
      name: 'Kodak Portra 160 v2',
      film: 'Classic Chrome',
      grain: 'weak-small',
      color_chrome: 'weak',
      fx_blue: 'weak',
      wb: 'daylight',
      wb_shift: [4, -5],
      dr: 200,
      color: 0,
      sharpness: -1,
      nr: -4,
      clarity: -2,
      shoot: { iso: { auto: true, max: 6400 }, ev: [0.33, 1] },
    })
    // The Area Optimal DR lines (X-T6) are reported, not lost.
    expect(r.notes.filter((n) => n.includes('not part of a custom slot'))).toHaveLength(2)
  })

  it('reads pasted text with site spellings', () => {
    const text = `Name: Tri-X Push
• Film Simulation: ACROS + R
• Grain Effect: Strong, Large
• White Balance: Auto, −2 Red & +3 Blue
• Dynamic Range: DR-Auto
• Highlight: +1.5
• Shadow: +3
• Sharpness: +1
• Noise Reduction: −4
• Clarity: +3`
    const r = importRecipeText(text)
    expect(r.recipe).toMatchObject({
      name: 'Tri-X Push',
      film: 'Acros+R',
      grain: 'strong-large',
      wb: 'auto',
      wb_shift: [-2, 3],
      highlight: 1.5,
      shadow: 3,
      sharpness: 1,
      nr: -4,
      clarity: 3,
    })
    expect(r.recipe).not.toHaveProperty('dr')
    expect(r.notes.some((n) => n.startsWith('DR Auto'))).toBe(true)
  })

  it('maps Kelvin, Classic Negative and grain without a size', () => {
    const r = importRecipeText(
      'Film Simulation: Classic Negative\nGrain: Weak\nWhite Balance: 5250K, +1 R, -3 B\nHighlight Tone: +4.5',
    )
    expect(r.recipe).toMatchObject({
      film: 'Classic Neg',
      grain: 'weak-small',
      wb: 5250,
      wb_shift: [1, -3],
      highlight: 4,
    })
    expect(r.notes.join('\n')).toMatch(/no size[\s\S]*Highlight \+4\.5 adjusted to 4/)
  })

  it('does not read a fluorescent number as a red shift', () => {
    const r = importRecipeText('Film Simulation: Provia\nWhite Balance: Fluorescent 1')
    expect(r.recipe).toMatchObject({ wb: 'fluor1' })
    expect(r.recipe).not.toHaveProperty('wb_shift')
  })

  it('reads shooting settings in the ways sites write them', () => {
    const shoot = (lines: string) =>
      importRecipeText(`Film Simulation: Provia\n${lines}`).recipe?.shoot
    expect(shoot('ISO: Auto, ISO 320 to 3200\nExposure Compensation: +1 1/3')).toEqual({
      iso: { auto: true, min: 320, max: 3200 },
      ev: [1.33, 1.33],
    })
    expect(shoot('ISO: 400\nExposure: −2/3 to 0 (typically)\nD-Range Priority: Strong')).toEqual({
      iso: { auto: false, min: 400, max: 400 },
      ev: [-0.67, 0],
      dr_priority: 'strong',
    })
    expect(shoot('ISO: Auto up to ISO 12,800')).toEqual({ iso: { auto: true, max: 12800 } })
    expect(shoot('Highlight: 0')).toBeUndefined()
  })

  it('returns no recipe without a film simulation', () => {
    expect(importRecipeText('Just a blog post about lenses.').recipe).toBeNull()
  })
})

describe('page helpers', () => {
  it('turns HTML into lines and decodes entities', () => {
    expect(htmlToText('<p><strong>A &amp; B</strong><br>C&#8217;s</p><p>D</p>')).toBe(
      'A & B\nC’s\nD',
    )
  })

  it('names a recipe from a post title', () => {
    expect(
      nameFromTitle('Kodak Portra 400 v2 &#8212; Fujifilm X-T5 (X-Trans V) Film Simulation Recipe'),
    ).toBe('Kodak Portra 400 v2')
    expect(
      cameraFromTitle('Kodak Portra 400 v2 — Fujifilm X-T5 (X-Trans V) Film Simulation Recipe'),
    ).toBe('X-T5 (X-Trans V)')
  })

  it('finds the slug of a Fuji X Weekly link', () => {
    expect(
      fxwSlug('https://fujixweekly.com/2022/12/16/kodak-portra-400-v2-fujifilm-x-t5/?x=1'),
    ).toBe('kodak-portra-400-v2-fujifilm-x-t5')
    expect(fxwSlug('https://example.com/2022/12/16/a/')).toBeNull()
  })

  it('keeps single recipes and drops round-ups', () => {
    expect(isRecipeTitle('Everyday Forte — A Fujifilm X-T6 Film Simulation Recipe')).toBe(true)
    expect(isRecipeTitle('5 Must-Try Classic Chrome Recipes')).toBe(false)
    expect(isRecipeTitle('Reala Color — A Video Recipe for Fujifilm Cameras')).toBe(false)
    expect(isRecipeTitle('Why is Autofocus the Top Topic?')).toBe(false)
  })

  it('parses an API list page', () => {
    const page = parseFxwList(
      {
        found: 2,
        posts: [
          {
            ID: 1,
            title: 'Fortia Chrome &#8212; A Fujifilm X-T6 Film Simulation Recipe',
            URL: 'https://x/1',
            date: 'd',
            author: { name: 'R' },
          },
          {
            ID: 2,
            title: 'Why is Autofocus the Top Topic?',
            URL: 'https://x/2',
            date: 'd',
            author: { name: 'R' },
          },
        ],
      },
      1,
    )
    expect(page.posts.map((p) => p.name)).toEqual(['Fortia Chrome'])
    expect(page.hasMore).toBe(false)
  })

  it('reads a generic page: title, article and images', () => {
    const html = `<html><head><meta property="og:title" content="Ektar 100 | Some Blog"></head>
      <body><nav>Film Simulation: Velvia</nav><article><img src="https://cdn.example/a.jpg">
      <p>Film Simulation: Astia<br>Shadow: -1</p></article></body></html>`
    const page = parseRecipePage(html, 'https://example.com/ektar')
    expect(pageTitle(html)).toBe('Ektar 100 | Some Blog')
    expect(page.recipe).toMatchObject({ name: 'Ektar 100', film: 'Astia', shadow: -1 })
    expect(page.images).toEqual(['https://cdn.example/a.jpg'])
    expect(imagesIn('<img src="https://s.gravatar.com/x.png">')).toEqual([])
  })
})
