import { decodeEntities, importRecipeText, nameFromTitle, type TextImport } from './importText.ts'

// Recipe sites the app can browse, and import from any recipe page by URL.
// Only URL building and response parsing live here (pure, testable); the app
// does the fetching. Every imported recipe keeps a link back to its page.

export interface RecipeSource {
  id: string
  name: string
  home: string
}

/** Fuji X Weekly publishes its posts through the public WordPress.com API. */
export const FUJI_X_WEEKLY: RecipeSource = {
  id: 'fujixweekly',
  name: 'Fuji X Weekly',
  home: 'https://fujixweekly.com',
}

export const SOURCES: RecipeSource[] = [FUJI_X_WEEKLY]

export interface RecipePost {
  source: string
  id: string
  title: string
  /** Recipe name taken from the title. */
  name: string
  url: string
  date: string
  author: string
  /** Camera named in the title, e.g. "X-T5 (X-Trans V)". */
  camera?: string
}

export interface PostPage {
  posts: RecipePost[]
  found: number
  page: number
  hasMore: boolean
}

const WPCOM = 'https://public-api.wordpress.com/rest/v1.1/sites/fujixweekly.com/posts'
const PAGE_SIZE = 20
const LIST_FIELDS = 'ID,title,URL,date,author'

/** One page of recipe posts, newest first, optionally narrowed by a search. */
export function fxwListUrl(query: string, page: number): string {
  const search = `${query.trim()} film simulation recipe`.trim()
  const params = new URLSearchParams({
    number: String(PAGE_SIZE),
    page: String(page),
    search,
    order_by: 'date',
    fields: LIST_FIELDS,
  })
  return `${WPCOM}/?${params.toString()}`
}

export function fxwPostUrl(id: string): string {
  return `${WPCOM}/${encodeURIComponent(id)}?fields=${LIST_FIELDS},content`
}

/** The post slug of a fujixweekly.com post link, so a pasted link goes through the API. */
export function fxwSlug(url: string): string | null {
  const m = /^https?:\/\/(?:www\.)?fujixweekly\.com\/\d{4}\/\d{2}\/\d{2}\/([^/?#]+)/i.exec(
    url.trim(),
  )
  return m?.[1] ?? null
}

export function fxwPostBySlugUrl(slug: string): string {
  return `${WPCOM}/slug:${encodeURIComponent(slug)}?fields=${LIST_FIELDS},content`
}

/** Posts that are a single recipe, not round-ups ("Top 25…", "5 Must-Try…") or video recipes. */
export function isRecipeTitle(title: string): boolean {
  return (
    /recipe\s*$/i.test(title) &&
    !/video recipe|recipes\s*$|most popular|which film simulation|^\d+\s/i.test(title)
  )
}

/** "Fujifilm X-T5 (X-Trans V)" out of a post title, when it names one. */
export function cameraFromTitle(title: string): string | undefined {
  const m = /fujifilm\s+(x[\w-]*(?:\s*\([^)]*\))?|gfx[\w-]*)/i.exec(title)
  return m?.[1]?.trim()
}

interface WpPost {
  ID?: unknown
  title?: unknown
  URL?: unknown
  date?: unknown
  author?: { name?: unknown }
  content?: unknown
}

function toPost(p: WpPost): RecipePost | null {
  if (typeof p.ID !== 'number' || typeof p.title !== 'string' || typeof p.URL !== 'string')
    return null
  const title = decodeEntities(p.title)
  return {
    source: FUJI_X_WEEKLY.id,
    id: String(p.ID),
    title,
    name: nameFromTitle(title),
    url: p.URL,
    date: typeof p.date === 'string' ? p.date : '',
    author: typeof p.author?.name === 'string' ? p.author.name : '',
    camera: cameraFromTitle(title),
  }
}

export function parseFxwList(json: unknown, page: number): PostPage {
  const o = (json ?? {}) as { found?: unknown; posts?: unknown }
  const found = typeof o.found === 'number' ? o.found : 0
  const raw = Array.isArray(o.posts) ? (o.posts as WpPost[]) : []
  const posts = raw.flatMap((p) => {
    const post = toPost(p)
    return post !== null && isRecipeTitle(post.title) ? [post] : []
  })
  return { posts, found, page, hasMore: raw.length === PAGE_SIZE && page * PAGE_SIZE < found }
}

export interface ImportedPage extends TextImport {
  title: string
  url: string
  author: string
  /** Example photos on the page, full URLs, at most 6. */
  images: string[]
}

/** Image URLs in page order, skipping icons and avatars. */
export function imagesIn(html: string, limit = 6): string[] {
  const out: string[] = []
  const re = /<img\b[^>]*?\ssrc=["']([^"']+)["'][^>]*>/gi
  for (let m = re.exec(html); m !== null && out.length < limit; m = re.exec(html)) {
    const src = decodeEntities(m[1]!)
    if (!src.startsWith('https://') || /gravatar|emoji|icon|logo|avatar|\.svg/i.test(src)) continue
    if (!out.includes(src)) out.push(src)
  }
  return out
}

export function parseFxwPost(json: unknown): ImportedPage | null {
  const p = toPost(json as WpPost)
  const content = (json as WpPost | null)?.content
  if (p === null || typeof content !== 'string') return null
  return {
    ...importRecipeText(content, { name: p.name }),
    title: p.title,
    url: p.url,
    author: p.author,
    images: imagesIn(content),
  }
}

/** og:title, else <title>, from a page. */
export function pageTitle(html: string): string {
  const og =
    /<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']*)["']/i.exec(html) ??
    /<meta[^>]+content=["']([^"']*)["'][^>]*property=["']og:title["']/i.exec(html)
  const title = og?.[1] ?? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ''
  return decodeEntities(title).replace(/\s+/g, ' ').trim()
}

/** Any recipe page (a blog post, a forum thread) fetched by URL. */
export function parseRecipePage(html: string, url: string): ImportedPage {
  const title = pageTitle(html)
  // Only the article, when the page marks one, so sidebars and comments stay out.
  const article = /<article\b[\s\S]*?<\/article>/i.exec(html)?.[0] ?? html
  return {
    ...importRecipeText(article, { name: title !== '' ? nameFromTitle(title) : undefined }),
    title,
    url,
    author: '',
    images: imagesIn(article),
  }
}

/** True for a link the importer can fetch. */
export function isHttpUrl(s: string): boolean {
  return /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(s.trim())
}
