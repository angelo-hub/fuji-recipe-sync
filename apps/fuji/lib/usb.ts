import {
  type CameraStatus,
  FUJI_MODE_RAW_CONV_BACKUP,
  FujiProp,
  getProp,
  hex16,
  type PtpTransact,
  readSlots,
  readU16,
  type Recipe,
  restoreSlot,
  type Slot,
  type SlotBackup,
  SLOTS,
  type SlotContent,
  writeSlot,
} from '@fuji-sync/recipes'
import { type CameraState, getCameraUsb } from 'react-native-fuji-link'
import { create, type StoreApi, type UseBoundStore } from 'zustand'

import { haptic } from './haptics'
import { readJson, writeJson } from './storage'

// The camera on this phone's own USB-C port, with no remote in between. The
// counterpart of lib/link.ts: it reads and writes C1–C3 through the shared PTP
// code in @fuji-sync/recipes, keeps an undo backup per slot like the remote
// does, and keeps a log of every transaction for the diagnostics screen.

export interface UsbStore {
  state: CameraState
  model: string
  /** USB mode the camera reported; slots need FUJI_MODE_RAW_CONV_BACKUP. */
  mode: number | null
  connecting: boolean
  slots: SlotContent[] | null
  slotsLoading: boolean
  error: string | null
  /** What each slot of the connected camera held before the last write from this phone. */
  backups: Partial<Record<Slot, SlotBackup>>
  log: string[]
  connect: () => Promise<boolean>
  disconnect: () => void
  refreshSlots: () => Promise<void>
  writeSlot: (
    slot: Slot,
    recipe: Recipe,
    onProgress?: (step: string) => void,
  ) => Promise<Recipe | null>
  undoSlot: (slot: Slot) => Promise<Recipe | null>
  clearLog: () => void
}

// Backups per camera model, so one camera's undo never reaches another.
const BACKUPS_KEY = 'usb:v2:backups'
type BackupStore = Record<string, Partial<Record<Slot, SlotBackup>>>
const OPEN_TIMEOUT_MS = 10_000

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function bytes(data: ArrayBuffer): string {
  const all = new Uint8Array(data)
  const head = Array.from(all.subarray(0, 24), (b) => b.toString(16).padStart(2, '0')).join(' ')
  return all.length > 24 ? `${head} … (${all.length} bytes)` : head || '(none)'
}

/** The USB camera in the shape the remote reports its camera, so screens can show either. */
export function usbCameraStatus(
  s: Pick<UsbStore, 'state' | 'model' | 'mode' | 'error'>,
): CameraStatus | null {
  switch (s.state) {
    case 'ready':
      return s.mode !== null && s.mode !== FUJI_MODE_RAW_CONV_BACKUP
        ? { state: 'wrong-mode', model: s.model }
        : { state: 'ready', model: s.model }
    case 'opening':
      return { state: 'opening' }
    default:
      return null
  }
}

function createStore(): UseBoundStore<StoreApi<UsbStore>> {
  return create<UsbStore>((set, get) => {
    const usb = getCameraUsb()

    const note = (line: string): void => {
      const stamp = new Date().toISOString().slice(11, 23)
      set((s) => ({ log: [...s.log.slice(-299), `${stamp} ${line}`] }))
    }

    // One transaction sequence at a time: a slot read selects slots, so a
    // write must not interleave with it.
    let queue: Promise<unknown> = Promise.resolve()
    const exclusive = <T>(run: () => Promise<T>): Promise<T> => {
      const next = queue.then(run, run)
      queue = next.catch(() => {})
      return next
    }

    const transact: PtpTransact = async (op, params, dataOut, timeoutMs) => {
      note(
        `-> ${hex16(op)} [${params.map(hex16).join(', ')}]${dataOut ? ` out ${bytes(dataOut)}` : ''}`,
      )
      try {
        const r = await usb.transact(op, params, dataOut, timeoutMs)
        note(`<- ${hex16(r.code)} data ${bytes(r.data)}`)
        return r
      } catch (e) {
        note(`<- failed: ${message(e)}`)
        throw e
      }
    }

    // Bumped when a connection ends, so results from it that land later are dropped.
    let generation = 0
    // Slots whose last write failed after their backup was taken: the backup is
    // the slot as it was before the first attempt, and a retry must keep it.
    const failed = new Set<Slot>()

    usb.setListener((state) => {
      const was = get().state
      note(`state ${state}`)
      set({ state, model: usb.model })
      if (was === 'ready' && state !== 'ready') {
        generation += 1
        failed.clear()
        set({ slots: null, mode: null, backups: {} })
        haptic('warn')
      }
    })

    const saveBackup = (slot: Slot, backup: SlotBackup | undefined): void => {
      const model = get().model || 'camera'
      const all = readJson<BackupStore>(BACKUPS_KEY) ?? {}
      const mine = { ...all[model] }
      if (backup === undefined) delete mine[slot]
      else mine[slot] = backup
      writeJson(BACKUPS_KEY, { ...all, [model]: mine })
      set({ backups: mine })
    }

    const setSlot = (content: SlotContent): void =>
      set((s) => ({
        slots: (s.slots ?? []).map((c) => (c.slot === content.slot ? content : c)),
      }))

    const unknownAfterFailure = (slot: Slot): void =>
      setSlot({ slot, recipe: null, error: 'Unknown after a failed write. Read the slots again.' })

    return {
      state: usb.state,
      model: usb.model,
      mode: null,
      connecting: false,
      slots: null,
      slotsLoading: false,
      error: null,
      backups: {},
      log: [],

      connect: async () => {
        if (get().connecting) return false
        set({ connecting: true, error: null })
        note('open')
        try {
          const model = await usb.open(OPEN_TIMEOUT_MS)
          note(`opened ${model}`)
          const mode = await exclusive(async () => readU16(await getProp(transact, FujiProp.Mode)))
          set({
            model,
            mode,
            state: usb.state,
            backups: readJson<BackupStore>(BACKUPS_KEY)?.[model || 'camera'] ?? {},
          })
          if (mode !== FUJI_MODE_RAW_CONV_BACKUP) {
            set({
              error:
                'Set the camera to Connection Setting › PC Connection Mode › USB RAW CONV./BACKUP RESTORE',
            })
            return true
          }
          haptic('success')
          void get().refreshSlots()
          return true
        } catch (e) {
          note(`error: ${message(e)}`)
          set({ error: message(e) })
          return false
        } finally {
          set({ connecting: false })
        }
      },

      disconnect: () => {
        note('disconnect')
        generation += 1
        failed.clear()
        usb.close()
        set({ slots: null, mode: null, error: null, backups: {} })
      },

      refreshSlots: async () => {
        if (get().state !== 'ready' || get().mode !== FUJI_MODE_RAW_CONV_BACKUP) return
        const mine = generation
        set({ slotsLoading: true })
        try {
          const read: SlotContent[] = []
          await exclusive(() =>
            readSlots(transact, SLOTS, (c) => {
              read.push(c)
              if (generation === mine) set({ slots: [...read] })
            }),
          )
        } catch (e) {
          if (generation === mine) set({ error: `Could not read C1–C3: ${message(e)}` })
        } finally {
          set({ slotsLoading: false })
        }
      },

      writeSlot: async (slot, recipe, onProgress) => {
        const mine = generation
        note(`write C${slot} <- ${recipe.name}`)
        let backedUp = false
        try {
          const result = await exclusive(() =>
            writeSlot(transact, slot, recipe, onProgress, (backup) => {
              backedUp = true
              // Saved before anything is written, so a failed write can still be undone.
              if (generation === mine && backup.recipe !== null && !failed.has(slot))
                saveBackup(slot, backup)
            }),
          )
          if (generation === mine) {
            failed.delete(slot)
            setSlot({ slot, recipe: result.written })
          }
          return result.written
        } catch (e) {
          if (generation === mine) {
            if (backedUp) failed.add(slot)
            unknownAfterFailure(slot)
          }
          throw e
        }
      },

      undoSlot: async (slot) => {
        const backup = get().backups[slot]
        if (!backup) throw new Error(`Nothing to undo on C${slot}`)
        const mine = generation
        note(`undo C${slot} <- ${backup.raw.name}`)
        try {
          const result = await exclusive(() => restoreSlot(transact, slot, backup))
          if (generation === mine) {
            failed.delete(slot)
            saveBackup(slot, undefined)
            setSlot({ slot, recipe: result.written })
          }
          return result.written
        } catch (e) {
          if (generation === mine) unknownAfterFailure(slot)
          throw e
        }
      },

      clearLog: () => set({ log: [] }),
    }
  })
}

// Kept on globalThis so Fast Refresh doesn't make a second store (and a second
// native listener) while a camera is open.
const g = globalThis as { __usbCamera?: UseBoundStore<StoreApi<UsbStore>> }
export const useUsb = (g.__usbCamera ??= createStore())
