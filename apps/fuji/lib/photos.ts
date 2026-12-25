import { Directory, File, Paths } from 'expo-file-system'
import * as ImagePicker from 'expo-image-picker'
import { create } from 'zustand'

import { readJson, storage, writeJson } from '@/lib/storage'
import { newId } from '@/lib/sync'

// Photos tagged with a recipe. Two kinds:
// - picked with the system photo picker (no library permission): copied into the
//   app's documents folder, so they stay even if deleted from Photos;
// - found by "Match photos" in the library: referenced by their library id, not
//   copied (RAWs are tens of MB), and shown through the library's own previews.

export interface TaggedPhoto {
  id: string
  recipeId: string
  /** File name inside the app's photos folder (picked photos). */
  file?: string
  /** Library photo: its asset id and a URI an <Image> can show (ph:// on iOS). */
  asset?: { id: string; uri: string }
  width: number
  height: number
  addedAt: number
}

/** A library photo to tag, from the matcher. */
export interface LibraryPhoto {
  assetId: string
  uri: string
  width: number
  height: number
}

const KEY = 'photos'
const dir = (): Directory => new Directory(Paths.document, 'photos')

export function photoUri(p: TaggedPhoto): string {
  return p.asset?.uri ?? new File(dir(), p.file ?? '').uri
}

interface PhotoStore {
  photos: TaggedPhoto[]
  /**
   * False when saved tags were there but couldn't be read: `photos` is then
   * empty without meaning "no tags", so nothing may delete files on its word
   * (the RAF preview sweep) until a launch reads them.
   */
  tagsKnown: boolean
  /** Opens the picker and tags what the user chose; returns how many were added. */
  pick: (recipeId: string) => Promise<number>
  /** Tags library photos with recipes, skipping ones already tagged; returns how many. */
  tagLibrary: (tags: { recipeId: string; photo: LibraryPhoto }[]) => number
  remove: (id: string) => void
  /** Drops a recipe's photos, files included (the recipe was deleted). */
  removeRecipe: (recipeId: string) => void
}

function deleteFile(p: TaggedPhoto): void {
  // A library photo: nothing of ours to delete, except on Android the RAF
  // preview it may be shown through, which matchScan sweeps once unused.
  if (p.file === undefined) return
  try {
    const f = new File(dir(), p.file)
    if (f.exists) f.delete()
  } catch {
    // Already gone; the entry is removed either way.
  }
}

function load(): Pick<PhotoStore, 'photos' | 'tagsKnown'> {
  if (!storage.contains(KEY)) return { photos: [], tagsKnown: true }
  const stored = readJson<unknown>(KEY)
  return Array.isArray(stored)
    ? { photos: stored as TaggedPhoto[], tagsKnown: true }
    : { photos: [], tagsKnown: false }
}

export const usePhotos = create<PhotoStore>((set, get) => {
  const commit = (photos: TaggedPhoto[]): void => {
    writeJson(KEY, photos)
    set({ photos })
  }
  return {
    ...load(),
    pick: async (recipeId) => {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: 20,
        quality: 0.9,
      })
      if (result.canceled) return 0
      const folder = dir()
      if (!folder.exists) folder.create({ intermediates: true })
      const added: TaggedPhoto[] = []
      for (const asset of result.assets) {
        const id = newId()
        const ext = /\.(png|jpe?g|heic|webp)$/i.exec(asset.uri)?.[1]?.toLowerCase() ?? 'jpg'
        const file = `${id}.${ext}`
        new File(asset.uri).copy(new File(folder, file))
        added.push({
          id,
          recipeId,
          file,
          width: asset.width,
          height: asset.height,
          addedAt: Date.now(),
        })
      }
      commit([...added, ...get().photos])
      return added.length
    },
    tagLibrary: (tags) => {
      const known = new Set(get().photos.flatMap((p) => (p.asset ? [p.asset.id] : [])))
      const now = Date.now()
      const added: TaggedPhoto[] = tags
        .filter((t) => !known.has(t.photo.assetId))
        .map((t, i) => ({
          id: newId(),
          recipeId: t.recipeId,
          asset: { id: t.photo.assetId, uri: t.photo.uri },
          width: t.photo.width,
          height: t.photo.height,
          addedAt: now - i,
        }))
      if (added.length > 0) commit([...added, ...get().photos])
      return added.length
    },
    remove: (id) => {
      const p = get().photos.find((x) => x.id === id)
      if (p !== undefined) deleteFile(p)
      commit(get().photos.filter((x) => x.id !== id))
    },
    removeRecipe: (recipeId) => {
      get()
        .photos.filter((x) => x.recipeId === recipeId)
        .forEach(deleteFile)
      commit(get().photos.filter((x) => x.recipeId !== recipeId))
    },
  }
})
