import { create } from 'zustand'

import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { usePhotos } from '@/lib/photos'
import { ScanDenied, scanLibrary, type ScannedPhoto, type ScanResult } from '@/lib/scan'
import { showToast } from '@/lib/toast'

// The Match photos scan, owned by a store rather than the screen: it keeps
// running when you leave the screen, the home row shows its progress, and its
// results and your selection wait until you tag them or scan again. Cancel stops
// it after the photo being read and keeps what was found.

export type ScanPhase = 'idle' | 'scanning' | 'done' | 'denied'

interface MatchScanState {
  phase: ScanPhase
  days: number
  scanned: number
  total: number
  /** Matches so far: grows while scanning, final when done. */
  matched: ScannedPhoto[]
  /** Set once the scan ends (finished or cancelled). */
  result: ScanResult | null
  /** Asset ids ticked to be tagged. */
  selected: Set<string>
  setDays: (days: number) => void
  start: () => Promise<void>
  cancel: () => void
  toggle: (assetId: string) => void
  /** Tags the ticked photos; returns how many were added. */
  tag: () => number
  reset: () => void
}

let signal: { cancelled: boolean } | null = null

const taggedAssets = (): Set<string> =>
  new Set(usePhotos.getState().photos.flatMap((p) => (p.asset ? [p.asset.id] : [])))

export const useMatchScan = create<MatchScanState>((set, get) => ({
  phase: 'idle',
  days: 7,
  scanned: 0,
  total: 0,
  matched: [],
  result: null,
  selected: new Set(),
  setDays: (days) => set({ days }),
  start: async () => {
    if (get().phase === 'scanning') return
    const mine = { cancelled: false }
    signal = mine
    const already = taggedAssets()
    set({ phase: 'scanning', scanned: 0, total: 0, matched: [], result: null, selected: new Set() })
    try {
      const result = await scanLibrary(useLibrary.getState().items, {
        days: get().days,
        signal: mine,
        onProgress: (scanned, total) => set({ scanned, total }),
        onMatch: (found) =>
          set((s) => {
            // Exact matches not yet tagged start ticked.
            const selected = new Set(s.selected)
            if (found.candidates[0]!.match.kind === 'exact' && !already.has(found.photo.assetId))
              selected.add(found.photo.assetId)
            return { matched: [...s.matched, found], selected }
          }),
      })
      if (signal !== mine) return // a newer scan took over
      set({ phase: 'done', result, matched: result.matched })
      haptic(result.cancelled ? 'select' : 'success')
    } catch (e) {
      if (signal !== mine) return
      if (e instanceof ScanDenied) set({ phase: 'denied' })
      else {
        set({ phase: 'idle' })
        showToast(`Scan failed: ${e instanceof Error ? e.message : String(e)}`, 'error')
      }
    }
  },
  cancel: () => {
    if (signal !== null) signal.cancelled = true
  },
  toggle: (assetId) =>
    set((s) => {
      const selected = new Set(s.selected)
      if (selected.has(assetId)) selected.delete(assetId)
      else selected.add(assetId)
      return { selected }
    }),
  tag: () => {
    const { matched, selected } = get()
    const n = usePhotos
      .getState()
      .tagLibrary(
        matched
          .filter((s) => selected.has(s.photo.assetId))
          .map((s) => ({ recipeId: s.candidates[0]!.item.id, photo: s.photo })),
      )
    set({ selected: new Set() })
    return n
  },
  reset: () => {
    if (signal !== null) signal.cancelled = true
    signal = null
    set({ phase: 'idle', scanned: 0, total: 0, matched: [], result: null, selected: new Set() })
  },
}))
