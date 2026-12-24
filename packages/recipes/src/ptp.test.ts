import { describe, expect, it } from 'vitest'

import {
  FujiProp,
  PTP_OK,
  type PtpReply,
  type PtpTransact,
  probeCamera,
  readPtpString,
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
