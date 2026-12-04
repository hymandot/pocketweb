export type Block = { kind: 'heading' | 'paragraph' | 'bullet' | 'quote'; text: string } |
  { kind: 'image'; text: string; asset: string }
export type PageLink = { label: string; url: string }
export type Asset = { digest: string; mime: string; data: string }
export type Collection = { id: string; name: string; color: number }
export type Article = {
  id: string
  title: string
  url: string
  source: string
  summary: string
  blocks: Block[]
  tags: string[]
  collections: string[]
  favorite: boolean
  archived: boolean
  progress: number
  savedAt: number
  lastRead: number
  cover?: string
  omitted: number
  links?: PageLink[]
}
export type Capture = Pick<Article, 'title' | 'url' | 'source' | 'summary' | 'blocks' | 'omitted' | 'links'> & { assets: Asset[] }
export type Settings = { storageMb: number; downloadMb: number; language: 'en' | 'es' | 'ar'; layout: 'grid' | 'list' }
export type Library = { articles: Article[]; collections: Collection[]; assets: Asset[]; settings: Settings }
export type Status = 'all' | 'unread' | 'reading' | 'finished'
export type Sort = 'recent' | 'oldest' | 'title'
export const defaults: Settings = { storageMb: 50, downloadMb: 5, language: 'en', layout: 'grid' }
export const covers = ['coast', 'lemon', 'slow', 'kyoto', 'alpine'] as const
export function emptyLibrary(): Library {
  return { articles: [], collections: [], assets: [], settings: { ...defaults } }
}

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (value) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[value] ?? value)

export function safeUrl(value: string): string {
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return ''
    return url.href
  } catch {
    return ''
  }
}

export function normalizeUrl(value: string): string {
  const safe = safeUrl(value)
  if (!safe) return ''
  const url = new URL(safe)
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$)/i.test(key)) url.searchParams.delete(key)
  }
  return url.href
}

function suggestedTags(capture: Capture): string[] {
  const title = new Set(tokens(capture.title + ' ' + capture.summary))
  const recipes = ['recipe', 'ingredient', 'ingredients', 'pasta', 'receta']
  const travel = ['travel', 'itinerary', 'sightseeing', 'viaje']
  const outdoors = ['hiking', 'trailhead', 'backpacking', 'senderismo']
  const tutorial = ['tutorial', 'walkthrough', 'documentation']
  for (const [label, words] of [['Recipes', recipes], ['Travel', travel], ['Outdoors', outdoors], ['How-to', tutorial]] as const) {
    if (words.some((word) => title.has(word))) return [label]
  }
  return []
}

export function makeArticle(capture: Capture, collections: string[] = []): Article {
  const { title, url, source, summary, blocks, omitted, links } = capture
  return { id: crypto.randomUUID(), title, url, source, summary, blocks, tags: suggestedTags(capture), collections,
    favorite: false, archived: false, progress: 0, savedAt: Date.now(), lastRead: 0, omitted, links }
}

export function readMinutes(article: Article): number {
  const words = article.blocks.map((block) => block.text).join(' ').trim().split(/\s+/).length
  return Math.max(1, Math.ceil(words / 220))
}

export function articleStatus(article: Article): Exclude<Status, 'all'> {
  if (article.progress >= 100) return 'finished'
  return article.progress > 0 ? 'reading' : 'unread'
}

export function tokens(value: string): string[] {
  return value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) ?? []
}

export class SearchIndex {
  private terms = new Map<string, Set<string>>()
  private cache = new Map<string, string[]>()

  add(article: Article): void {
    this.remove(article.id)
    const text = [article.title, article.source, article.summary, article.url, ...article.tags, ...article.blocks.map((block) => block.text)]
    const keys = [...new Set(tokens(text.join(' ')))]
    this.cache.set(article.id, keys)
    for (const term of keys) {
      if (!this.terms.has(term)) this.terms.set(term, new Set())
      this.terms.get(term)?.add(article.id)
    }
  }

  remove(id: string): void {
    for (const term of this.cache.get(id) ?? []) {
      const matches = this.terms.get(term)
      matches?.delete(id)
      if (matches?.size === 0) this.terms.delete(term)
    }
    this.cache.delete(id)
  }

  find(query: string): Set<string> {
    const words = [...new Set(tokens(query))].slice(0, 20)
    let results: Set<string> | undefined
    for (const word of words) {
      const matches = new Set<string>()
      for (const [key, ids] of this.terms) {
        if (key.startsWith(word)) for (const id of ids) matches.add(id)
      }
      results = results ? new Set([...results].filter((id) => matches.has(id))) : matches
    }
    return results ?? new Set(this.cache.keys())
  }
}

export function completeness(article: Article, assets: ReadonlySet<string>): 'ready' | 'partial' | 'missing' {
  if (!article.blocks.some((block) => block.kind !== 'image' && block.text.trim())) return 'missing'
  if (article.omitted > 0 || article.blocks.some((block) => block.kind === 'image' && !assets.has(block.asset))) return 'partial'
  return 'ready'
}

export function storageBytes(value: Library): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1048576).toFixed(1)} MB`
}
