import { describe, expect, it } from 'vitest'

import { readFujiShot, type FujiShot } from './fujiExif.ts'
import { compareShot, groupLooks, matchShot } from './match.ts'
import type { Recipe } from './recipe.ts'

// A minimal Fujifilm JPEG built in memory: SOI, an APP1 "Exif" segment with a
// big-endian TIFF (IFD0 → Exif IFD → MakerNote), then SOS. The MakerNote is
// Fuji's: "FUJIFILM", a little-endian IFD offset, then a little-endian IFD.

type Entry = [tag: number, type: number, values: number[] | string]

function ifd(entries: Entry[], le: boolean, base: number, at: number): number[] {
  // Writes an IFD at `at` (relative to `base`), with out-of-line data after it.
  const out: number[] = []
  const u16 = (v: number): number[] => (le ? [v & 255, (v >> 8) & 255] : [(v >> 8) & 255, v & 255])
  const u32 = (v: number): number[] =>
    le
      ? [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]
      : [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
  const size: Record<number, number> = { 2: 1, 3: 2, 4: 4, 7: 1, 9: 4, 10: 8 }
  const extra: number[] = []
  const dataAt = at + 2 + entries.length * 12 + 4
  out.push(...u16(entries.length))
  for (const [tag, type, values] of entries) {
    const bytes: number[] = []
    if (typeof values === 'string') bytes.push(...[...values].map((c) => c.charCodeAt(0)), 0)
    else
      for (const v of values) {
        if (type === 3) bytes.push(...u16(v))
        else if (type === 4 || type === 9) bytes.push(...u32(v))
        else if (type === 10) bytes.push(...u32(v * 100), ...u32(100))
        else bytes.push(v & 255)
      }
    const count = typeof values === 'string' ? bytes.length : values.length
    out.push(...u16(tag), ...u16(type), ...u32(count))
    if (bytes.length <= 4) out.push(...bytes, ...Array(4 - bytes.length).fill(0))
    else {
      out.push(...u32(dataAt + extra.length - base))
      extra.push(...bytes)
    }
    void size
  }
  out.push(...u32(0), ...extra)
  return out
}

function fujiJpeg(notes: Entry[], exif: Entry[] = []): Uint8Array {
  // MakerNote first, laid out from its own start.
  const mnIfd = ifd(notes, true, 0, 12)
  const makerNote = [...'FUJIFILM'].map((c) => c.charCodeAt(0)).concat([12, 0, 0, 0], mnIfd)
  // TIFF: header (8) + IFD0 + Exif IFD + MakerNote, all offsets from the TIFF start.
  const ifd0Entries: Entry[] = [
    [0x010f, 2, 'FUJIFILM'],
    [0x0110, 2, 'X-M5'],
    [0x8769, 4, [0]], // patched below
  ]
  const ifd0 = ifd(ifd0Entries, false, 0, 8)
  const exifAt = 8 + ifd0.length
  const exifEntries: Entry[] = [...exif, [0x927c, 7, makerNote]]
  const exifIfd = ifd(exifEntries, false, 0, exifAt)
  const fixedIfd0 = ifd([ifd0Entries[0]!, ifd0Entries[1]!, [0x8769, 4, [exifAt]]], false, 0, 8)
  const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, ...fixedIfd0, ...exifIfd]
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
  const len = app1.length + 2
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, ...app1, 0xff, 0xda])
}

// A CineStill-800T-style look: Classic Neg under tungsten-ish Kelvin.
const CINESTILL_NOTES: Entry[] = [
  [0x1401, 3, [0x800]], // Classic Negative
  [0x1003, 3, [0x180]], // Color -1
  [0x1001, 3, [0x02]], // Sharpness -2
  [0x1002, 3, [0xff0]], // Kelvin
  [0x1005, 3, [3200]],
  [0x100a, 9, [-40 >>> 0, 120]], // R-2 B+6
  [0x100e, 3, [0x2e0]], // NR -4
  [0x100f, 9, [0]],
  [0x1040, 9, [16 >>> 0]], // Shadow -1
  [0x1041, 9, [-16 >>> 0]], // Highlight +1
  [0x1047, 9, [64]], // grain strong
  [0x104c, 9, [32]], // large
  [0x1048, 9, [32]], // CC weak
  [0x104e, 9, [0]], // FX blue off
  [0x1402, 3, [1]], // DR manual
  [0x1403, 3, [400]],
]

const CINESTILL: Recipe = {
  name: 'CineStill 800T',
  film: 'Classic Neg',
  grain: 'strong-large',
  color_chrome: 'weak',
  fx_blue: 'off',
  wb: 3200,
  wb_shift: [-2, 6],
  dr: 400,
  highlight: 1,
  shadow: -1,
  color: -1,
  sharpness: -2,
  nr: -4,
  clarity: 0,
}

describe('readFujiShot', () => {
  it('reads grain roughness 48 as strong and 16 as weak', () => {
    const grain = (roughness: number): string | undefined =>
      readFujiShot(
        fujiJpeg([
          [0x1401, 3, [0x600]],
          [0x1047, 9, [roughness]],
        ]),
      )?.grain
    expect(grain(48)).toBe('strong-small')
    expect(grain(16)).toBe('weak-small')
    expect(grain(32)).toBe('weak-small')
    expect(grain(64)).toBe('strong-small')
  })

  it('reads the look and the shot from a JPEG', () => {
    const shot = readFujiShot(
      fujiJpeg(CINESTILL_NOTES, [
        [0x8827, 3, [1600]],
        [0x9003, 2, '2026:12:20 21:14:03'],
        [0x9204, 10, [-0.67]],
      ]),
    )
    expect(shot).toMatchObject({
      make: 'FUJIFILM',
      model: 'X-M5',
      taken: '2026:12:20 21:14:03',
      iso: 1600,
      ev: -0.67,
      film: 'Classic Neg',
      grain: 'strong-large',
      color_chrome: 'weak',
      fx_blue: 'off',
      wb: 3200,
      wb_shift: [-2, 6],
      highlight: 1,
      shadow: -1,
      color: -1,
      sharpness: -2,
      nr: -4,
      clarity: 0,
      dr_setting: 'manual',
      dr: 400,
    })
    expect(shot?.tags['0x1401']).toBe(0x800)
  })

  it('reads a monochrome film from Saturation', () => {
    const shot = readFujiShot(fujiJpeg([[0x1003, 3, [0x501]]]))
    expect(shot?.film).toBe('Acros+R')
    expect(shot?.color).toBeUndefined()
  })

  it('finds the EXIF in a RAF through its JPEG preview', () => {
    const jpeg = fujiJpeg(CINESTILL_NOTES)
    const raf = new Uint8Array(160 + jpeg.length)
    raf.set(
      [...'FUJIFILMCCD-RAW '].map((c) => c.charCodeAt(0)),
      0,
    )
    raf.set([0, 0, 0, 160], 84) // big-endian offset of the preview
    raf.set(jpeg, 160)
    expect(readFujiShot(raf)?.film).toBe('Classic Neg')
  })

  it('reads D-Range Priority, which is only recorded while it is on', () => {
    expect(readFujiShot(fujiJpeg(CINESTILL_NOTES))?.dr_priority).toBeUndefined()
    const auto = readFujiShot(fujiJpeg([...CINESTILL_NOTES, [0x1443, 3, [0]], [0x1444, 3, [2]]]))
    expect(auto?.dr_priority).toBe(true)
    const fixed = readFujiShot(fujiJpeg([...CINESTILL_NOTES, [0x1443, 3, [1]], [0x1445, 3, [1]]]))
    expect(fixed?.dr_priority).toBe(true)
  })

  it('reads a MakerNote longer than 4 KB', () => {
    const padding: Entry = [0x2000, 7, Array.from({ length: 5000 }, () => 0)]
    expect(readFujiShot(fujiJpeg([...CINESTILL_NOTES, padding]))?.film).toBe('Classic Neg')
  })

  it('returns null without a Fuji MakerNote', () => {
    expect(readFujiShot(new Uint8Array([0xff, 0xd8, 0xff, 0xda]))).toBeNull()
    expect(readFujiShot(new Uint8Array(16))).toBeNull()
  })
})

describe('compareShot', () => {
  const shot = readFujiShot(fujiJpeg(CINESTILL_NOTES)) as FujiShot

  it('matches the recipe exactly, whatever the ISO or exposure', () => {
    expect(compareShot({ ...shot, iso: 6400, ev: 1 }, CINESTILL)).toEqual({
      kind: 'exact',
      diffs: [],
    })
  })

  it('calls a tweak or two close and says what differs', () => {
    const m = compareShot({ ...shot, shadow: -2 }, CINESTILL)
    expect(m?.kind).toBe('close')
    expect(m?.diffs).toEqual([{ field: 'shadow', label: 'Shadow', want: '-1', got: '-2' }])
  })

  it('rejects another film or too many differences', () => {
    expect(compareShot({ ...shot, film: 'Eterna' }, CINESTILL)).toBeNull()
    expect(compareShot({ ...shot, shadow: 2, highlight: -2, color: 3 }, CINESTILL)).toBeNull()
  })

  it('accepts a lower DR only below its minimum ISO', () => {
    expect(compareShot({ ...shot, dr: 200, iso: 400 }, CINESTILL)?.kind).toBe('exact')
    expect(compareShot({ ...shot, dr: 100, iso: 6400 }, CINESTILL)?.kind).toBe('close')
    expect(compareShot({ ...shot, dr: 200 }, CINESTILL)?.kind).toBe('close')
    expect(compareShot({ ...shot, dr: 400 }, { ...CINESTILL, dr: 200 })?.kind).toBe('close')
  })

  it('counts Auto DR as a difference, with or without a recorded DR', () => {
    expect(compareShot({ ...shot, dr_setting: 'auto' }, CINESTILL)?.kind).toBe('close')
    const { dr: _, ...noDr } = shot
    expect(compareShot({ ...noDr, dr_setting: 'auto' }, CINESTILL)?.diffs).toEqual([
      { field: 'dr', label: 'Dynamic range', want: 'DR400', got: 'Auto' },
    ])
    expect(compareShot({ ...noDr, dr_setting: 'auto' }, { ...CINESTILL, dr: 0 })?.kind).toBe(
      'exact',
    )
  })

  it('ranks exact matches first', () => {
    const items = [
      { id: 'tweaked', recipe: { ...CINESTILL, shadow: 0 } },
      { id: 'exact', recipe: CINESTILL },
      { id: 'other', recipe: { ...CINESTILL, film: 'Eterna' as const } },
    ]
    expect(matchShot(shot, items).map((c) => c.item.id)).toEqual(['exact', 'tweaked'])
  })
})

describe('custom white balance', () => {
  // Custom WB 1 (0xF00), as the X-M5 records it.
  const notes = CINESTILL_NOTES.filter(([t]) => t !== 0x1002 && t !== 0x1005)
  const shot = readFujiShot(fujiJpeg([...notes, [0x1002, 3, [0xf00]]])) as FujiShot

  it('reads the custom slot, not an unknown value', () => {
    expect(shot.wb_custom).toBe(1)
    expect(shot.wb).toBeUndefined()
    expect(shot.unknown).toBeUndefined()
  })

  it('leaves white balance out of the comparison', () => {
    expect(compareShot(shot, CINESTILL)?.kind).toBe('exact')
  })
})

describe('groupLooks', () => {
  const shot = readFujiShot(fujiJpeg(CINESTILL_NOTES)) as FujiShot

  it('splits manual DRs that ISO does not explain, so every photo matches exactly', () => {
    const shots = [
      { ...shot, iso: 6400, dr: 400 as const },
      { ...shot, iso: 6400, dr: 100 as const }, // chose DR100: a different look
      { ...shot, iso: 200, dr: 200 as const }, // DR400 can't go below 640: same look
      { ...shot, dr_setting: 'auto' as const, dr: undefined },
    ]
    const looks = groupLooks(shots, (s) => s)
    expect(looks.map((l) => [l.recipe.dr, l.items.length])).toEqual([
      [400, 2],
      [100, 1],
      [0, 1],
    ])
    expect(new Set(looks.map((l) => l.key)).size).toBe(3)
    for (const look of looks)
      for (const s of look.items) expect(compareShot(s, look.recipe)?.kind).toBe('exact')
  })

  it('writes each look as a recipe that matches its photos', () => {
    const shots = [
      { ...shot, iso: 6400 },
      { ...shot, iso: 200, dr: 100 as const }, // DR400 can't go that low
      { ...shot, shadow: 2 },
    ]
    const looks = groupLooks(shots, (s) => s)
    expect(looks.map((l) => l.items.length)).toEqual([2, 1])
    const recipe = looks[0]!.recipe
    expect(recipe).toEqual({ ...CINESTILL, name: 'Classic Neg' })
    for (const s of looks[0]!.items) expect(compareShot(s, recipe)?.kind).toBe('exact')
  })

  it('leaves the colour-only settings out of a monochrome look', () => {
    const mono = { ...shot, film: 'Acros' as const }
    const [look] = groupLooks([mono], (s) => s)
    expect(look?.recipe.color_chrome).toBeUndefined()
    expect(look?.recipe.wb_shift).toBeUndefined()
  })

  it('keeps DR alone when the camera chose it', () => {
    const [look] = groupLooks([{ ...shot, dr_setting: 'auto' as const }], (s) => s)
    expect(look?.recipe.dr).toBe(0)
  })
})
