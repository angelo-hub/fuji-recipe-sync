import { describe, expect, it } from 'vitest'

import {
  describe as describeRecipe,
  describeShooting,
  evLabel,
  formatSigned,
  summary,
} from './format.ts'
import { LinkClient, type LinkEvent } from './protocol.ts'
import { cameraName, normalize, sameSettings, type Recipe } from './recipe.ts'
import { STARTER_RECIPES } from './starters.ts'
import { parseLibrary, parseRecipe } from './validate.ts'

describe('parseRecipe', () => {
  it('accepts every starter recipe', () => {
    for (const r of STARTER_RECIPES) expect(parseRecipe(r)).toEqual({ ok: true, recipe: r })
  })

  it('matches names case-insensitively and returns canonical spelling', () => {
    const r = parseRecipe({ name: 'x', film: 'classic CHROME', grain: 'Weak-Small', wb: 'AUTO' })
    expect(r).toEqual({
      ok: true,
      recipe: { name: 'x', film: 'Classic Chrome', grain: 'weak-small', wb: 'auto' },
    })
  })

  it('maps Eterna Bleach Bypass like the firmware', () => {
    const r = parseRecipe({ name: 'x', film: 'Eterna Bleach Bypass' })
    expect(r.ok && r.recipe.film).toBe('Eterna Bleach')
  })

  it('reports every problem', () => {
    const r = parseRecipe({ film: 'Kodachrome', highlight: 0.3, dr: 800, wb_shift: [10, 0] })
    expect(r).toMatchObject({ ok: false, errors: { length: 5 } })
  })

  it('takes Kelvin white balance', () => {
    expect(parseRecipe({ name: 'k', film: 'Provia', wb: 5600 }).ok).toBe(true)
    expect(parseRecipe({ name: 'k', film: 'Provia', wb: 20000 }).ok).toBe(false)
  })
})

describe('shooting settings', () => {
  const base = { name: 'X', film: 'Provia' }
  it('accepts and keeps them through normalize, but not in slot comparisons', () => {
    const r = parseRecipe({
      ...base,
      shoot: { iso: { auto: true, max: 6400 }, ev: [-0.33, 0.67], dr_priority: 'off' },
    })
    expect(r.ok).toBe(true)
    const recipe = (r as { recipe: Recipe }).recipe
    expect(normalize(recipe).shoot).toEqual(recipe.shoot)
    expect(sameSettings(recipe, { name: 'X', film: 'Provia' })).toBe(true)
    expect(describeShooting(recipe)).toEqual([
      { label: 'ISO', value: 'Auto, up to 6400' },
      { label: 'Exposure compensation', value: '-1/3 to +2/3' },
      { label: 'D-Range Priority', value: 'Off' },
    ])
  })
  it('rejects values the camera does not offer', () => {
    expect(parseRecipe({ ...base, shoot: { iso: { auto: false, min: 450 } } }).ok).toBe(false)
    expect(parseRecipe({ ...base, shoot: { ev: [0.5, 1] } }).ok).toBe(false)
    expect(parseRecipe({ ...base, shoot: { ev: [1, 0] } }).ok).toBe(false)
  })
  it('formats EV like the camera', () => {
    expect([0, 0.33, -0.67, 1, 1.33, -2.67].map(evLabel)).toEqual([
      '0',
      '+1/3',
      '-2/3',
      '+1',
      '+1 1/3',
      '-2 2/3',
    ])
  })
})

describe('parseLibrary', () => {
  it('reads the firmware file shape and lists skipped entries', () => {
    const lib = parseLibrary({ recipes: [STARTER_RECIPES[0], { name: 'Bad', film: 'Nope' }] })
    expect(lib.recipes).toHaveLength(1)
    expect(lib.skipped[0]).toMatch(/^"Bad": unknown film/)
  })
})

describe('recipe helpers', () => {
  it('cameraName keeps 14 printable ASCII characters', () => {
    expect(cameraName('  Golden Hour Café Special ')).toBe('Golden Hour Ca')
  })

  it('normalize drops colour fields for monochrome films', () => {
    const mono = normalize({ name: 'm', film: 'Acros+R', color: 2, color_chrome: 'strong' })
    expect(mono).not.toHaveProperty('color')
    expect(mono).not.toHaveProperty('color_chrome')
  })

  it('sameSettings ignores defaults and name beyond 14 chars', () => {
    const a: Recipe = { name: 'Golden Hour Xtra', film: 'Provia' }
    const b: Recipe = { name: 'Golden Hour Xt', film: 'Provia', grain: 'off', nr: 0 }
    expect(sameSettings(a, b)).toBe(true)
    expect(sameSettings(a, { ...b, nr: -4 })).toBe(false)
  })
})

describe('format', () => {
  it('formats signed values like the camera', () => {
    expect(formatSigned(1.5)).toBe('+1.5')
    expect(formatSigned(-2)).toBe('-2')
    expect(formatSigned(0)).toBe('0')
  })

  it('summarises and describes', () => {
    const r = STARTER_RECIPES[0]!
    expect(summary(r)).toBe('Classic Chrome · Auto R+2 B-4 · DR400')
    expect(describeRecipe(r).map((l) => l.label)).toContain('Color Chrome FX Blue')
    const mono = describeRecipe({ name: 'm', film: 'Acros' }).map((l) => l.label)
    expect(mono).not.toContain('Color')
  })
})

function setup() {
  const sent: Record<string, unknown>[] = []
  const events: LinkEvent[] = []
  const client = new LinkClient(
    async (line) => {
      sent.push(JSON.parse(line) as Record<string, unknown>)
    },
    (e) => events.push(e),
  )
  return { client, sent, events }
}

describe('LinkClient', () => {
  it('correlates replies by id and reports progress', async () => {
    const { client, sent } = setup()
    const steps: string[] = []
    const p = client.writeSlot(1, STARTER_RECIPES[0]!, (s) => steps.push(s))
    await Promise.resolve()
    const id = sent[0]!.id as number
    expect(sent[0]).toMatchObject({ op: 'slot.write', slot: 1 })
    client.receive(JSON.stringify({ id, event: 'progress', step: 'film' }))
    client.receive(JSON.stringify({ id, ok: true, slot: 1, recipe: STARTER_RECIPES[0] }))
    await expect(p).resolves.toEqual(STARTER_RECIPES[0])
    expect(steps).toEqual(['film'])
  })

  it('rejects with the device error', async () => {
    const { client, sent } = setup()
    const p = client.readSlots()
    await Promise.resolve()
    client.receive(JSON.stringify({ id: sent[0]!.id, ok: false, error: 'camera not connected' }))
    await expect(p).rejects.toThrow('camera not connected')
  })

  it('fails pending requests on close and forwards events', async () => {
    const { client, events } = setup()
    const p = client.hello('1.0')
    client.receive('{"event":"camera","camera":{"state":"ready","model":"X-M5"}}')
    client.receive('not json')
    client.close()
    await expect(p).rejects.toThrow('disconnected')
    expect(events).toEqual([{ event: 'camera', camera: { state: 'ready', model: 'X-M5' } }])
  })

  it('parses slot contents', async () => {
    const { client, sent } = setup()
    const p = client.readSlots()
    await Promise.resolve()
    client.receive(
      JSON.stringify({
        id: sent[0]!.id,
        ok: true,
        slots: [
          { slot: 1, recipe: STARTER_RECIPES[1] },
          { slot: 2, recipe: null },
          { slot: 3, recipe: null, error: 'read failed' },
        ],
      }),
    )
    const slots = await p
    expect(slots.map((s) => s.recipe?.name ?? null)).toEqual(['Soft Neg', null, null])
    expect(slots[2]!.error).toBe('read failed')
  })
})
