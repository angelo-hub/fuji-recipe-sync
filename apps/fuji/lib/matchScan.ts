import { compareShot, groupLooks, matchShot, uniqueName, type Look } from '@fuji-sync/recipes'
import { create, type StoreApi, type UseBoundStore } from 'zustand'

import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { usePhotos } from '@/lib/photos'
import { sweepPreviews } from '@/lib/previews'
import { ScanDenied, scanLibrary, type ScannedPhoto, type ScanResult } from '@/lib/scan'
import { showToast } from '@/lib/toast'

// The Match photos scan, owned by a store rather than the screen: it keeps
// running when you leave the screen, the home row shows its progress, and its
// results and your selection wait until you tag them or scan again. Cancel stops
// it after the photo being read and keeps what was found. Looks that match no
// recipe can be saved as one, which moves their photos into the matches.
//
// On Android, RAW-only shots are shown through JPEG previews the scan saves
// (lib/previews.ts). Previews that neither the results nor a tag show are
// swept when the scan ends, after tagging, on reset, when a tag goes and at
// launch.
//
// The store lives on globalThis so Fast Refresh, which re-runs this module,
// reattaches to a scan that is still running instead of starting a blank store
// next to it.

export type ScanPhase = 'idle' | 'scanning' | 'done' | 'denied'

interface MatchScanState {
  phase: ScanPhase
  days: number
  scanned: number
  total: number
  /** Matches so far: grows while scanning, final when done. */
  matched: ScannedPhoto[]
  /** Fuji photos that fit no recipe, grouped into looks on screen. */
  unmatched: ScannedPhoto[]
  /** Read every photo, not only Fujifilm file names. */
  allPhotos: boolean
  /** Set once the scan ends (finished or cancelled). */
  result: ScanResult | null
  /** Asset ids ticked to be tagged. */
  selected: Set<string>
  setDays: (days: number) => void
  setAllPhotos: (all: boolean) => void
  start: () => Promise<void>
  cancel: () => void
  toggle: (assetId: string) => void
  /** Ticks or unticks several photos at once (a whole group, or everything). */
  setSelected: (assetIds: string[], on: boolean) => void
  /**
   * Tags the ticked photos with the recipe they were reviewed under. A photo
   * whose recipe was deleted or edited since, so that it no longer matches the
   * way it was shown, isn't tagged: it is matched again and unticked for
   * another look. Returns how many were tagged and how many changed.
   */
  tag: () => { tagged: number; changed: number }
  /**
   * Adds a look to the library as a recipe; its photos become exact matches,
   * ticked. Returns the recipe's name, or null when the library is full.
   */
  saveLook: (look: Look<ScannedPhoto>) => string | null
  reset: () => void
}

interface Running {
  signal: { cancelled: boolean } | null
}
const g = globalThis as {
  __matchScan?: UseBoundStore<StoreApi<MatchScanState>>
  __matchScanRun?: Running
  __matchScanUnsub?: () => void
}
const run: Running = (g.__matchScanRun ??= { signal: null })

/** The scan's photos grouped by look; only the unmatched ones are passed in. */
export const looksOf = (photos: ScannedPhoto[]): Look<ScannedPhoto>[] =>
  groupLooks(photos, (p) => p.shot)

const taggedAssets = (): Set<string> =>
  new Set(usePhotos.getState().photos.flatMap((p) => (p.asset ? [p.asset.id] : [])))

/** Deletes the RAF previews that neither a tag nor these scan results show. */
const sweep = (s: Pick<MatchScanState, 'matched' | 'unmatched'>): void => {
  // Saved tags that couldn't be read still own their previews.
  if (!usePhotos.getState().tagsKnown) return
  sweepPreviews([
    ...usePhotos.getState().photos.flatMap((p) => (p.asset ? [p.asset.uri] : [])),
    ...s.matched.map((p) => p.photo.uri),
    ...s.unmatched.map((p) => p.photo.uri),
  ])
}

const createStore = (): UseBoundStore<StoreApi<MatchScanState>> =>
  create<MatchScanState>((set, get) => ({
    phase: 'idle',
    days: 7,
    scanned: 0,
    total: 0,
    matched: [],
    unmatched: [],
    allPhotos: false,
    result: null,
    selected: new Set(),
    setDays: (days) => set({ days }),
    setAllPhotos: (allPhotos) => set({ allPhotos }),
    start: async () => {
      if (get().phase === 'scanning') return
      const mine = { cancelled: false }
      run.signal = mine
      const already = taggedAssets()
      set({
        phase: 'scanning',
        scanned: 0,
        total: 0,
        matched: [],
        unmatched: [],
        result: null,
        selected: new Set(),
      })
      try {
        const result = await scanLibrary(useLibrary.getState().items, {
          days: get().days,
          allPhotos: get().allPhotos,
          signal: mine,
          onProgress: (scanned, total) => set({ scanned, total }),
          onPhoto: (scanned) =>
            set((s) => {
              // The scan compares against the library as it was when it started;
              // a look saved since then is checked here.
              const found =
                scanned.candidates.length > 0
                  ? scanned
                  : { ...scanned, candidates: matchShot(scanned.shot, useLibrary.getState().items) }
              if (found.candidates.length === 0) return { unmatched: [...s.unmatched, found] }
              // Exact matches not yet tagged start ticked.
              const selected = new Set(s.selected)
              if (found.candidates[0]!.match.kind === 'exact' && !already.has(found.photo.assetId))
                selected.add(found.photo.assetId)
              return { matched: [...s.matched, found], selected }
            }),
        })
        if (run.signal !== mine) return // a newer scan took over
        // matched and unmatched were built up photo by photo (and by saveLook), so they stay.
        set({ phase: 'done', result })
        haptic(result.cancelled ? 'select' : 'success')
      } catch (e) {
        if (run.signal !== mine) return
        if (e instanceof ScanDenied) set({ phase: 'denied' })
        else {
          set({ phase: 'idle' })
          showToast(`Scan failed: ${e instanceof Error ? e.message : String(e)}`, 'error')
        }
      }
      // Previews of an earlier scan's photos that this one didn't show again.
      sweep(get())
    },
    cancel: () => {
      if (run.signal !== null) run.signal.cancelled = true
    },
    toggle: (assetId) =>
      set((s) => {
        const selected = new Set(s.selected)
        if (selected.has(assetId)) selected.delete(assetId)
        else selected.add(assetId)
        return { selected }
      }),
    setSelected: (assetIds, on) =>
      set((s) => {
        const selected = new Set(s.selected)
        for (const id of assetIds) {
          if (on) selected.add(id)
          else selected.delete(id)
        }
        return { selected }
      }),
    tag: () => {
      const { matched, selected } = get()
      const items = useLibrary.getState().items
      const byId = new Map(items.map((i) => [i.id, i]))
      const sameMatch = (p: ScannedPhoto): boolean => {
        const reviewed = p.candidates[0]
        const item = reviewed && byId.get(reviewed.item.id)
        if (!item) return false
        const now = compareShot(p.shot, item.recipe)
        return (
          now !== null &&
          JSON.stringify(now.diffs.map((d) => [d.field, d.got])) ===
            JSON.stringify(reviewed.match.diffs.map((d) => [d.field, d.got]))
        )
      }
      const ticked = matched.filter((p) => selected.has(p.photo.assetId))
      const ok = ticked.filter(sameMatch)
      const changed = new Set(ticked.filter((p) => !ok.includes(p)).map((p) => p.photo.assetId))
      const tagged = usePhotos
        .getState()
        .tagLibrary(ok.map((p) => ({ recipeId: p.candidates[0]!.item.id, photo: p.photo })))
      if (changed.size === 0) {
        set({ selected: new Set() })
        sweep(get())
        return { tagged, changed: 0 }
      }
      // Show the changed photos as they match now, unticked.
      const rematched = matched.map((p) =>
        changed.has(p.photo.assetId) ? { ...p, candidates: matchShot(p.shot, items) } : p,
      )
      set((s) => ({
        matched: rematched.filter((p) => p.candidates.length > 0),
        unmatched: [...s.unmatched, ...rematched.filter((p) => p.candidates.length === 0)],
        selected: new Set(),
      }))
      sweep(get())
      return { tagged, changed: changed.size }
    },
    saveLook: (look) => {
      const library = useLibrary.getState()
      const name = uniqueName(
        look.recipe.name,
        library.items.map((i) => i.recipe.name),
      )
      const id = library.add({ ...look.recipe, name })
      if (id === null) return null
      const item = useLibrary.getState().get(id)!
      const moved = new Set(look.items.map((p) => p.photo.assetId))
      const already = taggedAssets()
      set((s) => {
        const selected = new Set(s.selected)
        const now = look.items.map((p) => {
          const candidates = matchShot(p.shot, [item])
          if (candidates[0]?.match.kind === 'exact' && !already.has(p.photo.assetId))
            selected.add(p.photo.assetId)
          return { ...p, candidates }
        })
        return {
          matched: [...s.matched, ...now.filter((p) => p.candidates.length > 0)],
          unmatched: s.unmatched.filter((p) => !moved.has(p.photo.assetId)),
          selected,
        }
      })
      return name
    },
    reset: () => {
      if (run.signal !== null) run.signal.cancelled = true
      run.signal = null
      set({
        phase: 'idle',
        scanned: 0,
        total: 0,
        matched: [],
        unmatched: [],
        result: null,
        selected: new Set(),
      })
      sweep(get())
    },
  }))

export const useMatchScan = (g.__matchScan ??= createStore())

// A tag removed, or a recipe deleted with its tags: its preview goes unless the
// scan still shows it. Re-subscribed (not added twice) when Fast Refresh re-runs this.
g.__matchScanUnsub?.()
g.__matchScanUnsub = usePhotos.subscribe((now, before) => {
  if (now.photos.length < before.photos.length) sweep(useMatchScan.getState())
})
// Previews left by earlier launches: the results they belonged to are gone.
sweep(useMatchScan.getState())
