// PTP helpers for talking to the camera directly over USB (no ESP32 remote).
// The native side (react-native-fuji-link's CameraUsb) only runs raw PTP
// transactions; decoding and the Fujifilm property codes live here so iOS and
// Android share them, as the firmware's src/ptp.c and src/fuji.c do in C.
//
// Pure TypeScript: the transport is passed in as a function.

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
  FilmSimulation: 0xd192,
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
