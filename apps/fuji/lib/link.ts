import {
  LinkClient,
  type CameraStatus,
  type FirmwareRelease,
  type Hello,
  type Recipe,
  type Slot,
  type SlotContent,
} from '@fuji-sync/recipes'
import { getFujiLink, type LinkState, type RemoteDevice } from 'react-native-fuji-link'
import { AppState } from 'react-native'
import { create } from 'zustand'

import { APP_VERSION } from './appInfo'
import { downloadFirmware } from './firmware'
import { haptic } from './haptics'
import { libraryRecipes, useLibrary } from './library'
import { ensureBluetoothPermission } from './permissions'
import { readJson, storage, writeJson } from './storage'
import { libraryHash, syncStatus, type SyncMark, type SyncStatus } from './sync'
import { showToast } from './toast'

// The connection to the ESP32 remote. One store drives every screen: the native
// link (react-native-fuji-link) below, the protocol client (@fuji-sync/recipes)
// on top, and what the remote last told us (camera, slots, library revision).
//
// The remembered remote reconnects on its own: at launch, when the app returns
// to the foreground, and a few seconds after the link drops, until the user
// taps Disconnect or Forget.

export interface RememberedRemote {
  id: string
  name: string
}

interface LinkStore {
  linkState: LinkState
  /** Remotes seen while scanning, by id. */
  found: Record<string, RemoteDevice>
  remote: RememberedRemote | null
  hello: Hello | null
  camera: CameraStatus | null
  slots: SlotContent[] | null
  slotsLoading: boolean
  /** Revision of the remote's library, from hello or a library event. */
  remoteRev: number | null
  syncMark: SyncMark | undefined
  /** Last connection error, shown on the home screen. */
  error: string | null
  busy: 'push' | 'pull' | null
  /** A firmware update in progress: downloading, then bytes sent of total. */
  firmware: { step: 'download' | 'send'; sent: number; total: number } | null

  start: () => void
  scan: () => Promise<void>
  stopScan: () => void
  connect: (device: RemoteDevice | RememberedRemote) => Promise<boolean>
  disconnect: () => void
  forget: () => void
  refreshSlots: () => Promise<void>
  push: () => Promise<boolean>
  pull: () => Promise<boolean>
  writeSlot: (
    slot: Slot,
    recipe: Recipe,
    onProgress?: (step: string) => void,
  ) => Promise<Recipe | null>
  undoSlot: (slot: Slot) => Promise<Recipe | null>
  /** Downloads `release` and sends it to the remote, which restarts into it. */
  updateFirmware: (release: FirmwareRelease) => Promise<boolean>
}

const KEYS = {
  remote: 'link:v1:remote',
  autoConnect: 'link:v1:autoConnect',
  syncMark: 'link:v1:syncMark',
}

const CONNECT_TIMEOUT_MS = 12_000
const RECONNECT_DELAY_MS = 4_000

let client: LinkClient | null = null
let started = false
let reconnectTimer: ReturnType<typeof setTimeout> | null = null

function autoConnect(): boolean {
  return storage.getBoolean(KEYS.autoConnect) ?? true
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

const link = (): ReturnType<typeof getFujiLink> => getFujiLink()
const onLine = (line: string): void => client?.receive(line)

export const useLink = create<LinkStore>((set, get) => {
  const scheduleReconnect = (): void => {
    if (reconnectTimer !== null) clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      const { remote, linkState } = get()
      if (
        remote !== null &&
        autoConnect() &&
        linkState === 'idle' &&
        AppState.currentState === 'active'
      )
        void get().connect(remote)
    }, RECONNECT_DELAY_MS)
  }

  const onState = (linkState: LinkState): void => {
    const was = get().linkState
    set({ linkState })
    if (was === 'connected' && linkState !== 'connected') {
      client?.close('the remote disconnected')
      client = null
      set({ hello: null, camera: null, slots: null })
      haptic('warn')
      scheduleReconnect()
    }
    if (linkState === 'idle' && was !== 'idle' && was !== 'connected') scheduleReconnect()
  }

  const greet = async (): Promise<void> => {
    if (client === null) return
    const hello = await client.hello(APP_VERSION)
    set({ hello, camera: hello.camera, remoteRev: hello.library.rev, error: null })
    if (hello.camera.state === 'ready') void get().refreshSlots()
  }

  return {
    linkState: 'idle',
    found: {},
    remote: readJson<RememberedRemote>(KEYS.remote) ?? null,
    hello: null,
    camera: null,
    slots: null,
    slotsLoading: false,
    remoteRev: null,
    syncMark: readJson<SyncMark>(KEYS.syncMark),
    error: null,
    busy: null,
    firmware: null,

    start: () => {
      if (started) return
      started = true
      void (async () => {
        // Android asks for the runtime permissions here; iOS shows its own prompt
        // when the native link is created.
        await ensureBluetoothPermission()
        link().setListener(onState, onLine)
        set({ linkState: link().state })
        const { remote } = get()
        if (remote !== null && autoConnect()) void get().connect(remote)
      })()
      AppState.addEventListener('change', (s) => {
        if (s !== 'active') return
        const { remote, linkState } = get()
        if (remote !== null && autoConnect() && linkState === 'idle') void get().connect(remote)
      })
    },

    scan: async () => {
      if (!(await ensureBluetoothPermission())) {
        set({ linkState: link().state })
        return
      }
      set({ found: {} })
      link().startScan((device) => {
        set((s) => ({ found: { ...s.found, [device.id]: device } }))
      })
    },

    stopScan: () => link().stopScan(),

    connect: async (device) => {
      if (reconnectTimer !== null) clearTimeout(reconnectTimer)
      set({ error: null })
      try {
        await link().connect(device.id, CONNECT_TIMEOUT_MS)
      } catch (e) {
        set({ error: message(e) })
        return false
      }
      const remote = { id: device.id, name: device.name }
      writeJson(KEYS.remote, remote)
      storage.set(KEYS.autoConnect, true)
      client?.close()
      client = new LinkClient(
        (line) => link().send(line),
        (event) => {
          if (event.event === 'camera') {
            set({ camera: event.camera })
            if (event.camera.state === 'ready') void get().refreshSlots()
            else set({ slots: null })
          } else {
            set({ remoteRev: event.rev })
          }
        },
      )
      set({ remote })
      try {
        await greet()
      } catch (e) {
        set({ error: `connected, but the remote did not answer: ${message(e)}` })
      }
      haptic('success')
      return true
    },

    disconnect: () => {
      storage.set(KEYS.autoConnect, false)
      if (reconnectTimer !== null) clearTimeout(reconnectTimer)
      link().disconnect()
    },

    forget: () => {
      get().disconnect()
      storage.remove(KEYS.remote)
      storage.remove(KEYS.syncMark)
      set({ remote: null, syncMark: undefined, remoteRev: null })
    },

    refreshSlots: async () => {
      if (client === null) return
      set({ slotsLoading: true })
      try {
        set({ slots: await client.readSlots() })
      } catch (e) {
        showToast(`Could not read C1–C3: ${message(e)}`, 'error')
      } finally {
        set({ slotsLoading: false })
      }
    },

    push: async () => {
      const { remote } = get()
      if (client === null || remote === null) return false
      set({ busy: 'push' })
      try {
        const recipes = libraryRecipes()
        const { rev } = await client.putLibrary(recipes)
        const syncMark = { remoteId: remote.id, rev, hash: libraryHash(recipes) }
        writeJson(KEYS.syncMark, syncMark)
        set({ syncMark, remoteRev: rev })
        haptic('success')
        showToast(`Sent ${recipes.length} recipes to the remote`, 'success')
        return true
      } catch (e) {
        haptic('error')
        showToast(`Sync failed: ${message(e)}`, 'error')
        return false
      } finally {
        set({ busy: null })
      }
    },

    pull: async () => {
      const { remote } = get()
      if (client === null || remote === null) return false
      set({ busy: 'pull' })
      try {
        const { recipes, rev } = await client.getLibrary()
        useLibrary.getState().replace(recipes)
        const syncMark = { remoteId: remote.id, rev, hash: libraryHash(libraryRecipes()) }
        writeJson(KEYS.syncMark, syncMark)
        set({ syncMark, remoteRev: rev })
        showToast(`Copied ${recipes.length} recipes from the remote`, 'success')
        return true
      } catch (e) {
        showToast(`Could not read the remote's library: ${message(e)}`, 'error')
        return false
      } finally {
        set({ busy: null })
      }
    },

    writeSlot: async (slot, recipe, onProgress) => {
      if (client === null) throw new Error('not connected to the remote')
      const back = await client.writeSlot(slot, recipe, onProgress)
      void get().refreshSlots()
      return back
    },

    undoSlot: async (slot) => {
      if (client === null) throw new Error('not connected to the remote')
      const back = await client.undoSlot(slot)
      void get().refreshSlots()
      return back
    },

    updateFirmware: async (release) => {
      const c = client
      if (c === null || get().firmware !== null) return false
      set({ firmware: { step: 'download', sent: 0, total: release.size } })
      try {
        const image = await downloadFirmware(release)
        // The link may have dropped (or reconnected with a new client) meanwhile.
        if (client !== c) throw new Error('the remote disconnected')
        await c.updateFirmware(image, release.sha256, (sent, total) =>
          set({ firmware: { step: 'send', sent, total } }),
        )
        // The remote restarts now; the link drops and reconnects on its own.
        haptic('success')
        showToast(`Firmware ${release.version} sent. The remote is restarting.`, 'success')
        return true
      } catch (e) {
        haptic('error')
        showToast(`Firmware update failed: ${message(e)}`, 'error')
        return false
      } finally {
        set({ firmware: null })
      }
    },
  }
})

/** The library's sync state against the connected remote; null when not connected. */
export function useSyncStatus(): SyncStatus | null {
  const remote = useLink((s) => s.remote)
  const connected = useLink((s) => s.linkState === 'connected' && s.hello !== null)
  const remoteRev = useLink((s) => s.remoteRev)
  const mark = useLink((s) => s.syncMark)
  const items = useLibrary((s) => s.items)
  if (!connected || remote === null || remoteRev === null) return null
  return syncStatus(mark, remote.id, remoteRev, libraryHash(items.map((i) => i.recipe)))
}
