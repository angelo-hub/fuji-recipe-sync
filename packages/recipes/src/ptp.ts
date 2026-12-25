// PTP helpers for talking to the camera directly over USB (no ESP32 remote).
// The native side (react-native-fuji-link's CameraUsb) only runs raw PTP
// transactions; decoding and the Fujifilm property codes live here so iOS and
// Android share them, as the firmware's src/ptp.c and src/fuji.c do in C.
//
// Pure TypeScript: the transport is passed in as a function.

import type { SlotContent } from './protocol.ts'
import { cameraName, isMono, type Recipe, type Slot, withDefaults } from './recipe.ts'
import { parseRecipe } from './validate.ts'

export const PTP_OK = 0x2001

export const PtpOp = {
  GetDeviceInfo: 0x1001,
  GetDevicePropValue: 0x1015,
  SetDevicePropValue: 0x1016,
} as const

/** Fujifilm X-series device properties (same codes as the firmware's fuji.c). */
export const FujiProp = {
  /** USB connection mode; 6 = USB RAW CONV./BACKUP RESTORE, the one slot access needs. */
  Mode: 0xd16e,
  /** Selected custom slot, 1..7. */
  Slot: 0xd18c,
  /** Name of the selected slot. */
  SlotName: 0xd18d,
  DynamicRange: 0xd190,
  DrPriority: 0xd191,
  FilmSimulation: 0xd192,
  Grain: 0xd195,
  ColorChrome: 0xd196,
  FxBlue: 0xd197,
  SmoothSkin: 0xd198,
  WhiteBalance: 0xd199,
  WbShiftRed: 0xd19a,
  WbShiftBlue: 0xd19b,
  Kelvin: 0xd19c,
  Highlight: 0xd19d,
  Shadow: 0xd19e,
  Color: 0xd19f,
  Sharpness: 0xd1a0,
  NoiseReduction: 0xd1a1,
  Clarity: 0xd1a2,
} as const

export const FUJI_MODE_RAW_CONV_BACKUP = 6

export interface PtpReply {
  code: number
  params: number[]
  data: ArrayBuffer
}

/** Runs one PTP transaction. Matches CameraUsb.transact without the React Native dependency. */
export type PtpTransact = (
  op: number,
  params: number[],
  dataOut: ArrayBuffer | undefined,
  timeoutMs: number,
) => Promise<PtpReply>

export class PtpError extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message)
    this.name = 'PtpError'
  }
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export function hex16(v: number): string {
  return `0x${v.toString(16).toUpperCase().padStart(4, '0')}`
}

export function readU16(data: ArrayBuffer, offset = 0): number {
  if (data.byteLength < offset + 2)
    throw new RangeError(`need 2 bytes at ${offset}, have ${data.byteLength}`)
  return new DataView(data).getUint16(offset, true)
}

/**
 * Decodes a PTP string: one byte with the character count (including the
 * terminating NUL), then UTF-16LE code units. Returns the string and the byte
 * length consumed.
 */
export function readPtpString(data: ArrayBuffer, offset = 0): { value: string; size: number } {
  const view = new DataView(data)
  if (data.byteLength < offset + 1) return { value: '', size: 0 }
  const count = view.getUint8(offset)
  const units: number[] = []
  for (let i = 0; i < count; i++) {
    const at = offset + 1 + 2 * i
    if (at + 2 > data.byteLength) break
    const u = view.getUint16(at, true)
    if (u === 0) break
    units.push(u)
  }
  return { value: String.fromCharCode(...units), size: 1 + 2 * count }
}

export async function getProp(
  transact: PtpTransact,
  code: number,
  timeoutMs = 5000,
): Promise<ArrayBuffer> {
  const r = await transact(PtpOp.GetDevicePropValue, [code], undefined, timeoutMs)
  if (r.code !== PTP_OK)
    throw new PtpError(`Reading ${hex16(code)} was refused (${hex16(r.code)})`, r.code)
  return r.data
}

/** What GetDeviceInfo says about the camera: enough to tell one body from another. */
export interface DeviceInfo {
  manufacturer: string
  model: string
  version: string
  serial: string
}

/** Decodes the PTP DeviceInfo dataset (ISO 15740 5.5.1) up to the serial number. */
export function parseDeviceInfo(data: ArrayBuffer): DeviceInfo {
  const view = new DataView(data)
  let o = 2 + 4 + 2 // StandardVersion, VendorExtensionID, VendorExtensionVersion
  const str = (): string => {
    const { value, size } = readPtpString(data, o)
    o += size
    return value
  }
  const skipArray = (): void => {
    if (o + 4 > data.byteLength) throw new RangeError('DeviceInfo is truncated')
    o += 4 + 2 * view.getUint32(o, true)
  }
  str() // VendorExtensionDesc
  o += 2 // FunctionalMode
  for (let i = 0; i < 5; i++) skipArray() // operations, events, properties, capture and image formats
  const manufacturer = str()
  const model = str()
  const version = str()
  const serial = str()
  return { manufacturer, model, version, serial }
}

export async function getDeviceInfo(transact: PtpTransact, timeoutMs = 5000): Promise<DeviceInfo> {
  const r = await transact(PtpOp.GetDeviceInfo, [], undefined, timeoutMs)
  if (r.code !== PTP_OK) throw new PtpError(`GetDeviceInfo was refused (${hex16(r.code)})`, r.code)
  return parseDeviceInfo(r.data)
}

/** One property read in the probe: its value, or why it failed. */
export type ProbeValue<T> = { ok: true; value: T } | { ok: false; error: string }

export interface CameraProbe {
  mode: ProbeValue<number>
  /** True when the camera is in USB RAW CONV./BACKUP RESTORE, so slots can be read and written. */
  slotAccess: boolean
  slot: ProbeValue<number>
  slotName: ProbeValue<string>
}

async function probeOne<T>(read: () => Promise<T>): Promise<ProbeValue<T>> {
  try {
    return { ok: true, value: await read() }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * Read-only check that the phone can talk to the camera: the USB mode, the
 * selected custom slot and its name. Writes nothing, and doesn't change the
 * selected slot either.
 */
export async function probeCamera(transact: PtpTransact): Promise<CameraProbe> {
  const mode = await probeOne(async () => readU16(await getProp(transact, FujiProp.Mode)))
  const slotAccess = mode.ok && mode.value === FUJI_MODE_RAW_CONV_BACKUP
  const skipped = {
    ok: false,
    error: 'Skipped: the camera is not in USB RAW CONV./BACKUP RESTORE',
  } as const
  const slot = slotAccess
    ? await probeOne(async () => readU16(await getProp(transact, FujiProp.Slot)))
    : skipped
  const slotName = slotAccess
    ? await probeOne(async () => readPtpString(await getProp(transact, FujiProp.SlotName)).value)
    : skipped
  return { mode, slotAccess, slot, slotName }
}

export async function setPropU16(
  transact: PtpTransact,
  code: number,
  value: number,
  timeoutMs = 5000,
): Promise<void> {
  const out = new ArrayBuffer(2)
  new DataView(out).setUint16(0, value, true)
  const r = await transact(PtpOp.SetDevicePropValue, [code], out, timeoutMs)
  if (r.code !== PTP_OK)
    throw new PtpError(`Setting ${hex16(code)} to ${value} was refused (${hex16(r.code)})`, r.code)
}

const getU16 = async (transact: PtpTransact, code: number): Promise<number> =>
  readU16(await getProp(transact, code))

// ---------------------------------------------------------------- slot read
// Mirrors the firmware: read_slot() in src/fuji.c, recipe_to_json() in src/recipes.c.

/** Raw property values of one slot, as the camera sends them (unsigned 16-bit). */
export interface RawSlot {
  name: string
  film: number
  grain: number
  colorChrome: number
  fxBlue: number
  wb: number
  kelvin: number
  wbRed: number
  wbBlue: number
  dr: number
  highlight: number
  shadow: number
  color: number
  sharpness: number
  /** Undefined when the camera refused the read (the firmware treats that as 0). */
  nr?: number
  clarity: number
  /** D-Range Priority and Smooth Skin, kept so Undo can put them back. Undefined if refused. */
  drPriority?: number
  smoothSkin?: number
}

const FILM_CODES = [
  undefined,
  'Provia',
  'Velvia',
  'Astia',
  'Pro Neg Hi',
  'Pro Neg Std',
  'Monochrome',
  'Mono+Ye',
  'Mono+R',
  'Mono+G',
  'Sepia',
  'Classic Chrome',
  'Acros',
  'Acros+Ye',
  'Acros+R',
  'Acros+G',
  'Eterna',
  'Classic Neg',
  'Eterna Bleach',
  'Nostalgic Neg',
  'Reala Ace',
] as const

const MONO_CODES = new Set([6, 7, 8, 9, 10, 12, 13, 14, 15])

const WB_CODES: Record<number, string> = {
  0x0002: 'auto',
  0x8020: 'auto-white',
  0x8021: 'auto-ambience',
  0x0004: 'daylight',
  0x0006: 'incandescent',
  0x0008: 'underwater',
  0x8001: 'fluor1',
  0x8002: 'fluor2',
  0x8003: 'fluor3',
  0x8006: 'shade',
}
const WB_KELVIN = 0x8007

const LEVEL_CODES = ['off', 'off', 'weak', 'strong']
// 6 and 7 are "Off" read back with a grain size.
const GRAIN_CODES = [
  'off',
  'off',
  'weak-small',
  'strong-small',
  'weak-large',
  'strong-large',
  'off',
  'off',
]

/** High ISO NR wire values for -4..+4. */
const NR_WIRE = [0x8000, 0x7000, 0x4000, 0x3000, 0x2000, 0x1000, 0x0000, 0x6000, 0x5000]

const s16 = (v: number): number => (v & 0x8000 ? v - 0x10000 : v)

/** Turns a slot's raw values into a recipe, or null for an empty slot. */
export function decodeSlot(slot: Slot, raw: RawSlot): SlotContent {
  if (raw.film === 0 || raw.film === 0xffff) return { slot, recipe: null }
  const film = FILM_CODES[raw.film]
  if (film === undefined) return { slot, recipe: null, error: `Unknown film code ${raw.film}` }
  const mono = MONO_CODES.has(raw.film)
  const nrIndex = raw.nr === undefined ? -1 : NR_WIRE.indexOf(raw.nr)
  const dr = raw.dr === 0xffff ? 0 : raw.dr
  const o: Record<string, unknown> = {
    // An unnamed slot still needs a name to be a recipe.
    name: raw.name.trim() || `C${slot}`,
    film,
    grain: GRAIN_CODES[raw.grain] ?? 'off',
    wb: raw.wb === WB_KELVIN ? raw.kelvin : (WB_CODES[raw.wb] ?? 'auto'),
    highlight: s16(raw.highlight) / 10,
    shadow: s16(raw.shadow) / 10,
    sharpness: s16(raw.sharpness) / 10,
    nr: nrIndex < 0 ? 0 : nrIndex - 4,
    clarity: s16(raw.clarity) / 10,
  }
  if (dr) o.dr = dr
  if (!mono) {
    o.color_chrome = LEVEL_CODES[raw.colorChrome] ?? 'off'
    o.fx_blue = LEVEL_CODES[raw.fxBlue] ?? 'off'
    o.wb_shift = [s16(raw.wbRed), s16(raw.wbBlue)]
    o.color = s16(raw.color) / 10
  }
  const parsed = parseRecipe(o)
  return parsed.ok
    ? { slot, recipe: parsed.recipe }
    : { slot, recipe: null, error: parsed.errors.join(', ') }
}

/** Selects a slot and checks the camera took it, as select_slot() does. */
export async function selectSlot(transact: PtpTransact, slot: number): Promise<void> {
  await setPropU16(transact, FujiProp.Slot, slot)
  await new Promise((r) => setTimeout(r, 100))
  const now = await getU16(transact, FujiProp.Slot)
  if (now !== slot) throw new PtpError(`Selected C${slot}, but the camera reports C${now}`, PTP_OK)
}

/** Reads the selected slot's raw values. */
export async function readRawSlot(transact: PtpTransact): Promise<RawSlot> {
  const g = (code: number): Promise<number> => getU16(transact, code)
  const raw: RawSlot = {
    film: await g(FujiProp.FilmSimulation),
    grain: await g(FujiProp.Grain),
    colorChrome: await g(FujiProp.ColorChrome),
    fxBlue: await g(FujiProp.FxBlue),
    wb: await g(FujiProp.WhiteBalance),
    kelvin: await g(FujiProp.Kelvin),
    wbRed: await g(FujiProp.WbShiftRed),
    wbBlue: await g(FujiProp.WbShiftBlue),
    dr: await g(FujiProp.DynamicRange),
    highlight: await g(FujiProp.Highlight),
    shadow: await g(FujiProp.Shadow),
    color: await g(FujiProp.Color),
    sharpness: await g(FujiProp.Sharpness),
    clarity: await g(FujiProp.Clarity),
    name: '',
  }
  const optional = async (code: number): Promise<number | undefined> => {
    try {
      return await g(code)
    } catch {
      return undefined
    }
  }
  // The firmware reads a refused NR as 0 too.
  raw.nr = await optional(FujiProp.NoiseReduction)
  raw.drPriority = await optional(FujiProp.DrPriority)
  raw.smoothSkin = await optional(FujiProp.SmoothSkin)
  try {
    raw.name = readPtpString(await getProp(transact, FujiProp.SlotName)).value
  } catch {
    // Unnamed is fine.
  }
  return raw
}

/**
 * The camera couldn't be put back on the slot it started on. Carries what was
 * read (per-slot errors included) and the read's own error, if there was one.
 */
export class SlotSelectionError extends PtpError {
  constructor(
    message: string,
    code: number,
    readonly contents: SlotContent[],
    readonly cause?: unknown,
  ) {
    super(message, code)
    this.name = 'SlotSelectionError'
  }
}

/**
 * Reads custom slots as recipes. Selecting a slot is a property write, so this
 * puts the slot that was selected before back at the end. A slot that fails to
 * read comes back with its error; the others still read. If the selection
 * can't be put back, a SlotSelectionError carries what was read.
 */
export async function readSlots(
  transact: PtpTransact,
  slots: readonly Slot[],
  onSlot?: (content: SlotContent) => void,
): Promise<SlotContent[]> {
  const before = await getU16(transact, FujiProp.Slot)
  const out: SlotContent[] = []
  let failure: unknown
  try {
    for (const slot of slots) {
      let content: SlotContent
      try {
        await selectSlot(transact, slot)
        content = decodeSlot(slot, await readRawSlot(transact))
      } catch (e) {
        content = { slot, recipe: null, error: errorText(e) }
      }
      out.push(content)
      onSlot?.(content)
    }
  } catch (e) {
    failure = e // onSlot threw
  }
  // Whatever the last read did, the camera ends on the slot it started on.
  try {
    await restoreSelection(transact, before)
  } catch (e) {
    const code = e instanceof PtpError ? e.code : PTP_OK
    const message = failure === undefined ? errorText(e) : `${errorText(failure)}. ${errorText(e)}`
    throw new SlotSelectionError(message, code, out, failure)
  }
  if (failure !== undefined) throw failure
  return out
}

/** Selects `slot` again if the camera is on another one, and checks it took. */
async function restoreSelection(transact: PtpTransact, slot: number): Promise<void> {
  if ((await getU16(transact, FujiProp.Slot)) === slot) return
  try {
    await selectSlot(transact, slot)
  } catch (e) {
    throw new PtpError(
      `Could not put the camera back on C${slot}: ${e instanceof Error ? e.message : String(e)}`,
      e instanceof PtpError ? e.code : PTP_OK,
    )
  }
}

// ---------------------------------------------------------------- slot write
// Mirrors write_slot() in the firmware's src/fuji.c: same order, same pauses,
// and every value read back afterwards, because a write can return OK without
// landing.

/** One property write, labelled for progress. */
export interface SlotStep {
  code: number
  value: number
  label: string
}

const WB_WIRE: Record<string, number> = Object.fromEntries(
  Object.entries(WB_CODES).map(([code, name]) => [name, Number(code)]),
)
const u16 = (v: number): number => v & 0xffff
const x10 = (v: number): number => u16(Math.round(v * 10))

/** The property writes that put a recipe in the selected slot, in the camera's order. */
export function encodeRecipe(recipe: Recipe): SlotStep[] {
  const r = withDefaults(recipe)
  const film = FILM_CODES.indexOf(r.film as (typeof FILM_CODES)[number])
  if (film < 1) throw new RangeError(`Unknown film ${r.film}`)
  const mono = isMono(r.film)
  const kelvin = typeof r.wb === 'number'
  const steps: SlotStep[] = [
    { code: FujiProp.FilmSimulation, value: film, label: 'Film sim' },
    { code: FujiProp.DrPriority, value: 0, label: 'D-Range Pri' },
  ]
  // DR 0 leaves the camera's setting alone.
  if (r.dr) steps.push({ code: FujiProp.DynamicRange, value: r.dr, label: 'Dyn range' })
  steps.push({
    code: FujiProp.Grain,
    value: Math.max(1, GRAIN_CODES.indexOf(r.grain)),
    label: 'Grain',
  })
  if (!mono) {
    steps.push({
      code: FujiProp.ColorChrome,
      value: Math.max(1, LEVEL_CODES.lastIndexOf(r.color_chrome)),
      label: 'Color Chrome',
    })
    steps.push({
      code: FujiProp.FxBlue,
      value: Math.max(1, LEVEL_CODES.lastIndexOf(r.fx_blue)),
      label: 'CC FX Blue',
    })
  }
  steps.push({ code: FujiProp.SmoothSkin, value: 1, label: 'Smooth skin' })
  steps.push({
    code: FujiProp.WhiteBalance,
    value: kelvin ? WB_KELVIN : (WB_WIRE[r.wb as string] ?? 0x0002),
    label: 'White bal',
  })
  if (kelvin) steps.push({ code: FujiProp.Kelvin, value: r.wb as number, label: 'Kelvin' })
  if (!mono) {
    steps.push({ code: FujiProp.WbShiftRed, value: u16(r.wb_shift[0]), label: 'WB shift R' })
    steps.push({ code: FujiProp.WbShiftBlue, value: u16(r.wb_shift[1]), label: 'WB shift B' })
  }
  steps.push({ code: FujiProp.Highlight, value: x10(r.highlight), label: 'Highlight' })
  steps.push({ code: FujiProp.Shadow, value: x10(r.shadow), label: 'Shadow' })
  if (!mono) steps.push({ code: FujiProp.Color, value: x10(r.color), label: 'Color' })
  steps.push({ code: FujiProp.Sharpness, value: x10(r.sharpness), label: 'Sharpness' })
  const nr = Math.min(4, Math.max(-4, Math.round(r.nr)))
  steps.push({ code: FujiProp.NoiseReduction, value: NR_WIRE[nr + 4]!, label: 'Noise red' })
  steps.push({ code: FujiProp.Clarity, value: x10(r.clarity), label: 'Clarity' })
  return steps
}

/** A PTP string: character count with the NUL, then UTF-16LE, then the NUL. */
export function encodePtpString(value: string): ArrayBuffer {
  const out = new ArrayBuffer(1 + 2 * (value.length + 1))
  const view = new DataView(out)
  view.setUint8(0, value.length + 1)
  for (let i = 0; i < value.length; i++) view.setUint16(1 + 2 * i, value.charCodeAt(i), true)
  return out
}

/**
 * A slot's contents as the camera reported them, for Undo. The raw values put
 * back exactly what was there, including what a recipe can't hold (Auto DR,
 * custom white balance, D-Range Priority).
 */
export interface SlotBackup {
  raw: RawSlot
  /** The same contents as a recipe, for display. Null when the slot was empty. */
  recipe: Recipe | null
}

export interface SlotWrite {
  backup: SlotBackup
  /** The slot read back after the write. */
  written: Recipe | null
}

/** The property writes that put a backup's raw values back, in the camera's order. */
export function encodeBackup(raw: RawSlot): SlotStep[] {
  if (FILM_CODES[raw.film] === undefined) throw new RangeError('The backup is of an empty slot')
  const mono = MONO_CODES.has(raw.film)
  const steps: SlotStep[] = [{ code: FujiProp.FilmSimulation, value: raw.film, label: 'Film sim' }]
  if (raw.drPriority !== undefined)
    steps.push({ code: FujiProp.DrPriority, value: raw.drPriority, label: 'D-Range Pri' })
  // 0xFFFF is how the camera reports DR under Auto or D-Range Priority: not writable.
  if (raw.dr !== 0xffff)
    steps.push({ code: FujiProp.DynamicRange, value: raw.dr, label: 'Dyn range' })
  steps.push({ code: FujiProp.Grain, value: raw.grain, label: 'Grain' })
  if (!mono) {
    steps.push({ code: FujiProp.ColorChrome, value: raw.colorChrome, label: 'Color Chrome' })
    steps.push({ code: FujiProp.FxBlue, value: raw.fxBlue, label: 'CC FX Blue' })
  }
  if (raw.smoothSkin !== undefined)
    steps.push({ code: FujiProp.SmoothSkin, value: raw.smoothSkin, label: 'Smooth skin' })
  steps.push({ code: FujiProp.WhiteBalance, value: raw.wb, label: 'White bal' })
  if (raw.wb === WB_KELVIN)
    steps.push({ code: FujiProp.Kelvin, value: raw.kelvin, label: 'Kelvin' })
  if (!mono) {
    steps.push({ code: FujiProp.WbShiftRed, value: raw.wbRed, label: 'WB shift R' })
    steps.push({ code: FujiProp.WbShiftBlue, value: raw.wbBlue, label: 'WB shift B' })
  }
  steps.push({ code: FujiProp.Highlight, value: raw.highlight, label: 'Highlight' })
  steps.push({ code: FujiProp.Shadow, value: raw.shadow, label: 'Shadow' })
  if (!mono) steps.push({ code: FujiProp.Color, value: raw.color, label: 'Color' })
  steps.push({ code: FujiProp.Sharpness, value: raw.sharpness, label: 'Sharpness' })
  if (raw.nr !== undefined)
    steps.push({ code: FujiProp.NoiseReduction, value: raw.nr, label: 'Noise red' })
  steps.push({ code: FujiProp.Clarity, value: raw.clarity, label: 'Clarity' })
  return steps
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * The write sequence shared by writeSlot and restoreSlot: back up, name, each
 * property 20 ms apart, then read every value back. `onBackup` gets the
 * backup before anything is written, so a write that fails halfway can still
 * be undone. The slot that was selected before is selected again, and a
 * failure to do that is reported (with the write's own error, if any).
 */
async function writeSteps(
  transact: PtpTransact,
  slot: Slot,
  name: string,
  steps: SlotStep[],
  onStep?: (step: string) => void,
  onBackup?: (backup: SlotBackup) => void,
): Promise<SlotWrite> {
  const mode = await getU16(transact, FujiProp.Mode)
  if (mode !== FUJI_MODE_RAW_CONV_BACKUP)
    throw new PtpError('Set the camera to USB RAW CONV./BACKUP RESTORE first', PTP_OK)
  const before = await getU16(transact, FujiProp.Slot)
  let result: SlotWrite | undefined
  let failure: unknown
  try {
    onStep?.('backup')
    await selectSlot(transact, slot)
    const raw = await readRawSlot(transact)
    const backup: SlotBackup = { raw, recipe: decodeSlot(slot, raw).recipe }
    onBackup?.(backup)

    onStep?.('name')
    const r = await transact(
      PtpOp.SetDevicePropValue,
      [FujiProp.SlotName],
      encodePtpString(name),
      5000,
    )
    if (r.code !== PTP_OK) throw new PtpError(`The name was refused (${hex16(r.code)})`, r.code)

    for (const step of steps) {
      onStep?.(step.label)
      await setPropU16(transact, step.code, step.value)
      await sleep(20)
    }

    onStep?.('verify')
    for (const step of steps) {
      const v = await getU16(transact, step.code)
      // Grain "Off" can read back with a size.
      const ok =
        v === step.value ||
        (step.code === FujiProp.Grain && step.value === 1 && (v === 6 || v === 7))
      if (!ok) throw new PtpError(`${step.label} reads back ${v}, wrote ${step.value}`, PTP_OK)
    }
    const back = readPtpString(await getProp(transact, FujiProp.SlotName)).value
    if (back !== name) throw new PtpError(`The name reads back "${back}", wrote "${name}"`, PTP_OK)

    result = { backup, written: decodeSlot(slot, await readRawSlot(transact)).recipe }
  } catch (e) {
    failure = e
  }
  try {
    await restoreSelection(transact, before)
  } catch (e) {
    if (failure === undefined) throw e
    throw new PtpError(`${errorText(failure)}. ${errorText(e)}`, PTP_OK)
  }
  if (failure !== undefined) throw failure
  return result!
}

/**
 * Writes a recipe into a custom slot and verifies it by reading every value
 * back. Progress steps: "backup", "name", the property labels, "verify".
 */
export function writeSlot(
  transact: PtpTransact,
  slot: Slot,
  recipe: Recipe,
  onStep?: (step: string) => void,
  onBackup?: (backup: SlotBackup) => void,
): Promise<SlotWrite> {
  return writeSteps(transact, slot, cameraName(recipe.name), encodeRecipe(recipe), onStep, onBackup)
}

/** Puts a backup back into its slot exactly as it was read. */
export function restoreSlot(
  transact: PtpTransact,
  slot: Slot,
  backup: SlotBackup,
  onStep?: (step: string) => void,
): Promise<SlotWrite> {
  return writeSteps(transact, slot, backup.raw.name, encodeBackup(backup.raw), onStep)
}
