import { LIBRARY_MAX, STARTER_RECIPES, normalize, type Recipe } from '@fuji-sync/recipes'
import { create } from 'zustand'

import { readJson, writeJson } from './storage'
import { keepIds, newId } from './sync'
import { usePhotos } from '@/lib/photos'

// The recipe library on the phone, the list the remote mirrors. Persisted to
// MMKV on every change; seeded with the firmware's starter recipes on first run.

/** Where an imported recipe came from; shown with a link back on the recipe screen. */
export interface RecipeOrigin {
  url: string
  title: string
  site: string
  author?: string
}

export interface LibraryItem {
  id: string
  recipe: Recipe
  origin?: RecipeOrigin
}

const KEY = 'library:v1'

interface LibraryState {
  items: LibraryItem[]
  get: (id: string) => LibraryItem | undefined
  /** Adds a recipe and returns its id, or null when the library is full. */
  add: (recipe: Recipe, origin?: RecipeOrigin) => string | null
  /** The library item imported from this page, if any. */
  findByUrl: (url: string) => LibraryItem | undefined
  update: (id: string, recipe: Recipe) => void
  remove: (id: string) => void
  move: (id: string, delta: -1 | 1) => void
  /** Replaces the whole list (import, or pulling the remote's copy). */
  replace: (recipes: Recipe[]) => void
}

function load(): LibraryItem[] {
  const stored = readJson<LibraryItem[]>(KEY)
  if (Array.isArray(stored)) return stored
  // Saved straight away so the ids stay stable: photos are tagged by id.
  const seeded = STARTER_RECIPES.map((recipe) => ({ id: newId(), recipe }))
  writeJson(KEY, seeded)
  return seeded
}

export const useLibrary = create<LibraryState>((set, get) => {
  const commit = (items: LibraryItem[]): void => {
    writeJson(KEY, items)
    set({ items })
  }
  return {
    items: load(),
    get: (id) => get().items.find((i) => i.id === id),
    add: (recipe, origin) => {
      if (get().items.length >= LIBRARY_MAX) return null
      const id = newId()
      commit([...get().items, { id, recipe: normalize(recipe), ...(origin ? { origin } : {}) }])
      return id
    },
    findByUrl: (url) => get().items.find((i) => i.origin?.url === url),
    update: (id, recipe) =>
      commit(get().items.map((i) => (i.id === id ? { ...i, recipe: normalize(recipe) } : i))),
    remove: (id) => {
      commit(get().items.filter((i) => i.id !== id))
      usePhotos.getState().removeRecipe(id)
    },
    move: (id, delta) => {
      const items = [...get().items]
      const from = items.findIndex((i) => i.id === id)
      const to = from + delta
      if (from < 0 || to < 0 || to >= items.length) return
      const [item] = items.splice(from, 1)
      items.splice(to, 0, item!)
      commit(items)
    },
    replace: (recipes) => commit(keepIds(get().items, recipes.slice(0, LIBRARY_MAX))),
  }
})

/** The recipes in library order, as the remote receives them. */
export function libraryRecipes(): Recipe[] {
  return useLibrary.getState().items.map((i) => i.recipe)
}
