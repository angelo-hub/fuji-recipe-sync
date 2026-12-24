import {
  FUJI_X_WEEKLY,
  fxwListUrl,
  fxwPostBySlugUrl,
  fxwPostUrl,
  fxwSlug,
  isHttpUrl,
  parseFxwList,
  parseFxwPost,
  parseRecipePage,
  type ImportedPage,
  type PostPage,
} from '@fuji-sync/recipes'
import { QueryClient, useInfiniteQuery, useQuery } from '@tanstack/react-query'

import { APP_VERSION } from './appInfo'

// Network reads for the recipe browser and the link importer, through one
// TanStack Query client (as in the Orca app): cached for the session, retried
// once, refetched only when asked.

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 10 * 60 * 1000, refetchOnWindowFocus: false },
  },
})

const TIMEOUT_MS = 15_000
// A generic client name: nothing about the user goes to the sites.
const HEADERS = { 'User-Agent': `FujiRecipeSync/${APP_VERSION}`, Accept: '*/*' }

async function get(url: string): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { headers: HEADERS, signal: ctrl.signal })
    if (!res.ok) throw new Error(`the site answered ${res.status}`)
    return res
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError')
      throw new Error('the site took too long to answer', { cause: e })
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/** Fuji X Weekly recipe posts, newest first, a page at a time. */
export function useRecipePosts(query: string) {
  return useInfiniteQuery({
    queryKey: ['fxw', 'list', query],
    initialPageParam: 1,
    queryFn: async ({ pageParam }): Promise<PostPage> =>
      parseFxwList(await (await get(fxwListUrl(query, pageParam))).json(), pageParam),
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
  })
}

export const FXW_SITE = FUJI_X_WEEKLY.name

/** One Fuji X Weekly post, parsed into a recipe. */
export function useRecipePost(id: string) {
  return useQuery({
    queryKey: ['fxw', 'post', id],
    queryFn: async (): Promise<ImportedPage> => {
      const page = parseFxwPost(await (await get(fxwPostUrl(id))).json())
      if (page === null) throw new Error('that post could not be read')
      return page
    },
  })
}

/** Fetches any recipe page; Fuji X Weekly links go through its API for clean content. */
export async function fetchRecipePage(url: string): Promise<{ page: ImportedPage; site: string }> {
  const trimmed = url.trim()
  if (!isHttpUrl(trimmed)) throw new Error('that is not a web link')
  const slug = fxwSlug(trimmed)
  if (slug !== null) {
    const page = parseFxwPost(await (await get(fxwPostBySlugUrl(slug))).json())
    if (page === null) throw new Error('that post could not be read')
    return { page, site: FUJI_X_WEEKLY.name }
  }
  const html = await (await get(trimmed)).text()
  return {
    page: parseRecipePage(html, trimmed),
    site: new URL(trimmed).hostname.replace(/^www\./, ''),
  }
}
