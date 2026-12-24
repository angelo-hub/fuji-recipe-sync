import { cameraById, cameraByModel, DEFAULT_CAMERA, type CameraProfile } from '@fuji-sync/recipes'
import { create } from 'zustand'

import { storage } from '@/lib/storage'

// The camera recipes are checked against. Chosen in Settings; when the remote
// reports a camera the app knows, that one is picked automatically.

const KEY = 'camera:id'

interface CameraStore {
  camera: CameraProfile
  /** True when the choice came from the camera on the remote, not the picker. */
  detected: boolean
  choose: (id: string) => void
  detect: (model: string | undefined) => void
}

export const useCamera = create<CameraStore>((set, get) => ({
  camera: cameraById(storage.getString(KEY)) ?? DEFAULT_CAMERA,
  detected: false,
  choose: (id) => {
    const camera = cameraById(id)
    if (camera === undefined) return
    storage.set(KEY, id)
    set({ camera, detected: false })
  },
  detect: (model) => {
    const camera = cameraByModel(model)
    if (camera === undefined || camera.id === get().camera.id) return
    storage.set(KEY, camera.id)
    set({ camera, detected: true })
  },
}))
