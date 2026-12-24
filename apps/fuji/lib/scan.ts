import { matchShot, readFujiShot, type Candidate, type FujiShot } from '@fuji-sync/recipes'
import { Directory, File, FileMode, Paths } from 'expo-file-system'
import * as MediaLibrary from 'expo-media-library'
import { Platform } from 'react-native'

import type { LibraryItem } from '@/lib/library'
import type { LibraryPhoto } from '@/lib/photos'

// Finds photos in the library that were shot with a library recipe. It reads
// only the head of each file (EXIF sits at the start of a JPEG, and of a RAF's
// preview), parses Fuji's MakerNote and compares the look with every recipe.
// Needs photo library access; asked for when the scan starts.

/** EXIF lives in the first few KB; 256 KB also covers a RAF's header and preview start. */
const HEAD = 256 * 1024

export interface ScannedPhoto {
  photo: LibraryPhoto
  filename: string
  shot: FujiShot
  candidates: Candidate<LibraryItem>[]
}

export interface ScanResult {
  matched: ScannedPhoto[]
  /** Fuji photos whose look fits no recipe in the library. */
  unmatched: number
  /** Photos without Fuji settings (other cameras, screenshots, stripped edits). */
  other: number
  /** "limited" when the user shared only some photos. */
  access: 'all' | 'limited'
  /** Photos read so far, of how many in the range. */
  scanned: number
  total: number
  /** Stopped early by Cancel; the counts cover what was read. */
  cancelled: boolean
}

export interface ScanOptions {
  days: number
  onProgress?: (scanned: number, total: number) => void
  /** Called with each match as it's found, so results can show while scanning. */
  onMatch?: (photo: ScannedPhoto) => void
  /** Set `cancelled` to stop after the photo being read. */
  signal?: { cancelled: boolean }
}

function readHead(uri: string): Uint8Array {
  // Read-only: library files can't be opened for writing (the default mode).
  const handle = new File(uri).open(FileMode.ReadOnly)
  try {
    return handle.readBytes(HEAD)
  } finally {
    handle.close()
  }
}

const RAF_MAGIC = 'FUJIFILMCCD-RAW'
const isRaf = (head: Uint8Array): boolean =>
  String.fromCharCode(...head.subarray(0, RAF_MAGIC.length)) === RAF_MAGIC
const u32be = (b: Uint8Array, o: number): number =>
  ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0

/**
 * Android can't draw a RAF, so a RAW-only shot is shown through the full-size
 * JPEG preview inside it (offset and length sit at bytes 84 and 88 of the
 * header), saved once to the app's documents.
 */
function rafPreview(uri: string, head: Uint8Array, id: string): string {
  const dir = new Directory(Paths.document, 'photos', 'previews')
  const out = new File(dir, `${id.replace(/[^\w-]/g, '_')}.jpg`)
  if (out.exists) return out.uri
  if (!dir.exists) dir.create({ intermediates: true })
  const handle = new File(uri).open(FileMode.ReadOnly)
  try {
    handle.offset = u32be(head, 84)
    out.write(handle.readBytes(u32be(head, 88)))
  } finally {
    handle.close()
  }
  return out.uri
}

/** A URI expo-image can show for a library asset: the Photos asset on iOS, the file on Android. */
function displayUri(id: string, fileUri: string, head: Uint8Array): string {
  if (Platform.OS === 'ios') return `ph://${id}`
  return isRaf(head) ? rafPreview(fileUri, head, id) : fileUri
}

export class ScanDenied extends Error {}

export async function scanLibrary(
  items: readonly LibraryItem[],
  opts: ScanOptions,
): Promise<ScanResult> {
  const perm = await MediaLibrary.requestPermissionsAsync(false, ['photo'])
  if (!perm.granted) throw new ScanDenied('Photo library access is off for this app')
  const since = Date.now() - opts.days * 24 * 60 * 60 * 1000
  const assets = await new MediaLibrary.Query()
    .eq(MediaLibrary.AssetField.MEDIA_TYPE, MediaLibrary.MediaType.IMAGE)
    .gte(MediaLibrary.AssetField.CREATION_TIME, since)
    .orderBy({ key: MediaLibrary.AssetField.CREATION_TIME, ascending: false })
    .limit(500)
    .exe()

  const result: ScanResult = {
    matched: [],
    unmatched: 0,
    other: 0,
    access: perm.accessPrivileges === 'limited' ? 'limited' : 'all',
    scanned: 0,
    total: assets.length,
    cancelled: false,
  }
  let logged = 0
  opts.onProgress?.(0, assets.length)
  for (let i = 0; i < assets.length; i++) {
    if (opts.signal?.cancelled === true) {
      result.cancelled = true
      break
    }
    const asset = assets[i]!
    result.scanned = i + 1
    try {
      const [uri, filename, width, height] = await Promise.all([
        asset.getUri(),
        asset.getFilename(),
        asset.getWidth(),
        asset.getHeight(),
      ])
      const head = readHead(uri)
      const shot = readFujiShot(head)
      if (shot === null) {
        result.other++
        continue
      }
      const candidates = matchShot(shot, items)
      if (__DEV__) {
        // What the camera recorded, for checking the parser against real files.
        const { tags, ...look } = shot
        console.log(
          `[scan] ${filename} ${uri.split('.').pop()} → ${candidates[0]?.item.recipe.name ?? 'no match'}`,
          JSON.stringify(look),
          candidates.map(
            (c) =>
              `${c.item.recipe.name}:${c.match.kind}:${c.match.diffs.map((d) => `${d.label} ${d.want}→${d.got}`).join(',')}`,
          ),
        )
        if (logged++ < 3) console.log(`[scan] ${filename} tags`, JSON.stringify(tags))
      }
      if (candidates.length === 0) {
        result.unmatched++
        continue
      }
      const found: ScannedPhoto = {
        photo: { assetId: asset.id, uri: displayUri(asset.id, uri, head), width, height },
        filename,
        shot,
        candidates,
      }
      result.matched.push(found)
      opts.onMatch?.(found)
    } catch (e) {
      if (__DEV__) console.log('[scan] skipped', asset.id, e instanceof Error ? e.message : e)
      result.other++
    } finally {
      opts.onProgress?.(i + 1, assets.length)
    }
  }
  return result
}
