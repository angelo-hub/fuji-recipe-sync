import {
  LATEST_FIRMWARE_URL,
  parseFirmwareManifest,
  type FirmwareRelease,
} from '@fuji-sync/recipes'
import { useQuery } from '@tanstack/react-query'

import { APP_VERSION } from './appInfo'

// The remote's firmware releases on GitHub: firmware.json of the latest release,
// and the image itself. The remote verifies the image's SHA-256 before it
// switches to it, so a bad download cannot brick it.

const HEADERS = { 'User-Agent': `FujiRecipeSync/${APP_VERSION}` }

async function fetchWithTimeout(url: string, ms: number): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try {
    const res = await fetch(url, { headers: HEADERS, signal: ctrl.signal })
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
    return res
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError')
      throw new Error('GitHub took too long to answer', { cause: e })
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/** The latest firmware release; null when none is published yet. */
export function useLatestFirmware(enabled: boolean) {
  return useQuery({
    queryKey: ['firmware', 'latest'],
    enabled,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<FirmwareRelease | null> => {
      const res = await fetch(LATEST_FIRMWARE_URL, { headers: HEADERS })
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
      return parseFirmwareManifest(await res.json())
    },
  })
}

/** Downloads a release's image and checks its size against firmware.json. */
export async function downloadFirmware(release: FirmwareRelease): Promise<Uint8Array> {
  const res = await fetchWithTimeout(release.imageUrl, 120_000)
  const image = new Uint8Array(await res.arrayBuffer())
  if (image.length !== release.size)
    throw new Error(`the download is ${image.length} bytes, expected ${release.size}`)
  return image
}
