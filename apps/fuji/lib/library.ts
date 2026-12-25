import {
  LIBRARY_MAX,
  STARTER_RECIPES,
  cameraById,
  cameraFromTitle,
  commitVersion,
  sourceFamily,
  type CameraProfile,
  type Family,
  forkName,
  normalize,
  uniqueName,
  type ForkOrigin,
  type Recipe,
  type RecipeVersion,
  type VersionAuthor,
} from '@fuji-sync/recipes'
import { create } from 'zustand'

import { readJson, writeJson } from './storage'
import { keepIds, newId } from './sync'
import { usePhotos } from '@/lib/photos'

// The recipe library on the phone, the list the remote mirrors. Persisted to
// MMKV on every change; seeded with the firmware's starter recipes on first run.
// Each recipe keeps its own history (every save is a version) and, for a fork,
// the recipe it was forked from. Neither goes to the remote: it gets the recipes.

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
  /** Saved versions, oldest first; missing until the recipe is first edited. */
  versions?: RecipeVersion[]
  forkedFrom?: ForkOrigin
  /** Camera id the assistant adapted it for, so it isn't adapted twice. */
  adaptedFor?: string
}

/** How a save came about, for the recipe's history. */
export interface SaveMeta {
  author?: VersionAuthor
  note?: string
  /**
   * The camera id the saved recipe is adapted for; null clears it. Left out, a
   * save keeps the recipe's current marker (an edit of an adapted recipe still fits).
   */
  adaptedFor?: string | null
}

/**
 * The generation a recipe was written for, from its source page; undefined
 * once it has been adapted for `camera`, or when the page doesn't say.
 */
export function sourceOf(item: LibraryItem, camera: CameraProfile): Family | 'older' | undefined {
  // Once adapted, the settings are for that camera's generation, whatever the page said.
  if (item.adaptedFor !== undefined) {
    const family = cameraById(item.adaptedFor)?.family
    return family === camera.family ? undefined : family
  }
  if (item.origin === undefined) return undefined
  return sourceFamily(cameraFromTitle(item.origin.title) ?? item.origin.title)
}

/** The marker a save leaves: the one given (null clears), else the current one. */
function markerAfter(current: string | undefined, meta: SaveMeta | undefined): string | undefined {
  if (meta?.adaptedFor === undefined) return current
  return meta.adaptedFor ?? undefined
}

const withMarker = <T extends object>(
  o: T,
  marker: string | undefined,
): T & { adaptedFor?: string } => (marker !== undefined ? { ...o, adaptedFor: marker } : o)

const KEY = 'library:v1'

interface LibraryState {
  items: LibraryItem[]
  get: (id: string) => LibraryItem | undefined
  /** Adds a recipe and returns its id, or null when the library is full. */
  add: (recipe: Recipe, origin?: RecipeOrigin) => string | null
  /** The library item imported from this page, if any. */
  findByUrl: (url: string) => LibraryItem | undefined
  /** Saves a new version of a recipe. */
  update: (id: string, recipe: Recipe, meta?: SaveMeta) => void
  /** Makes the given version the current one again (as a new version). */
  restore: (id: string, versionId: string) => void
  /**
   * Copies a recipe into a new library entry, optionally with changes, right after
   * the original. Returns the new id, or null when the library is full.
   */
  fork: (
    id: string,
    recipe?: Recipe,
    meta?: SaveMeta & {
      /** The version the fork copies; the newest when forking the current recipe. */
      versionId?: string
    },
  ) => string | null
  /**
   * Adds a recipe the assistant wrote, with its first version and, when it
   * started from one of yours, where it came from. Null when the library is full.
   */
  create: (recipe: Recipe, meta: SaveMeta & { from?: ForkOrigin }) => string | null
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

/** The item after a save: new recipe, new version, and the marker the save leaves. */
function saved(i: LibraryItem, recipe: Recipe, meta: SaveMeta | undefined): LibraryItem {
  const marker = markerAfter(i.adaptedFor, meta)
  const { adaptedFor: _old, ...rest } = i
  return withMarker(
    {
      ...rest,
      recipe: normalize(recipe),
      versions: commitVersion(
        i.versions ?? [],
        recipe,
        {
          id: newId(),
          at: Date.now(),
          author: meta?.author ?? 'you',
          note: meta?.note,
          ...(marker !== undefined ? { adaptedFor: marker } : {}),
        },
        i.recipe,
      ),
    },
    marker,
  )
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
    update: (id, recipe, meta) =>
      commit(get().items.map((i) => (i.id === id ? saved(i, recipe, meta) : i))),
    restore: (id, versionId) => {
      const item = get().get(id)
      const version = item?.versions?.find((v) => v.id === versionId)
      if (item === undefined || version === undefined) return
      const when = new Date(version.at).toLocaleString()
      // The version's own marker comes back with it: restoring the original
      // of an adapted recipe makes it un-adapted again.
      get().update(id, version.recipe, {
        author: 'restore',
        note: `Restored the version from ${when}`,
        adaptedFor: version.adaptedFor ?? null,
      })
    },
    fork: (id, recipe, meta) => {
      const items = get().items
      const from = items.findIndex((i) => i.id === id)
      const source = items[from]
      if (source === undefined || items.length >= LIBRARY_MAX) return null
      const base = normalize(recipe ?? source.recipe)
      const taken = items.map((i) => i.recipe.name)
      // A name the caller chose (the assistant's) is kept only if the camera
      // would show it distinctly; otherwise it gets a number like any fork.
      const name =
        recipe !== undefined && recipe.name !== source.recipe.name
          ? uniqueName(recipe.name, taken)
          : forkName(source.recipe.name, taken)
      const latest = source.versions?.[source.versions.length - 1]?.id
      const versionId = meta?.versionId ?? latest
      // A fork of an older version takes that version's marker, not the current one.
      const picked =
        meta?.versionId !== undefined && meta.versionId !== latest
          ? source.versions?.find((v) => v.id === meta.versionId)
          : undefined
      const marker = markerAfter(picked !== undefined ? picked.adaptedFor : source.adaptedFor, meta)
      const forked = { ...base, name }
      const newIdValue = newId()
      const at = Date.now()
      const item: LibraryItem = withMarker(
        {
          id: newIdValue,
          recipe: forked,
          ...(source.origin ? { origin: source.origin } : {}),
          forkedFrom: {
            id: source.id,
            name: source.recipe.name,
            ...(versionId !== undefined ? { versionId } : {}),
          },
          versions: commitVersion([], forked, {
            id: newId(),
            at,
            author: meta?.author ?? 'fork',
            note: meta?.note ?? `Forked from ${source.recipe.name}`,
            ...(marker !== undefined ? { adaptedFor: marker } : {}),
          }),
        },
        marker,
      )
      const next = [...items]
      next.splice(from + 1, 0, item)
      commit(next)
      return newIdValue
    },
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
    create: (recipe, meta) => {
      const items = get().items
      if (items.length >= LIBRARY_MAX) return null
      const id = newId()
      const item: LibraryItem = {
        id,
        recipe: normalize(recipe),
        ...(meta.from !== undefined ? { forkedFrom: meta.from } : {}),
        versions: commitVersion([], recipe, {
          id: newId(),
          at: Date.now(),
          author: meta.author ?? 'assistant',
          note: meta.note,
        }),
      }
      commit([...items, item])
      return id
    },
    replace: (recipes) => commit(keepIds(get().items, recipes.slice(0, LIBRARY_MAX))),
  }
})

/** The recipes in library order, as the remote receives them. */
export function libraryRecipes(): Recipe[] {
  return useLibrary.getState().items.map((i) => i.recipe)
}
