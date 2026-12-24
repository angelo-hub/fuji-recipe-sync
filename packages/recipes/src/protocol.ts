import type { Recipe, Slot } from './recipe.ts'
import { parseRecipe } from './validate.ts'

// The Fuji Link protocol client (docs/PROTOCOL.md): newline-delimited JSON
// requests with an `id`, one reply each, plus progress and unsolicited events.
// Transport-agnostic: give it a function that sends one line and feed it every
// line received. The native module handles BLE chunking, so lines arrive whole.

export type CameraState = 'none' | 'opening' | 'ready' | 'error' | 'wrong-mode'

export interface CameraStatus {
  state: CameraState
  model?: string
  error?: string
}

export interface Hello {
  fw: string
  camera: CameraStatus
  library: { count: number; rev: number }
}

export interface SlotContent {
  slot: Slot
  recipe: Recipe | null
  error?: string
}

export type LinkEvent =
  | { event: 'camera'; camera: CameraStatus }
  | { event: 'library'; rev: number }

export class LinkError extends Error {
  constructor(
    message: string,
    readonly op: string,
  ) {
    super(message)
    this.name = 'LinkError'
  }
}

interface Pending {
  op: string
  resolve: (reply: Record<string, unknown>) => void
  reject: (e: Error) => void
  onProgress?: (step: string) => void
  timer: ReturnType<typeof setTimeout>
}

/** Timeouts per op; a camera write takes a few seconds (20 ms per setting plus read-back). */
const TIMEOUT_MS: Record<string, number> = {
  'slot.write': 30_000,
  'slot.undo': 30_000,
  slots: 15_000,
}
const DEFAULT_TIMEOUT_MS = 8_000

export class LinkClient {
  private nextId = 1
  private pending = new Map<number, Pending>()

  constructor(
    private readonly send: (line: string) => Promise<void>,
    private readonly onEvent: (e: LinkEvent) => void = () => {},
  ) {}

  /** Feed one received line (without the trailing newline). Unparseable lines are ignored. */
  receive(line: string): void {
    let msg: unknown
    try {
      msg = JSON.parse(line)
    } catch {
      return
    }
    if (typeof msg !== 'object' || msg === null) return
    const m = msg as Record<string, unknown>
    const id = typeof m.id === 'number' ? m.id : undefined

    if (id !== undefined) {
      const p = this.pending.get(id)
      if (p === undefined) return
      if (m.event === 'progress') {
        if (typeof m.step === 'string') p.onProgress?.(m.step)
        return
      }
      this.pending.delete(id)
      clearTimeout(p.timer)
      if (m.ok === true) p.resolve(m)
      else p.reject(new LinkError(typeof m.error === 'string' ? m.error : 'request failed', p.op))
      return
    }

    if (m.event === 'camera' && isCameraStatus(m.camera))
      this.onEvent({ event: 'camera', camera: m.camera })
    else if (m.event === 'library' && typeof m.rev === 'number')
      this.onEvent({ event: 'library', rev: m.rev })
  }

  /** Fails every request in flight, e.g. when the connection drops. */
  close(reason = 'disconnected'): void {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer)
      p.reject(new LinkError(reason, p.op))
      this.pending.delete(id)
    }
  }

  private request(
    op: string,
    fields: Record<string, unknown> = {},
    onProgress?: (step: string) => void,
  ): Promise<Record<string, unknown>> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new LinkError('the remote did not answer', op))
      }, TIMEOUT_MS[op] ?? DEFAULT_TIMEOUT_MS)
      this.pending.set(id, { op, resolve, reject, onProgress, timer })
      this.send(JSON.stringify({ id, op, ...fields })).catch((e: unknown) => {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(e instanceof Error ? e : new LinkError(String(e), op))
      })
    })
  }

  async hello(appVersion: string): Promise<Hello> {
    const r = await this.request('hello', { app: appVersion })
    const lib = (r.library ?? {}) as { count?: unknown; rev?: unknown }
    return {
      fw: typeof r.fw === 'string' ? r.fw : '?',
      camera: isCameraStatus(r.camera) ? r.camera : { state: 'none' },
      library: {
        count: typeof lib.count === 'number' ? lib.count : 0,
        rev: typeof lib.rev === 'number' ? lib.rev : 0,
      },
    }
  }

  async getLibrary(): Promise<{ recipes: Recipe[]; rev: number }> {
    const r = await this.request('library.get')
    return { recipes: recipesOf(r.recipes), rev: typeof r.rev === 'number' ? r.rev : 0 }
  }

  async putLibrary(recipes: Recipe[]): Promise<{ count: number; rev: number }> {
    const r = await this.request('library.put', { recipes })
    return {
      count: typeof r.count === 'number' ? r.count : recipes.length,
      rev: typeof r.rev === 'number' ? r.rev : 0,
    }
  }

  async readSlots(): Promise<SlotContent[]> {
    const r = await this.request('slots')
    if (!Array.isArray(r.slots)) return []
    return r.slots.flatMap((s: unknown): SlotContent[] => {
      if (typeof s !== 'object' || s === null) return []
      const o = s as { slot?: unknown; recipe?: unknown; error?: unknown }
      if (o.slot !== 1 && o.slot !== 2 && o.slot !== 3) return []
      const parsed = o.recipe === null || o.recipe === undefined ? null : parseRecipe(o.recipe)
      return [
        {
          slot: o.slot,
          recipe: parsed?.ok === true ? parsed.recipe : null,
          error:
            typeof o.error === 'string'
              ? o.error
              : parsed?.ok === false
                ? parsed.errors.join(', ')
                : undefined,
        },
      ]
    })
  }

  async writeSlot(
    slot: Slot,
    recipe: Recipe,
    onProgress?: (step: string) => void,
  ): Promise<Recipe | null> {
    const r = await this.request('slot.write', { slot, recipe }, onProgress)
    const back = parseRecipe(r.recipe)
    return back.ok ? back.recipe : null
  }

  async undoSlot(slot: Slot): Promise<Recipe | null> {
    const r = await this.request('slot.undo', { slot })
    const back = parseRecipe(r.recipe)
    return back.ok ? back.recipe : null
  }
}

function isCameraStatus(v: unknown): v is CameraStatus {
  return typeof v === 'object' && v !== null && typeof (v as { state?: unknown }).state === 'string'
}

function recipesOf(v: unknown): Recipe[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((item) => {
    const r = parseRecipe(item)
    return r.ok ? [r.recipe] : []
  })
}
