import { Directory, File, FileMode, Paths } from 'expo-file-system'

// Android can't draw a RAF, so the Match photos scan shows a RAW-only shot
// through the full-size JPEG preview inside it, saved to
// documents/photos/previews/. Those files belong to the app and are swept away
// once neither the scan's results nor a saved tag shows them. Nothing outside
// that folder is ever deleted here: library photos are only referenced.

const previewsDir = (): Directory => new Directory(Paths.document, 'photos', 'previews')

const SEGMENT = '/photos/previews/'

/** The preview's file name when the URI is one of ours, else null (a library photo). */
export function previewName(uri: string): string | null {
  const at = uri.lastIndexOf(SEGMENT)
  if (at < 0) return null
  const name = decodeURIComponent(uri.slice(at + SEGMENT.length))
  return /^[\w-]+\.jpg$/.test(name) ? name : null
}

const u32be = (b: Uint8Array, o: number): number =>
  ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0

/**
 * Saves the JPEG preview of a RAF (offset and length sit at bytes 84 and 88 of
 * its header) once, and returns its URI.
 */
export function writePreview(rafUri: string, head: Uint8Array, assetId: string): string {
  const dir = previewsDir()
  const out = new File(dir, `${assetId.replace(/[^\w-]/g, '_')}.jpg`)
  if (out.exists) return out.uri
  if (!dir.exists) dir.create({ intermediates: true })
  const handle = new File(rafUri).open(FileMode.ReadOnly)
  try {
    handle.offset = u32be(head, 84)
    const bytes = handle.readBytes(u32be(head, 88))
    try {
      out.write(bytes)
    } catch (e) {
      // A half-written preview would be taken as done next time.
      if (out.exists) out.delete()
      throw e
    }
  } finally {
    handle.close()
  }
  return out.uri
}

/**
 * Deletes every preview not shown by one of the URIs in use (tags and scan
 * results; other URIs are ignored). Returns how many files went.
 */
export function sweepPreviews(inUse: Iterable<string>): number {
  const keep = new Set<string>()
  for (const uri of inUse) {
    const name = previewName(uri)
    if (name !== null) keep.add(name)
  }
  let removed = 0
  try {
    const dir = previewsDir()
    if (!dir.exists) return 0
    for (const entry of dir.list()) {
      if (!(entry instanceof File) || keep.has(entry.name)) continue
      try {
        entry.delete()
        removed++
      } catch {
        // Gone already, or busy: the next sweep tries again.
      }
    }
  } catch (e) {
    if (__DEV__) console.log('[previews] sweep failed', e instanceof Error ? e.message : e)
  }
  if (__DEV__ && removed > 0) console.log(`[previews] removed ${removed}`)
  return removed
}
