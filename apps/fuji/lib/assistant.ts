import {
  isAdaptRequest,
  STARTER_RECIPES,
  adaptRecipe,
  normalize,
  runAgent,
  runStudio,
  studioByRules,
  suggestByRules,
  type AgentProposal,
  type Reference,
  type StudioProposal,
  type AgentTurn,
  type CameraProfile,
  type LanguageModel,
  type Recipe,
  type Source,
} from '@fuji-sync/recipes'
import { getFujiAi, type AiStatus, type FujiAi } from 'react-native-fuji-ai'
import { create } from 'zustand'

import { sourceOf, useLibrary } from './library'
import { wikipediaLookup } from './lookup'

// The recipe assistant: the phone's own language model when it has one (Apple
// Intelligence, Gemini Nano), basic rule-based suggestions when it doesn't.
// The model has two tools. Adapt (adapt.ts) makes a recipe written for another
// camera fit yours; it runs on the phone whenever you ask for it. Lookup reads
// a short Wikipedia summary of a film the knowledge base lacks, when the model
// asks or the request names one; only that search term leaves the phone, and
// the chat shows it. Conversations are per recipe and last for the
// session; what you accept is saved in the recipe's history. The studio chat
// (key STUDIO) writes new recipes with your library and the starters as references.

export type AssistantMode = 'model' | 'basic'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  /** The change the assistant proposed with this message, until accepted or dismissed. */
  proposal?: AgentProposal
  /** The recipe the proposal was made from, to tell when it has gone out of date. */
  base?: Recipe
  /** That recipe's adaptation marker, so a fork of a stale proposal carries the right one. */
  baseAdaptedFor?: string
  /** In the studio: the new recipe written with this message. */
  draft?: StudioProposal
  /** What became of the proposal or draft. */
  outcome?: 'applied' | 'forked' | 'added' | 'dismissed'
  error?: boolean
  /** Pages the assistant looked up for this answer. */
  sources?: Source[]
}

interface AssistantState {
  status: AiStatus | 'checking'
  /** "Apple Intelligence" or "Gemini Nano"; empty until checked. */
  backend: string
  /** Download progress 0..1 while fetching the Android model; undefined otherwise. */
  progress?: number
  /** Turns per recipe id. */
  chats: Record<string, ChatMessage[]>
  busy: boolean
  /** What the assistant is doing while busy, e.g. a lookup; undefined while it thinks. */
  activity?: string
  refresh: () => Promise<void>
  download: () => Promise<void>
  ask: (recipeId: string, recipe: Recipe, request: string, camera: CameraProfile) => Promise<void>
  /** Writes a new recipe, or refines the studio's current draft. */
  askStudio: (request: string, camera: CameraProfile) => Promise<void>
  settle: (
    recipeId: string,
    messageId: string,
    outcome: NonNullable<ChatMessage['outcome']>,
  ) => void
  clear: (recipeId: string) => void
}

function native(): FujiAi | undefined {
  try {
    return getFujiAi()
  } catch {
    // Not built into this binary (an old dev client): fall back to basic suggestions.
    return undefined
  }
}

/** The chat key of the studio, which isn't about one recipe. */
export const STUDIO = 'studio'

/** The studio's current draft: the newest one not dismissed. */
export function currentDraft(messages: readonly ChatMessage[]): ChatMessage | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!
    if (m.draft !== undefined && m.outcome !== 'dismissed') return m
  }
  return undefined
}

/** Your recipes, then the starters you don't have, for the studio to start from. */
function references(): Reference[] {
  const items = useLibrary.getState().items
  const mine = new Set(items.map((i) => i.recipe.name.toLowerCase()))
  return [
    ...items.map((i) => ({ id: i.id, recipe: i.recipe })),
    ...STARTER_RECIPES.filter((r) => !mine.has(r.name.toLowerCase())).map((recipe) => ({ recipe })),
  ]
}

const model: LanguageModel = {
  generate: ({ instructions, prompt, temperature, maxTokens }) => {
    const ai = native()
    if (ai === undefined) return Promise.reject(new Error('No on-device model'))
    return ai.generate(instructions, prompt, temperature, maxTokens)
  },
}

/**
 * The chat of a recipe with no messages yet. One shared array, so a selector like
 * `s.chats[id] ?? NO_MESSAGES` returns the same value each time; a fresh `[]`
 * makes zustand re-render without end ("Maximum update depth exceeded").
 */
export const NO_MESSAGES: readonly ChatMessage[] = Object.freeze([])

let seq = 0
const msgId = (): string => `${Date.now().toString(36)}-${seq++}`

/** Turns sent as context: what was said, not the proposals themselves. */
function turns(messages: readonly ChatMessage[]): AgentTurn[] {
  return messages.filter((m) => m.error !== true).map((m) => ({ role: m.role, text: m.text }))
}

/**
 * A count per chat, bumped when the chat is cleared. An answer still on its way
 * when the chat was cleared sees a different count and is dropped, instead of
 * bringing the cleared conversation back.
 */
const epochs = new Map<string, number>()
const epochOf = (chat: string): number => epochs.get(chat) ?? 0
/**
 * The request being answered: its chat and a token. Only the request holding
 * the token may release `busy`, so a request left behind by New chat can't
 * clear the busy state of the one after it.
 */
let running: { chat: string; token: number; abort: AbortController } | undefined
let tokens = 0

/** True when the recipe changed since the proposal was made; applying it would undo that. */
export function isStale(
  message: ChatMessage,
  current: Recipe,
  currentAdaptedFor?: string,
): boolean {
  return (
    message.base !== undefined &&
    (JSON.stringify(normalize(message.base)) !== JSON.stringify(normalize(current)) ||
      // Same settings but a different adaptation mark (a restore): applying would overwrite it.
      message.baseAdaptedFor !== currentAdaptedFor)
  )
}

/**
 * Whether a prompt the screen was opened with is one of the app's own quick
 * picks. Only those are sent straight away; anything else (a link from
 * outside the app) is put in the message box for you to send.
 */
export function isQuickPick(prompt: string, camera: CameraProfile): boolean {
  return (
    (STARTERS as readonly string[]).includes(prompt) ||
    (STUDIO_STARTERS as readonly string[]).includes(prompt) ||
    prompt === adaptPrompt(camera)
  )
}

/** The generation a library recipe was written for, unless already adapted for the camera. */
function fromOf(recipeId: string, camera: CameraProfile): ReturnType<typeof sourceOf> {
  const item = useLibrary.getState().items.find((i) => i.id === recipeId)
  return item === undefined ? undefined : sourceOf(item, camera)
}

export const useAssistant = create<AssistantState>((set, get) => {
  /** Shows a lookup in the chat, for the request that still owns it. */
  const showLookup =
    (token: number) =>
    (topic: string): void => {
      if (running?.token === token) set({ activity: `Looking up “${topic}” on Wikipedia` })
    }
  /** Back to plain typing dots once the lookup settles, while the model answers. */
  const lookupDone = (token: number) => (): void => {
    if (running?.token === token) set({ activity: undefined })
  }
  const start = (chat: string): number => {
    const token = ++tokens
    running = { chat, token, abort: new AbortController() }
    set({ busy: true })
    return token
  }
  /** The web lookup for one request: aborted, mid-flight, when its chat is cleared. */
  const lookupFor = (): typeof wikipediaLookup => {
    const signal = running?.abort.signal
    return (topic) => wikipediaLookup(topic, signal)
  }
  const finish = (token: number): void => {
    if (running?.token !== token) return
    running = undefined
    set({ busy: false, activity: undefined })
  }
  const append = (recipeId: string, message: ChatMessage): void =>
    set((s) => ({ chats: { ...s.chats, [recipeId]: [...(s.chats[recipeId] ?? []), message] } }))
  /** Appends the answer only if its chat wasn't cleared while it was being written. */
  const answer = (chat: string, epoch: number, message: ChatMessage): void => {
    if (epochOf(chat) === epoch) append(chat, message)
  }

  return {
    status: 'checking',
    backend: '',
    chats: {},
    busy: false,

    refresh: async () => {
      const ai = native()
      if (ai === undefined) {
        set({ status: 'unsupported', backend: '' })
        return
      }
      try {
        set({ status: await ai.status(), backend: ai.backend })
      } catch {
        set({ status: 'unsupported', backend: ai.backend })
      }
    },

    download: async () => {
      const ai = native()
      if (ai === undefined) return
      set({ status: 'downloading', progress: 0 })
      try {
        await ai.download((bytes, total) => set({ progress: total > 0 ? bytes / total : 0 }))
      } finally {
        set({ progress: undefined })
        await get().refresh()
      }
    },

    ask: async (recipeId, recipe, request, camera) => {
      const text = request.trim()
      if (text === '' || get().busy) return
      const history = turns(get().chats[recipeId] ?? [])
      const epoch = epochOf(recipeId)
      const baseMarker = useLibrary.getState().items.find((i) => i.id === recipeId)?.adaptedFor
      append(recipeId, { id: msgId(), role: 'user', text })
      const token = start(recipeId)
      try {
        const proposal = isAdaptRequest(text)
          ? adaptRecipe(recipe, camera, fromOf(recipeId, camera))
          : get().status === 'available'
            ? await runAgent(model, {
                recipe,
                request: text,
                history,
                camera,
                lookup: lookupFor(),
                onLookup: showLookup(token),
                onLookupDone: lookupDone(token),
                cancelled: () => epochOf(recipeId) !== epoch,
              })
            : suggestByRules(recipe, text, camera)
        answer(recipeId, epoch, {
          id: msgId(),
          role: 'assistant',
          text: proposal.reply,
          ...(proposal.sources !== undefined ? { sources: proposal.sources } : {}),
          ...(proposal.changes.length > 0 ? { proposal, base: recipe } : {}),
          ...(proposal.changes.length > 0 && baseMarker !== undefined
            ? { baseAdaptedFor: baseMarker }
            : {}),
        })
      } catch (e) {
        answer(recipeId, epoch, {
          id: msgId(),
          role: 'assistant',
          text: e instanceof Error ? e.message : String(e),
          error: true,
        })
      } finally {
        finish(token)
      }
    },

    askStudio: async (request, camera) => {
      const text = request.trim()
      if (text === '' || get().busy) return
      const messages = get().chats[STUDIO] ?? []
      const history = turns(messages)
      const draft = currentDraft(messages)?.draft?.recipe
      const epoch = epochOf(STUDIO)
      append(STUDIO, { id: msgId(), role: 'user', text })
      const token = start(STUDIO)
      try {
        const req = {
          request: text,
          references: references(),
          ...(draft !== undefined ? { draft } : {}),
          history,
          camera,
          taken: useLibrary.getState().items.map((i) => i.recipe.name),
          lookup: lookupFor(),
          onLookup: showLookup(token),
          onLookupDone: lookupDone(token),
          cancelled: () => epochOf(STUDIO) !== epoch,
        }
        const result =
          get().status === 'available' ? await runStudio(model, req) : studioByRules(req)
        answer(STUDIO, epoch, {
          id: msgId(),
          role: 'assistant',
          text: result.reply,
          draft: result,
          ...(result.sources !== undefined ? { sources: result.sources } : {}),
        })
      } catch (e) {
        answer(STUDIO, epoch, {
          id: msgId(),
          role: 'assistant',
          text: e instanceof Error ? e.message : String(e),
          error: true,
        })
      } finally {
        finish(token)
      }
    },

    settle: (recipeId, messageId, outcome) =>
      set((s) => ({
        chats: {
          ...s.chats,
          [recipeId]: (s.chats[recipeId] ?? []).map((m) =>
            m.id === messageId ? { ...m, outcome } : m,
          ),
        },
      })),

    clear: (recipeId) => {
      epochs.set(recipeId, epochOf(recipeId) + 1)
      // Stop the model if it is answering in this chat; its reply would be dropped
      // anyway. The chat is free at once: the old request no longer owns `busy`.
      if (running?.chat === recipeId) {
        native()?.cancel()
        running.abort.abort()
        running = undefined
        set({ busy: false, activity: undefined })
      }
      set((s) => {
        const { [recipeId]: _gone, ...rest } = s.chats
        return { chats: rest }
      })
    },
  }
})

/** Which engine answers, from the status. */
export function assistantMode(status: AssistantState['status']): AssistantMode {
  return status === 'available' ? 'model' : 'basic'
}

/** One line on why the assistant is in basic mode, or how to get the model; undefined when it is ready. */
export function statusNote(status: AssistantState['status'], backend: string): string | undefined {
  switch (status) {
    case 'available':
    case 'checking':
      return undefined
    case 'disabled':
      return 'Turn on Apple Intelligence in Settings for a smarter assistant. Until then it uses basic suggestions.'
    case 'downloading':
      return `${backend || 'The on-device model'} is downloading. Basic suggestions until it's ready.`
    case 'downloadable':
      return `${backend} can run on this phone after a one-time download.`
    case 'unsupported':
      return 'This phone has no on-device model, so the assistant uses basic suggestions.'
  }
}

/** Ideas to start the studio with. */
export const STUDIO_STARTERS = [
  'Warm 70s film for summer',
  'Moody cinematic night',
  'Clean black and white street',
  'Soft pastel portraits',
  'Like my favourite, but cooler',
] as const

/** The request that runs the adapt tool, as a chip and from the recipe screen. */
export const adaptPrompt = (camera: CameraProfile): string => `Adapt this for my ${camera.name}`

/** Requests to start from, on the recipe screen and in an empty chat. */
export const STARTERS = [
  'A bit warmer',
  'Less contrast, faded shadows',
  'More film grain',
  'Softer and dreamier',
  'Make it black and white',
] as const
