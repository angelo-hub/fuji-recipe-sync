import type { HybridObject } from 'react-native-nitro-modules'

// The on-device language model behind the recipe assistant. Nothing leaves the
// phone: iOS uses Apple's Foundation Models (Apple Intelligence, iOS 26+),
// Android uses Gemini Nano through ML Kit's Prompt API (AICore). Both are small
// models with a few thousand tokens of context; the prompt and the reading of
// the answer live in @fuji-sync/recipes (agent.ts), the same on both platforms.

/**
 * Whether the model can be used.
 * - available: ready
 * - downloadable: Android only; the model can be fetched with download()
 * - downloading: the system is fetching the model (either platform)
 * - disabled: iOS only; Apple Intelligence is switched off in Settings
 * - unsupported: this phone or OS has no on-device model
 */
export type AiStatus = 'available' | 'downloadable' | 'downloading' | 'disabled' | 'unsupported'

export interface FujiAi extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  /** The model's name for display: "Apple Intelligence" or "Gemini Nano". */
  readonly backend: string

  status(): Promise<AiStatus>

  /**
   * Fetches the model where the app may (Android, status "downloadable").
   * onProgress gets bytes so far and the total (0 when not known yet). Resolves
   * when the model is ready. On iOS the system downloads it; this rejects.
   */
  download(onProgress: (bytes: number, total: number) => void): Promise<void>

  /**
   * One answer to one prompt, with no memory between calls. `instructions` is the
   * system prompt. Rejects when the model is not available or the answer is
   * blocked by the platform's safety filters.
   */
  generate(
    instructions: string,
    prompt: string,
    temperature: number,
    maxTokens: number,
  ): Promise<string>

  /** Stops a running generate(), which then rejects. */
  cancel(): void
}
