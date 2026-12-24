import { describe, expect, it } from 'vitest'

import {
  bytesToBase64,
  compareVersions,
  firmwareStatus,
  parseFirmwareManifest,
  type FirmwareRelease,
} from './firmware.ts'
import { LinkClient } from './protocol.ts'

const SHA = 'ab'.repeat(32)

describe('parseFirmwareManifest', () => {
  it('reads firmware.json and points at the tagged release', () => {
    const r = parseFirmwareManifest({
      version: '0.3.0',
      file: 'fuji-remote-ota.bin',
      size: 1000,
      sha256: SHA.toUpperCase(),
    })
    expect(r).toEqual({
      version: '0.3.0',
      size: 1000,
      sha256: SHA,
      imageUrl:
        'https://github.com/angelo-hub/fujifilm-recipe-editor/releases/download/v0.3.0/fuji-remote-ota.bin',
      pageUrl: 'https://github.com/angelo-hub/fujifilm-recipe-editor/releases/tag/v0.3.0',
    })
  })

  it('rejects anything malformed', () => {
    expect(parseFirmwareManifest(null)).toBeNull()
    expect(parseFirmwareManifest({ version: 'x', file: 'a.bin', size: 1, sha256: SHA })).toBeNull()
    expect(
      parseFirmwareManifest({ version: '1.0.0', file: '../a', size: 1, sha256: SHA }),
    ).toBeNull()
    expect(
      parseFirmwareManifest({ version: '1.0.0', file: 'a.bin', size: 0, sha256: SHA }),
    ).toBeNull()
    expect(
      parseFirmwareManifest({ version: '1.0.0', file: 'a.bin', size: 1, sha256: 'abc' }),
    ).toBeNull()
  })
})

describe('compareVersions', () => {
  it('orders numerically', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1)
    expect(compareVersions('v1.2.3', '1.2.3')).toBe(0)
    expect(compareVersions('0.2.0', '0.3.0')).toBe(-1)
    expect(compareVersions('1.0.0-rc.1', '1.0.0')).toBe(-1)
  })
})

describe('firmwareStatus', () => {
  const latest = parseFirmwareManifest({
    version: '0.4.0',
    file: 'f.bin',
    size: 1,
    sha256: SHA,
  }) as FirmwareRelease
  it('offers an update only when the remote takes OTA', () => {
    expect(firmwareStatus({ fw: '0.4.0', ota: true }, latest).kind).toBe('current')
    expect(firmwareStatus({ fw: '0.3.0', ota: true }, latest).kind).toBe('available')
    expect(firmwareStatus({ fw: '0.2.0', ota: false }, latest).kind).toBe('usb-only')
  })
})

describe('bytesToBase64', () => {
  it('matches the platform encoder for every padding case', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 255, 8192]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 255)
      expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'))
    }
  })
})

// A fake remote that answers ota.* the way link.c does.
function remote(failAt?: number) {
  const ops: Record<string, unknown>[] = []
  let received = 0
  const client: LinkClient = new LinkClient(async (line) => {
    const req = JSON.parse(line) as Record<string, unknown>
    ops.push(req)
    const reply = (fields: Record<string, unknown>) =>
      queueMicrotask(() => client.receive(JSON.stringify({ id: req.id, ...fields })))
    if (req.op === 'ota.begin') reply({ ok: true, chunk: 4 })
    else if (req.op === 'ota.data') {
      if (req.off === failAt) return reply({ ok: false, error: 'flash write: ESP_FAIL' })
      received += Buffer.from(req.data as string, 'base64').length
      reply({ ok: true, received })
    } else reply({ ok: true })
  })
  return { client, ops }
}

describe('LinkClient.updateFirmware', () => {
  it('sends the image in chunks, in order, then ota.end', async () => {
    const { client, ops } = remote()
    const image = Uint8Array.from({ length: 10 }, (_, i) => i)
    const progress: number[] = []
    await client.updateFirmware(image, SHA, (sent) => progress.push(sent))
    expect(ops.map((o) => o.op)).toEqual([
      'ota.begin',
      'ota.data',
      'ota.data',
      'ota.data',
      'ota.end',
    ])
    expect(ops[0]).toMatchObject({ size: 10, sha256: SHA })
    expect(ops.slice(1, 4).map((o) => o.off)).toEqual([0, 4, 8])
    expect(progress).toEqual([4, 8, 10])
  })

  it('aborts on the remote when a chunk fails', async () => {
    const { client, ops } = remote(4)
    await expect(client.updateFirmware(new Uint8Array(10), SHA)).rejects.toThrow('flash write')
    expect(ops.at(-1)?.op).toBe('ota.abort')
  })

  it('reads ota support from hello', async () => {
    const client: LinkClient = new LinkClient(async (line) => {
      const { id } = JSON.parse(line) as { id: number }
      queueMicrotask(() => client.receive(JSON.stringify({ id, ok: true, fw: '0.3.0', ota: true })))
    })
    expect((await client.hello('1')).ota).toBe(true)
  })
})
