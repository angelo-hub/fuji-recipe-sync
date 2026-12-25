import { describe, expect, it } from 'vitest'

import { sameSettings } from './recipe.ts'

import {
  decodeSlot,
  encodeRecipe,
  FujiProp,
  PTP_OK,
  type PtpReply,
  type PtpTransact,
  probeCamera,
  readPtpString,
  readSlots,
  writeSlot,
  readU16,
} from './ptp.ts'

function bytes(...b: number[]): ArrayBuffer {
  return new Uint8Array(b).buffer
}

function ptpString(s: string): ArrayBuffer {
  const out = [s.length + 1]
  for (const ch of s) out.push(ch.charCodeAt(0) & 0xff, ch.charCodeAt(0) >> 8)
  out.push(0, 0)
  return bytes(...out)
}

/** A fake camera: answers GetDevicePropValue from a table, refuses anything else. */
function fakeCamera(props: Record<number, ArrayBuffer>): {
  transact: PtpTransact
  calls: number[][]
} {
  const calls: number[][] = []
  const transact: PtpTransact = async (op, params, dataOut) => {
    calls.push([op, ...params])
    expect(dataOut).toBeUndefined()
    const value = op === 0x1015 ? props[params[0]!] : undefined
    const reply: PtpReply =
      value === undefined
        ? { code: 0x200a, params: [], data: new ArrayBuffer(0) }
        : { code: PTP_OK, params: [], data: value }
    return reply
  }
  return { transact, calls }
}

describe('PTP decoding', () => {
  it('reads little-endian u16', () => {
    expect(readU16(bytes(0x06, 0x00))).toBe(6)
    expect(readU16(bytes(0x34, 0x12))).toBe(0x1234)
    expect(() => readU16(bytes(1))).toThrow(RangeError)
  })

  it('reads PTP strings', () => {
    expect(readPtpString(ptpString('Kodachrome'))).toEqual({
      value: 'Kodachrome',
      size: 1 + 2 * 11,
    })
    expect(readPtpString(bytes(0)).value).toBe('')
    expect(readPtpString(new ArrayBuffer(0)).value).toBe('')
  })

  it('stops at a truncated string instead of throwing', () => {
    expect(readPtpString(bytes(5, 0x41, 0x00, 0x42)).value).toBe('A')
  })
})

describe('probeCamera', () => {
  it('reads mode, slot and slot name when slot access is available', async () => {
    const cam = fakeCamera({
      [FujiProp.Mode]: bytes(6, 0),
      [FujiProp.Slot]: bytes(2, 0),
      [FujiProp.SlotName]: ptpString('Portra'),
    })
    const probe = await probeCamera(cam.transact)
    expect(probe).toEqual({
      mode: { ok: true, value: 6 },
      slotAccess: true,
      slot: { ok: true, value: 2 },
      slotName: { ok: true, value: 'Portra' },
    })
    // Read-only: only GetDevicePropValue.
    expect(cam.calls.every(([op]) => op === 0x1015)).toBe(true)
  })

  it('skips slot reads outside RAW CONV./BACKUP RESTORE', async () => {
    const cam = fakeCamera({ [FujiProp.Mode]: bytes(1, 0) })
    const probe = await probeCamera(cam.transact)
    expect(probe.slotAccess).toBe(false)
    expect(probe.slot.ok).toBe(false)
    expect(cam.calls).toHaveLength(1)
  })

  it('reports a refused property without failing the whole probe', async () => {
    const cam = fakeCamera({ [FujiProp.Mode]: bytes(6, 0), [FujiProp.Slot]: bytes(1, 0) })
    const probe = await probeCamera(cam.transact)
    expect(probe.slot).toEqual({ ok: true, value: 1 })
    expect(probe.slotName).toEqual({ ok: false, error: 'Reading 0xD18D was refused (0x200A)' })
  })
})

describe('slot read', () => {
  const u16 = (v: number): ArrayBuffer => bytes(v & 0xff, (v >> 8) & 0xff)
  const neg = (v: number): number => (v + 0x10000) & 0xffff

  // C1: Classic Neg, 5200K, shifted WB, DR400, tones in tenths, NR -4.
  const C1: Record<number, number> = {
    [FujiProp.FilmSimulation]: 17,
    [FujiProp.Grain]: 3,
    [FujiProp.ColorChrome]: 3,
    [FujiProp.FxBlue]: 2,
    [FujiProp.WhiteBalance]: 0x8007,
    [FujiProp.Kelvin]: 5200,
    [FujiProp.WbShiftRed]: 2,
    [FujiProp.WbShiftBlue]: neg(-5),
    [FujiProp.DynamicRange]: 400,
    [FujiProp.Highlight]: neg(-10),
    [FujiProp.Shadow]: 15,
    [FujiProp.Color]: neg(-20),
    [FujiProp.Sharpness]: neg(-20),
    [FujiProp.NoiseReduction]: 0x8000,
    [FujiProp.Clarity]: neg(-30),
  }
  // C2: Acros, auto DR, grain "off" with a size; C3: empty.
  const C2 = {
    ...C1,
    [FujiProp.FilmSimulation]: 12,
    [FujiProp.Grain]: 6,
    [FujiProp.DynamicRange]: 0xffff,
  }
  const C3 = { ...C1, [FujiProp.FilmSimulation]: 0xffff }

  function slotCamera(selected = 2): { transact: PtpTransact; sets: number[][] } {
    let slot = selected
    const tables: Record<number, Record<number, number>> = { 1: C1, 2: C2, 3: C3 }
    const names: Record<number, string> = { 1: 'Cinestill', 2: '' }
    const sets: number[][] = []
    const transact: PtpTransact = async (op, params, dataOut) => {
      const ok = (data = new ArrayBuffer(0)): PtpReply => ({ code: PTP_OK, params: [], data })
      if (op === 0x1016 && params[0] === FujiProp.Slot && dataOut) {
        slot = readU16(dataOut)
        sets.push([params[0], slot])
        return ok()
      }
      if (op !== 0x1015) return { code: 0x2005, params: [], data: new ArrayBuffer(0) }
      const code = params[0]!
      if (code === FujiProp.Slot) return ok(u16(slot))
      if (code === FujiProp.SlotName) return ok(ptpString(names[slot] ?? ''))
      const v = tables[slot]![code]
      return v === undefined ? { code: 0x200a, params: [], data: new ArrayBuffer(0) } : ok(u16(v))
    }
    return { transact, sets }
  }

  it('reads C1–C3 as recipes and puts the selected slot back', async () => {
    const { transact, sets } = slotCamera(2)
    const seen: number[] = []
    const out = await readSlots(transact, [1, 2, 3], (c) => seen.push(c.slot))
    expect(seen).toEqual([1, 2, 3])
    expect(out[0]).toEqual({
      slot: 1,
      recipe: {
        name: 'Cinestill',
        film: 'Classic Neg',
        grain: 'strong-small',
        color_chrome: 'strong',
        fx_blue: 'weak',
        wb: 5200,
        wb_shift: [2, -5],
        dr: 400,
        highlight: -1,
        shadow: 1.5,
        color: -2,
        sharpness: -2,
        nr: -4,
        clarity: -3,
      },
    })
    // Mono: no colour fields; grain 6 is off; DR auto reads as no DR; unnamed slot.
    const c2 = out[1]!.recipe!
    expect(c2.name).toBe('C2')
    expect(c2.film).toBe('Acros')
    expect(c2.grain).toBe('off')
    expect(c2.dr ?? 0).toBe(0)
    expect(c2.color_chrome ?? 'off').toBe('off')
    expect(out[2]).toEqual({ slot: 3, recipe: null })
    expect(sets).toEqual([
      [FujiProp.Slot, 1],
      [FujiProp.Slot, 2],
      [FujiProp.Slot, 3],
      [FujiProp.Slot, 2],
    ])
  })

  it('reports a slot the camera will not select and reads the rest', async () => {
    const { transact } = slotCamera(1)
    const refusing: PtpTransact = async (op, params, dataOut, t) =>
      op === 0x1016 && dataOut && readU16(dataOut) === 2
        ? { code: 0x2019, params: [], data: new ArrayBuffer(0) }
        : transact(op, params, dataOut, t)
    const out = await readSlots(refusing, [1, 2, 3])
    expect(out[0]!.recipe?.name).toBe('Cinestill')
    expect(out[1]!.recipe).toBeNull()
    expect(out[1]!.error).toMatch(/refused \(0x2019\)/)
    expect(out[2]).toEqual({ slot: 3, recipe: null })
  })

  it('decodes custom white balance as auto, like the firmware', () => {
    const raw = {
      name: 'X',
      film: 1,
      grain: 1,
      colorChrome: 1,
      fxBlue: 1,
      wb: 0x8008,
      kelvin: 0,
      wbRed: 0,
      wbBlue: 0,
      dr: 100,
      highlight: 0,
      shadow: 0,
      color: 0,
      sharpness: 0,
      clarity: 0,
    }
    expect(decodeSlot(1, raw).recipe?.wb).toBe('auto')
  })
})

describe('slot write', () => {
  /** A camera with three slots that keeps every property write. */
  function writableCamera(): {
    transact: PtpTransact
    slots: Record<number, Record<number, number>>
    names: Record<number, string>
    sets: number[]
  } {
    let selected = 3
    const slots: Record<number, Record<number, number>> = { 1: {}, 2: {}, 3: {} }
    const names: Record<number, string> = { 1: '', 2: '', 3: '' }
    // C1 starts with Provia so there is something to back up.
    slots[1]![FujiProp.FilmSimulation] = 1
    const sets: number[] = []
    const ok = (data = new ArrayBuffer(0)): PtpReply => ({ code: PTP_OK, params: [], data })
    const u16 = (v: number): ArrayBuffer => new Uint8Array([v & 0xff, v >> 8]).buffer
    const transact: PtpTransact = async (op, params, dataOut) => {
      const code = params[0]!
      if (op === 0x1016 && dataOut) {
        sets.push(code)
        if (code === FujiProp.Slot) selected = readU16(dataOut)
        else if (code === FujiProp.SlotName) names[selected] = readPtpString(dataOut).value
        else slots[selected]![code] = readU16(dataOut)
        return ok()
      }
      if (code === FujiProp.Mode) return ok(u16(6))
      if (code === FujiProp.Slot) return ok(u16(selected))
      if (code === FujiProp.SlotName) return ok(ptpString(names[selected]!))
      return ok(u16(slots[selected]![code] ?? 0))
    }
    return { transact, slots, names, sets }
  }

  const recipe = {
    name: 'Cinestill 800T night',
    film: 'Classic Neg',
    grain: 'strong-small',
    color_chrome: 'strong',
    fx_blue: 'weak',
    wb: 3200,
    wb_shift: [-3, 5],
    dr: 400,
    highlight: -1.5,
    shadow: 2,
    color: -2,
    sharpness: -2,
    nr: -4,
    clarity: -3,
  } as const

  it('writes a recipe, verifies it and reads back the same settings', async () => {
    const cam = writableCamera()
    const steps: string[] = []
    const { previous, written } = await writeSlot(
      cam.transact,
      1,
      { ...recipe, wb_shift: [-3, 5] },
      (s) => steps.push(s),
    )
    expect(previous?.film).toBe('Provia')
    expect(written).not.toBeNull()
    expect(sameSettings(written!, { ...recipe, wb_shift: [-3, 5] })).toBe(true)
    expect(cam.names[1]).toBe('Cinestill 800T')
    expect(steps[0]).toBe('backup')
    expect(steps.at(-1)).toBe('verify')
    // Film first, DR priority off before DR, and the selected slot put back.
    expect(cam.sets.indexOf(FujiProp.FilmSimulation)).toBeLessThan(
      cam.sets.indexOf(FujiProp.DynamicRange),
    )
    expect(cam.sets.indexOf(FujiProp.DrPriority)).toBeLessThan(
      cam.sets.indexOf(FujiProp.DynamicRange),
    )
    expect(cam.slots[1]![FujiProp.DrPriority]).toBe(0)
    expect(cam.sets.at(-1)).toBe(FujiProp.Slot)
  })

  it('skips colour-only properties for monochrome films and leaves DR alone at 0', () => {
    const codes = encodeRecipe({ name: 'Acros', film: 'Acros', dr: 0 }).map((s) => s.code)
    expect(codes).not.toContain(FujiProp.ColorChrome)
    expect(codes).not.toContain(FujiProp.WbShiftRed)
    expect(codes).not.toContain(FujiProp.Color)
    expect(codes).not.toContain(FujiProp.DynamicRange)
  })

  it('fails when a value does not land', async () => {
    const cam = writableCamera()
    const lossy: PtpTransact = async (op, params, dataOut, t) =>
      op === 0x1016 && params[0] === FujiProp.Clarity
        ? { code: PTP_OK, params: [], data: new ArrayBuffer(0) }
        : cam.transact(op, params, dataOut, t)
    await expect(writeSlot(lossy, 2, { ...recipe, wb_shift: [-3, 5] })).rejects.toThrow(
      /Clarity reads back/,
    )
  })
})
