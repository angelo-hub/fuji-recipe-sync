import { createMMKV } from 'react-native-mmkv'

// Single shared MMKV instance (a Nitro module, like react-native-fuji-link). The
// app keeps little: the recipe library, the remembered remote and UI flags.
export const storage = createMMKV({ id: 'fuji-recipe-sync' })

/** Reads a JSON value; undefined when missing or unreadable. */
export function readJson<T>(key: string): T | undefined {
  const raw = storage.getString(key)
  if (raw === undefined) return undefined
  try {
    return JSON.parse(raw) as T
  } catch {
    return undefined
  }
}

export function writeJson(key: string, value: unknown): void {
  storage.set(key, JSON.stringify(value))
}
