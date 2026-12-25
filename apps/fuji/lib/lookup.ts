import type { LookupResult } from '@fuji-sync/recipes'

// The assistant's one web tool: a short Wikipedia summary of a topic the model
// asks about (a film stock, a photographer, a style it doesn't know). Off
// unless turned on in Settings. Only the topic the model chose is sent, never
// the recipe or the conversation. Wikipedia needs no account or key.

const ENDPOINT = 'https://en.wikipedia.org/w/api.php'
const TIMEOUT_MS = 6000
/** Characters of the summary passed to the model; a small context has little room. */
const SUMMARY_MAX = 500

interface Page {
  title?: string
  extract?: string
  fullurl?: string
  missing?: boolean
}

/** True for https://<lang>.wikipedia.org/… and nothing else. */
export function isWikipediaUrl(url: string): boolean {
  return /^https:\/\/([a-z-]+\.)?(m\.)?wikipedia\.org\/[^\s]*$/i.test(url)
}

export async function wikipediaLookup(
  topic: string,
  /** Aborts the request, e.g. when its chat is cleared. */
  signal?: AbortSignal,
): Promise<LookupResult | undefined> {
  if (signal?.aborted === true) return undefined
  // Encoded by hand: React Native's URLSearchParams has been incomplete on some versions.
  const params = Object.entries({
    action: 'query',
    format: 'json',
    formatversion: '2',
    generator: 'search',
    gsrsearch: topic,
    gsrlimit: '1',
    prop: 'extracts|info',
    exintro: '1',
    explaintext: '1',
    exsentences: '4',
    inprop: 'url',
    redirects: '1',
  })
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&')
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  const stop = (): void => abort.abort()
  signal?.addEventListener('abort', stop)
  try {
    const res = await fetch(`${ENDPOINT}?${params}`, {
      signal: abort.signal,
      headers: { 'Api-User-Agent': 'FujiRecipeSync/1.0 (recipe assistant)' },
    })
    if (!res.ok) return undefined
    const body = (await res.json()) as { query?: { pages?: Page[] } }
    const page = body.query?.pages?.[0]
    if (page === undefined || page.missing === true) return undefined
    const text = (page.extract ?? '').replace(/\s+/g, ' ').trim()
    if (page.title === undefined || page.fullurl === undefined || text === '') return undefined
    // The link is opened on a tap: only ever an https page on Wikipedia.
    if (!isWikipediaUrl(page.fullurl)) return undefined
    return {
      title: page.title,
      url: page.fullurl,
      text: text.length > SUMMARY_MAX ? `${text.slice(0, SUMMARY_MAX - 1)}…` : text,
    }
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}
