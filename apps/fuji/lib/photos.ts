import { Directory, File, Paths } from 'expo-file-system'
import * as ImagePicker from 'expo-image-picker'
import { create } from 'zustand'

import { readJson, writeJson } from '@/lib/storage'
import { newId } from '@/lib/sync'

// Photos tagged with a recipe. Picking uses the system photo picker, which needs
// no library permission; each pick is copied into the app's documents folder so
// it stays even if the original is deleted from Photos.

export interface TaggedPhoto {
  id: string
  recipeId: string
  /** File name inside the app's photos folder. */
  file: string
  width: number
  height: number
  addedAt: number
}

const KEY = 'photos'
const dir = (): Directory => new Directory(Paths.document, 'photos')

export function photoUri(p: TaggedPhoto): string {
  return new File(dir(), p.file).uri
}

interface PhotoStore {
  photos: TaggedPhoto[]
  /** Opens the picker and tags what the user chose; returns how many were added. */
  pick: (recipeId: string) => Promise<number>
  remove: (id: string) => void
  /** Drops a recipe's photos, files included (the recipe was deleted). */
  removeRecipe: (recipeId: string) => void
}

function deleteFile(p: TaggedPhoto): void {
  try {
    const f = new File(dir(), p.file)
    if (f.exists) f.delete()
  } catch {
    // Already gone; the entry is removed either way.
  }
}

export const usePhotos = create<PhotoStore>((set, get) => {
  const commit = (photos: TaggedPhoto[]): void => {
    writeJson(KEY, photos)
    set({ photos })
  }
  return {
    photos: readJson<TaggedPhoto[]>(KEY) ?? [],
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
