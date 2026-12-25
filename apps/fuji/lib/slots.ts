import type { CameraStatus, Recipe, Slot, SlotContent } from '@fuji-sync/recipes'
import { useShallow } from 'zustand/react/shallow'

import { useLink } from './link'
import { usbCameraStatus, useUsb } from './usb'

// The camera's custom slots, through whichever way the camera is connected:
// this phone's USB-C port, or the ESP32 remote over Bluetooth. A camera on
// USB-C wins, because it is the one in your hand.

export type SlotSource = 'usb' | 'remote'

export interface SlotsView {
  source: SlotSource | null
  camera: CameraStatus | null
  slots: SlotContent[] | null
  slotsLoading: boolean
  /** True when C1–C3 can be read and written now. */
  ready: boolean
  /** True when undo has something to put back on this slot. */
  canUndo: (slot: Slot) => boolean
}

export function useSlots(): SlotsView {
  const usb = useUsb(
    useShallow((s) => ({
      state: s.state,
      model: s.model,
      mode: s.mode,
      error: s.error,
      slots: s.slots,
      slotsLoading: s.slotsLoading,
      backups: s.backups,
    })),
  )
  const link = useLink(
    useShallow((s) => ({
      connected: s.linkState === 'connected',
      camera: s.camera,
      slots: s.slots,
      slotsLoading: s.slotsLoading,
    })),
  )
  const usbCamera = usbCameraStatus(usb)
  if (usbCamera !== null) {
    return {
      source: 'usb',
      camera: usbCamera,
      slots: usb.slots,
      slotsLoading: usb.slotsLoading,
      ready: usbCamera.state === 'ready',
      canUndo: (slot) => Boolean(usb.backups[slot]),
    }
  }
  if (link.connected) {
    return {
      source: 'remote',
      camera: link.camera,
      slots: link.slots,
      slotsLoading: link.slotsLoading,
      ready: link.camera?.state === 'ready',
      // The remote keeps its own backup; it answers if there is none.
      canUndo: () => true,
    }
  }
  return {
    source: null,
    camera: null,
    slots: null,
    slotsLoading: false,
    ready: false,
    canUndo: () => false,
  }
}

function active(): SlotSource | null {
  if (usbCameraStatus(useUsb.getState()) !== null) return 'usb'
  return useLink.getState().linkState === 'connected' ? 'remote' : null
}

export function refreshSlots(): Promise<void> {
  return active() === 'usb' ? useUsb.getState().refreshSlots() : useLink.getState().refreshSlots()
}

export function writeSlot(
  slot: Slot,
  recipe: Recipe,
  onProgress?: (step: string) => void,
): Promise<Recipe | null> {
  return active() === 'usb'
    ? useUsb.getState().writeSlot(slot, recipe, onProgress)
    : useLink.getState().writeSlot(slot, recipe, onProgress)
}

/**
 * Names the connection slots are read and written through right now, so an
 * action taken later (Undo in a toast) can check it is still the same one.
 */
export function connectionToken(): string | null {
  switch (active()) {
    case 'usb':
      return `usb:${useUsb.getState().connection}`
    case 'remote':
      return `remote:${useLink.getState().remote?.id ?? ''}`
    default:
      return null
  }
}

/** Undoes the last write to a slot; with `token`, only on that same connection. */
export function undoSlot(slot: Slot, token?: string | null): Promise<Recipe | null> {
  if (token !== undefined && token !== connectionToken())
    return Promise.reject(
      new Error(
        'The camera that was written is no longer connected, so there is nothing to undo here',
      ),
    )
  return active() === 'usb' ? useUsb.getState().undoSlot(slot) : useLink.getState().undoSlot(slot)
}
