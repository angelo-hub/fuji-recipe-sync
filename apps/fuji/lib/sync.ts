import { normalize, sameSettings, type Recipe } from '@fuji-sync/recipes'

// Pure sync bookkeeping between the phone's library and the remote's copy. The
// remote keeps a whole list (library.put replaces it) and a revision number it
// bumps on every change. After a push the app remembers the remote's id, that
// revision and a hash of what it sent; comparing those on the next hello says
// which side changed.

/** FNV-1a over the normalized recipes: order and every setting count, defaults do not. */
export function libraryHash(recipes: Recipe[]): string {
  const text = JSON.stringify(recipes.map(normalize))
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

export interface SyncMark {
  remoteId: string
  rev: number
  hash: string
}

export type SyncStatus =
  /** Phone and remote hold the same list. */
  | 'synced'
  /** The phone's list changed since the last push. */
  | 'local-changes'
  /** The remote's list changed (another phone, or a reflash) and the phone's did not. */
  | 'remote-changes'
  /** Both changed, or this remote was never synced from this phone. */
  | 'diverged'
  | 'never'

export function syncStatus(
  mark: SyncMark | undefined,
  remoteId: string,
  remoteRev: number,
  localHash: string,
): SyncStatus {
  if (mark === undefined || mark.remoteId !== remoteId) return 'never'
  const localChanged = mark.hash !== localHash
  const remoteChanged = mark.rev !== remoteRev
  if (!localChanged && !remoteChanged) return 'synced'
  if (localChanged && !remoteChanged) return 'local-changes'
  if (!localChanged && remoteChanged) return 'remote-changes'
  return 'diverged'
}

export function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Gives each incoming recipe the id (and anything else stored with it, like its
 * origin) of an unclaimed item with the same name and settings, so tagged photos
 * and source links survive pulling the remote's copy. Others get a new id.
 */
export function keepIds<T extends { id: string; recipe: Recipe }>(
  previous: readonly T[],
  recipes: readonly Recipe[],
): (T | { id: string; recipe: Recipe })[] {
  const left = [...previous]
  return recipes.map((r) => {
    const recipe = normalize(r)
    const i = left.findIndex((p) => p.recipe.name === recipe.name && sameSettings(p.recipe, recipe))
    if (i < 0) return { id: newId(), recipe }
    const [match] = left.splice(i, 1)
    return { ...match!, recipe }
  })
}
