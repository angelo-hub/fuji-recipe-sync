// Remote firmware releases and the pieces of an over-the-air update that need no
// React Native: where releases live, what firmware.json says, version order and
// base64 for the ota.data requests (docs/protocol.md, "Firmware update").

/** The repository; its firmware-v* releases carry firmware.json and the image. */
export const FIRMWARE_REPO = 'angelo-hub/fuji-recipes'

/**
 * firmware.json of the newest firmware release, copied to the docs site on every
 * release (.github/workflows/pages.yml). GitHub's releases/latest can't be used:
 * app releases share the repository. Pages also has no API rate limit.
 */
export const LATEST_FIRMWARE_URL =
  'https://angelo-hub.github.io/fuji-recipes/firmware/firmware.json'

/** Docs page for the one-time USB install that adds OTA support (0.2.0 → 0.3.0). */
export const FIRMWARE_INSTALL_DOCS = 'https://angelo-hub.github.io/fuji-recipes/install.html'

/** The first firmware that accepts ota.* requests. */
export const OTA_MIN_VERSION = '0.3.0'

export interface FirmwareRelease {
  version: string
  size: number
  /** Lowercase hex SHA-256 of the image. */
  sha256: string
  /** Where the image downloads from. */
  imageUrl: string
  /** The release page, for notes. */
  pageUrl: string
}

/** Reads a release's firmware.json; null if it is not one. */
export function parseFirmwareManifest(json: unknown): FirmwareRelease | null {
  if (typeof json !== 'object' || json === null) return null
  const m = json as Record<string, unknown>
  const { version, size, sha256, file } = m
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+/.test(version)) return null
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) return null
  if (typeof sha256 !== 'string' || !/^[0-9a-fA-F]{64}$/.test(sha256)) return null
  if (typeof file !== 'string' || !/^[\w.-]+$/.test(file)) return null
  const tag = `firmware-v${version}`
  return {
    version,
    size,
    sha256: sha256.toLowerCase(),
    imageUrl: `https://github.com/${FIRMWARE_REPO}/releases/download/${tag}/${file}`,
    pageUrl: `https://github.com/${FIRMWARE_REPO}/releases/tag/${tag}`,
  }
}

function parseVersion(v: string): { nums: number[]; pre: string } {
  const [core = '', pre = ''] = v.trim().replace(/^v/, '').split('-', 2)
  return { nums: core.split('.').map((n) => Number.parseInt(n, 10) || 0), pre }
}

/** Orders `x.y.z` versions numerically; a pre-release suffix sorts before its release. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a)
  const y = parseVersion(b)
  for (let i = 0; i < 3; i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0)
    if (d !== 0) return Math.sign(d)
  }
  if (x.pre === y.pre) return 0
  if (x.pre === '') return 1
  if (y.pre === '') return -1
  return x.pre < y.pre ? -1 : 1
}

export type FirmwareStatus =
  | { kind: 'current' }
  | { kind: 'available'; release: FirmwareRelease }
  /** A newer release exists, but this firmware predates OTA: install once over USB. */
  | { kind: 'usb-only'; release: FirmwareRelease }

export function firmwareStatus(
  remote: { fw: string; ota: boolean },
  latest: FirmwareRelease,
): FirmwareStatus {
  if (compareVersions(latest.version, remote.fw) <= 0) return { kind: 'current' }
  return remote.ota ? { kind: 'available', release: latest } : { kind: 'usb-only', release: latest }
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Standard base64 with padding. */
export function bytesToBase64(bytes: Uint8Array): string {
  const out: string[] = []
  let i = 0
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!
    out.push(B64[n >> 18]!, B64[(n >> 12) & 63]!, B64[(n >> 6) & 63]!, B64[n & 63]!)
  }
  const rest = bytes.length - i
  if (rest === 1) {
    const n = bytes[i]! << 16
    out.push(B64[n >> 18]!, B64[(n >> 12) & 63]!, '==')
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8)
    out.push(B64[n >> 18]!, B64[(n >> 12) & 63]!, B64[(n >> 6) & 63]!, '=')
  }
  return out.join('')
}
