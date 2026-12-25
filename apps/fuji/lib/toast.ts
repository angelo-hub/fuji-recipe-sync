import { create } from 'zustand'

// Tiny toast bus. Screens call `showToast('Saved to C1')`; a single overlay
// in `_layout.tsx` renders whatever the store holds. We keep the API stringly
// so screens can throw them in from anywhere without pulling a component down.

export type ToastKind = 'info' | 'success' | 'error'

/** A button on the toast, such as Undo. Pressing it runs `onPress` and dismisses the toast. */
export interface ToastAction {
  label: string
  onPress: () => void
}

export interface Toast {
  id: number
  message: string
  kind: ToastKind
  action?: ToastAction
}

interface ToastState {
  toasts: Toast[]
  show: (message: string, kind?: ToastKind, action?: ToastAction) => void
  dismiss: (id: number) => void
}

let nextId = 1

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  show: (message, kind = 'info', action) => {
    const id = nextId++
    set((s) => ({ toasts: [...s.toasts, { id, message, kind, ...(action ? { action } : {}) }] }))
    // Auto-dismiss after 3.2s. Error toasts, and toasts with a button, hold
    // longer so there is time to read or press; explicit dismiss stays instant.
    const ttl = action !== undefined ? 6000 : kind === 'error' ? 5000 : 3200
    setTimeout(() => get().dismiss(id), ttl)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))

/** Fire-and-forget from anywhere; no React context needed. */
export function showToast(message: string, kind: ToastKind = 'info', action?: ToastAction): void {
  useToastStore.getState().show(message, kind, action)
}
