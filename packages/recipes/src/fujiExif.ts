import type { DynamicRange, Film, Grain, Level, WhiteBalance } from './recipe.ts'

// Reads the settings a Fujifilm camera records in every photo: the "look" a
// custom slot holds (film simulation, grain, Color Chrome, white balance and
// its shift, tone, colour, sharpness, NR, clarity, DR) plus what varies shot to
// shot (ISO, exposure compensation, time). They live in Fuji's MakerNote inside
// the EXIF block. Works on JPEGs and on RAF raw files, which carry a full JPEG
// preview with the same EXIF. Tag numbers and value codes follow ExifTool's
// FujiFilm tables.

/** What one photo says about how it was shot. Fields the photo lacks are left out. */
export interface FujiShot {
  make?: string
  model?: string
  /** "YYYY:MM:DD HH:MM:SS", camera clock. */
  taken?: string
  iso?: number
  ev?: number
  film?: Film
  grain?: Grain
  color_chrome?: Level
  fx_blue?: Level
  wb?: WhiteBalance
  /** Custom white balance 1–5: the photo holds the slot, not its colour temperature. */
  wb_custom?: number
  wb_shift?: [number, number]
  highlight?: number
  shadow?: number
  color?: number
  sharpness?: number
  nr?: number
  clarity?: number
  /** Whether DR was Auto or set by hand, and the DR the camera actually used. */
  dr_setting?: 'auto' | 'manual'
  dr?: DynamicRange
  /** D-Range Priority was on: the camera chose DR and tone itself. */
  dr_priority?: boolean
  /** Every MakerNote entry, keyed "0x1401", for checking new bodies and firmware. */
  tags: Record<string, number | number[] | string>
  /** Known tags whose value isn't in the tables (a new body, firmware or setting). */
  unknown?: Record<string, number>
}

// ---------------------------------------------------------------- byte reading

class Reader {
  constructor(
    private readonly b: Uint8Array,
    private readonly le: boolean,
  ) {}
  get length(): number {
    return this.b.length
  }
  u8(o: number): number {
    return this.b[o] ?? 0
  }
  u16(o: number): number {
    return this.le ? this.u8(o) | (this.u8(o + 1) << 8) : (this.u8(o) << 8) | this.u8(o + 1)
  }
  u32(o: number): number {
    return this.le
      ? (this.u8(o) | (this.u8(o + 1) << 8) | (this.u8(o + 2) << 16) | (this.u8(o + 3) << 24)) >>> 0
      : ((this.u8(o) << 24) | (this.u8(o + 1) << 16) | (this.u8(o + 2) << 8) | this.u8(o + 3)) >>> 0
  }
  i16(o: number): number {
    const v = this.u16(o)
    return v & 0x8000 ? v - 0x10000 : v
  }
  i32(o: number): number {
    return this.u32(o) | 0
  }
  ascii(o: number, n: number): string {
    let s = ''
    for (let i = 0; i < n; i++) {
      const c = this.u8(o + i)
      if (c === 0) break
      s += String.fromCharCode(c)
    }
    return s.trim()
  }
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 8: 2, 9: 4, 10: 8 }

type Value = number | number[] | string

/** One IFD as tag → value. `base` is where value offsets count from. */
function readIfd(r: Reader, at: number, base: number): Map<number, Value> {
  const out = new Map<number, Value>()
  if (at + 2 > r.length) return out
  const n = r.u16(at)
  for (let i = 0; i < n; i++) {
    const e = at + 2 + i * 12
    if (e + 12 > r.length) break
    const tag = r.u16(e)
    const type = r.u16(e + 2)
    const count = r.u32(e + 4)
    const size = (TYPE_SIZE[type] ?? 1) * count
    const p = size <= 4 ? e + 8 : base + r.u32(e + 8)
    if (p + size > r.length) continue
    // Byte blobs (MakerNote) are kept as their offset so the caller can walk them.
    if (type === 7 && count > 4) {
      out.set(tag, [p, count])
      continue
    }
    if (count > 4096) continue
    if (type === 2) {
      out.set(tag, r.ascii(p, count))
      continue
    }
    const vals: number[] = []
    for (let k = 0; k < count; k++) {
      switch (type) {
        case 3:
          vals.push(r.u16(p + k * 2))
          break
        case 4:
          vals.push(r.u32(p + k * 4))
          break
        case 8:
          vals.push(r.i16(p + k * 2))
          break
        case 9:
          vals.push(r.i32(p + k * 4))
          break
        case 5: {
          const d = r.u32(p + k * 8 + 4)
          vals.push(d === 0 ? 0 : r.u32(p + k * 8) / d)
          break
        }
        case 10: {
          const d = r.i32(p + k * 8 + 4)
          vals.push(d === 0 ? 0 : r.i32(p + k * 8) / d)
          break
        }
        default:
          vals.push(r.u8(p + k))
      }
    }
    out.set(tag, vals.length === 1 ? vals[0]! : vals)
  }
  return out
}

const num = (v: Value | undefined): number | undefined => (typeof v === 'number' ? v : undefined)

// ---------------------------------------------------------------- containers

/** Where the EXIF TIFF header starts in a JPEG, or -1. */
function exifInJpeg(b: Uint8Array, start: number): number {
  if (b[start] !== 0xff || b[start + 1] !== 0xd8) return -1
  let o = start + 2
  while (o + 4 < b.length) {
    if (b[o] !== 0xff) return -1
    const marker = b[o + 1]!
    if (marker === 0xda) return -1 // image data starts; no EXIF before it
    const len = (b[o + 2]! << 8) | b[o + 3]!
    if (
      marker === 0xe1 &&
      b[o + 4] === 0x45 && // "Exif\0\0"
      b[o + 5] === 0x78 &&
      b[o + 6] === 0x69 &&
      b[o + 7] === 0x66
    )
      return o + 10
    o += 2 + len
  }
  return -1
}

const RAF_MAGIC = 'FUJIFILMCCD-RAW'

/** Where the JPEG (with EXIF) starts: 0 for a JPEG, the preview offset for a RAF. */
export function jpegStart(b: Uint8Array): number {
  const head = new Reader(b, false).ascii(0, RAF_MAGIC.length)
  if (head === RAF_MAGIC) return new Reader(b, false).u32(84)
  return 0
}

// ---------------------------------------------------------------- value tables

const FILM_MODE: Record<number, Film> = {
  0x000: 'Provia',
  0x120: 'Astia',
  0x200: 'Velvia',
  0x400: 'Velvia',
  0x500: 'Pro Neg Std',
  0x501: 'Pro Neg Hi',
  0x600: 'Classic Chrome',
  0x700: 'Eterna',
  0x800: 'Classic Neg',
  0x900: 'Eterna Bleach',
  0xa00: 'Nostalgic Neg',
  0xb00: 'Reala Ace',
}
// Monochrome films have no FilmMode; Saturation carries them instead.
const MONO_MODE: Record<number, Film> = {
  0x300: 'Monochrome',
  0x301: 'Mono+R',
  0x302: 'Mono+Ye',
  0x303: 'Mono+G',
  0x310: 'Sepia',
  0x500: 'Acros',
  0x501: 'Acros+R',
  0x502: 'Acros+Ye',
  0x503: 'Acros+G',
}
const SATURATION: Record<number, number> = {
  0x000: 0,
  0x080: 1,
  0x100: 2,
  0x0c0: 3,
  0x0e0: 4,
  0x180: -1,
  0x200: -2,
  0x400: -2,
  0x4c0: -3,
  0x4e0: -4,
}
const SHARPNESS: Record<number, number> = {
  0x00: -4,
  0x01: -3,
  0x02: -2,
  0x82: -1,
  0x03: 0,
  0x84: 1,
  0x04: 2,
  0x05: 3,
  0x06: 4,
}
const NOISE_REDUCTION: Record<number, number> = {
  0x000: 0,
  0x180: 1,
  0x100: 2,
  0x1c0: 3,
  0x1e0: 4,
  0x280: -1,
  0x200: -2,
  0x2c0: -3,
  0x2e0: -4,
}
const WHITE_BALANCE: Record<number, WhiteBalance> = {
  0x000: 'auto',
  0x001: 'auto-white',
  0x002: 'auto-ambience',
  0x100: 'daylight',
  0x200: 'shade',
  0x300: 'fluor1',
  0x301: 'fluor2',
  0x302: 'fluor3',
  0x400: 'incandescent',
  0x600: 'underwater',
}
const LEVEL: Record<number, Level> = { 0: 'off', 32: 'weak', 64: 'strong' }

function grainOf(roughness: number | undefined, size: number | undefined): Grain | undefined {
  if (roughness === undefined) return undefined
  if (roughness === 0) return 'off'
  // ExifTool: 16 Weak/Small, 32 Weak, 48 Strong/Small, 64 Strong.
  const strength = roughness >= 48 ? 'strong' : 'weak'
  return `${strength}-${size !== undefined && size >= 32 ? 'large' : 'small'}`
}

/** Tone steps are stored ×16 with the sign flipped (+1 highlight is -16); half steps exist. */
const tone = (v: number | undefined): number | undefined =>
  v === undefined ? undefined : Math.round((-v / 16) * 2) / 2

/** WB fine tune is stored ×20 per step on current bodies; older ones store plain steps. */
function shiftStep(v: number): number {
  return v % 20 === 0 ? v / 20 : v
}

// ---------------------------------------------------------------- entry point

/**
 * Reads the shot settings from the start of a JPEG or RAF. The first ~256 KB is
 * enough: EXIF sits right at the start of the JPEG (for a RAF, of its preview).
 * Returns null when there is no Fujifilm MakerNote.
 */
export function readFujiShot(bytes: Uint8Array): FujiShot | null {
  const tiff = exifInJpeg(bytes, jpegStart(bytes))
  if (tiff < 0 || tiff + 8 > bytes.length) return null
  const le = bytes[tiff] === 0x49 // "II"
  const r = new Reader(bytes, le)
  const ifd0 = readIfd(r, tiff + r.u32(tiff + 4), tiff)
  const exifAt = num(ifd0.get(0x8769))
  const exif = exifAt !== undefined ? readIfd(r, tiff + exifAt, tiff) : new Map<number, Value>()
  const mn = exif.get(0x927c)
  if (!Array.isArray(mn)) return null
  const [at] = mn as [number, number]
  // "FUJIFILM" then a little-endian offset to the IFD, both relative to the MakerNote.
  const m = new Reader(bytes, true)
  if (m.ascii(at, 8) !== 'FUJIFILM') return null
  const notes = readIfd(m, at + m.u32(at + 8), at)

  const g = (t: number): number | undefined => num(notes.get(t))
  const shot: FujiShot = { tags: {} }
  const unknown = (t: number, v: number | undefined, table: Record<number, unknown>): void => {
    if (v === undefined || v in table) return
    shot.unknown = { ...shot.unknown, [`0x${t.toString(16).padStart(4, '0')}`]: v }
  }
  for (const [t, v] of notes) shot.tags[`0x${t.toString(16).padStart(4, '0')}`] = v

  const make = ifd0.get(0x010f)
  const model = ifd0.get(0x0110)
  if (typeof make === 'string') shot.make = make
  if (typeof model === 'string') shot.model = model
  const taken = exif.get(0x9003)
  if (typeof taken === 'string') shot.taken = taken
  const iso = num(exif.get(0x8827))
  if (iso !== undefined) shot.iso = iso
  const ev = num(exif.get(0x9204))
  if (ev !== undefined) shot.ev = Math.round(ev * 100) / 100

  const sat = g(0x1003)
  const filmMode = g(0x1401)
  if (sat !== undefined && !(sat in MONO_MODE)) unknown(0x1003, sat, SATURATION)
  unknown(0x1401, filmMode, FILM_MODE)
  const mono = sat !== undefined ? MONO_MODE[sat] : undefined
  const film = mono ?? (filmMode !== undefined ? FILM_MODE[filmMode] : undefined)
  if (film !== undefined) shot.film = film
  if (mono === undefined && sat !== undefined && SATURATION[sat] !== undefined)
    shot.color = SATURATION[sat]

  const sharp = g(0x1001)
  unknown(0x1001, sharp, SHARPNESS)
  if (sharp !== undefined && SHARPNESS[sharp] !== undefined) shot.sharpness = SHARPNESS[sharp]
  const nr = g(0x100e)
  unknown(0x100e, nr, NOISE_REDUCTION)
  if (nr !== undefined && NOISE_REDUCTION[nr] !== undefined) shot.nr = NOISE_REDUCTION[nr]
  const clarity = g(0x100f)
  if (clarity !== undefined) shot.clarity = Math.round(clarity / 1000)

  const wb = g(0x1002)
  const custom = wb !== undefined && wb >= 0xf00 && wb <= 0xf04
  if (wb !== 0xff0 && !custom) unknown(0x1002, wb, WHITE_BALANCE)
  if (custom) shot.wb_custom = wb - 0xf00 + 1
  else if (wb === 0xff0) {
    const k = g(0x1005)
    if (k !== undefined) shot.wb = k
  } else if (wb !== undefined && WHITE_BALANCE[wb] !== undefined) shot.wb = WHITE_BALANCE[wb]
  const fine = notes.get(0x100a)
  if (Array.isArray(fine) && fine.length >= 2) {
    // Stored as signed 32-bit; readIfd read them unsigned when typed LONG.
    const s = (v: number): number => shiftStep(v | 0)
    shot.wb_shift = [s(fine[0]!), s(fine[1]!)]
  }

  const h = tone(g(0x1041))
  const sh = tone(g(0x1040))
  if (h !== undefined) shot.highlight = h
  if (sh !== undefined) shot.shadow = sh

  const grain = grainOf(g(0x1047), g(0x104c))
  if (grain !== undefined) shot.grain = grain
  const cc = g(0x1048)
  if (cc !== undefined && LEVEL[cc] !== undefined) shot.color_chrome = LEVEL[cc]
  const fx = g(0x104e)
  if (fx !== undefined && LEVEL[fx] !== undefined) shot.fx_blue = LEVEL[fx]

  const drSetting = g(0x1402)
  if (drSetting === 0) shot.dr_setting = 'auto'
  else if (drSetting !== undefined) shot.dr_setting = 'manual'
  const drUsed = g(0x1403)
  if (drUsed === 100 || drUsed === 200 || drUsed === 400) shot.dr = drUsed
  const drp = g(0x1443)
  // Only recorded while D-Range Priority is on: 0 is Auto (strength in 0x1444),
  // 1 is Fixed (strength in 0x1445). A strength of 0 means off.
  if (drp !== undefined) shot.dr_priority = (g(drp === 1 ? 0x1445 : 0x1444) ?? 1) !== 0

  return shot
}
