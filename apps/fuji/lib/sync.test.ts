import { describe, expect, it } from 'vitest'

import { STARTER_RECIPES } from '@fuji-sync/recipes'

import { keepIds, libraryHash, syncStatus } from './sync.ts'

describe('libraryHash', () => {
  it('ignores defaults but not order or values', () => {
    const a = libraryHash([{ name: 'x', film: 'Provia' }])
    expect(libraryHash([{ name: 'x', film: 'Provia', grain: 'off', nr: 0 }])).toBe(a)
    expect(libraryHash([{ name: 'x', film: 'Provia', nr: -4 }])).not.toBe(a)
    const [one, two] = STARTER_RECIPES
    expect(libraryHash([one!, two!])).not.toBe(libraryHash([two!, one!]))
  })
})

describe('syncStatus', () => {
  const mark = { remoteId: 'r1', rev: 3, hash: 'aa' }
  it('compares both sides', () => {
    expect(syncStatus(mark, 'r1', 3, 'aa')).toBe('synced')
    expect(syncStatus(mark, 'r1', 3, 'bb')).toBe('local-changes')
    expect(syncStatus(mark, 'r1', 4, 'aa')).toBe('remote-changes')
    expect(syncStatus(mark, 'r1', 4, 'bb')).toBe('diverged')
  })
  it('treats another remote as never synced', () => {
    expect(syncStatus(mark, 'r2', 3, 'aa')).toBe('never')
    expect(syncStatus(undefined, 'r1', 3, 'aa')).toBe('never')
  })
})

describe('keepIds', () => {
  const [a, b] = STARTER_RECIPES
  const prev = [
    { id: 'a', recipe: a!, origin: { url: 'u', title: 't', site: 's' } },
    { id: 'b', recipe: b! },
  ]
  it('keeps ids and origins for unchanged recipes, in the new order', () => {
    const next = keepIds(prev, [b!, a!])
    expect(next.map((i) => i.id)).toEqual(['b', 'a'])
    expect(next[1]).toHaveProperty('origin.url', 'u')
  })
  it('gives changed or duplicated recipes new ids', () => {
    const next = keepIds(prev, [{ ...a!, nr: a!.nr === 4 ? 3 : 4 }, b!, b!])
    expect(next[0]!.id).not.toBe('a')
    expect(next[1]!.id).toBe('b')
    expect(next[2]!.id).not.toBe('b')
  })
})
