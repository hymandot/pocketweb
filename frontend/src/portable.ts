import { covers, escapeHtml as e, normalizeUrl, safeUrl, tokens, type Article, type Asset, type Block, type Capture, type Collection } from './model.ts'

export type PackagePayload = { title: string; articles: Article[]; collections: Collection[]; assets: Asset[] }
export const maxImport = 105 * 1024 * 1024
const hex = /^[a-f0-9]{64}$/
const MIME = ['image/png', 'image/jpeg', 'image/webp']

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_PACKAGE')
  return value as Record<string, unknown>
}

function string(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max) throw new Error('INVALID_PACKAGE')
  return value
}

function array(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw new Error('INVALID_PACKAGE')
  return value
}

function number(value: unknown, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max) throw new Error('INVALID_PACKAGE')
  return value
}

async function digest(data: BufferSource): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const encode = (value: string) => new TextEncoder().encode(value)

function validateArticle(value: unknown): Article {
  const item = record(value)
  const url = string(item.url, 4096)
  const cover = covers.find((candidate) => candidate === item.cover)
  const blocks = array(item.blocks, 600).map((value): Block => {
    const block = record(value)
    const text = string(block.text, 60000)
    switch (block.kind) {
      case 'image': {
        const asset = string(block.asset, 64)
        if (!hex.test(asset)) throw new Error('INVALID_PACKAGE')
        return { kind: 'image', text, asset }
      }
      case 'heading':
      case 'paragraph':
      case 'bullet':
      case 'quote':
        return { kind: block.kind, text }
      default:
        throw new Error('INVALID_PACKAGE')
    }
  })
  if (!blocks.some((block) => block.kind !== 'image' && block.text.trim())) throw new Error('INVALID_PACKAGE')
  const links = item.links === undefined ? undefined : array(item.links, 32).flatMap((value) => {
    const link = record(value)
    const url = safeUrl(string(link.url, 4096))
    const label = string(link.label, 180)
    return url && label ? [{ url, label }] : []
  })
  return {
    id: string(item.id, 120), title: string(item.title, 400), url: safeUrl(url), source: string(item.source, 300),
    summary: string(item.summary, 800), tags: array(item.tags, 20).map((tag) => string(tag, 48)),
    collections: array(item.collections, 100).map((id) => string(id, 120)), favorite: item.favorite === true,
    archived: item.archived === true, progress: number(item.progress, 100), savedAt: number(item.savedAt, 8640000000000000),
    lastRead: number(item.lastRead, 8640000000000000), blocks, cover, links, omitted: number(item.omitted, 600)
  }
}

function rasterDimensions(bytes: Uint8Array, mime: string): [number, number] | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const read = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (mime === 'image/png' && bytes.length >= 24 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte) && read(12, 16) === 'IHDR') {
    return [view.getUint32(16), view.getUint32(20)]
  }
  if (mime === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216) {
    const frames = [192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207]
    let offset = 2
    while (bytes[offset] === 255 && offset + 8 < bytes.length) {
      const marker = bytes[++offset]
      if (marker === 255) continue
      if (marker === 217 || marker === 218) break
      const length = view.getUint16(offset + 1)
      if (length < 2) break
      if (length >= 8 && frames.includes(marker)) return [view.getUint16(offset + 6), view.getUint16(offset + 4)]
      offset += length + 1
    }
  }
  if (mime === 'image/webp' && bytes.length >= 30 && read(0, 4) === 'RIFF' && read(8, 12) === 'WEBP') {
    const chunk = read(12, 16)
    if (chunk === 'VP8X' && (bytes[20] & 2) === 0) {
      const size = (i: number) => 1 + bytes[i] + (bytes[i + 1] << 8) + (bytes[i + 2] << 16)
      return [size(24), size(27)]
    }
    if (chunk === 'VP8L' && bytes[20] === 47) {
      const layers = view.getUint32(21, true)
      return [(layers & 0x3fff) + 1, ((layers >>> 14) & 0x3fff) + 1]
    }
    if (chunk === 'VP8 ' && bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42) {
      return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff]
    }
  }
  return undefined
}

async function validateAsset(value: unknown): Promise<Asset> {
  const asset = record(value)
  const data = string(asset.data, 1400000)
  const hash = string(asset.digest, 64)
  const mime = string(asset.mime, 30)
  if (!hex.test(hash) || !MIME.includes(mime)) throw new Error('INVALID_PACKAGE')
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
  const dimensions = rasterDimensions(bytes, mime)
  if (!dimensions || dimensions[0] < 1 || dimensions[1] < 1 ||
      dimensions[0] > 4096 || dimensions[1] > 4096 ||
      dimensions[0] * dimensions[1] > 8_000_000 || await digest(bytes) !== hash) throw new Error('BAD_INTEGRITY')
  return { digest: hash, mime, data }
}

export async function createPackage(payload: PackagePayload): Promise<string> {
  const serialized = JSON.stringify(payload)
  if (encode(serialized).byteLength > maxImport - 512) throw new Error('IMPORT_LIMIT')
  return JSON.stringify({ format: 'pocketweb-collection', version: 1, sha256: await digest(encode(serialized)), payload })
}

export async function readPackage(raw: string): Promise<PackagePayload> {
  if (encode(raw).byteLength > maxImport) throw new Error('IMPORT_LIMIT')
  const envelope = record(JSON.parse(raw))
  if (envelope.format !== 'pocketweb-collection' || envelope.version !== 1) throw new Error('INVALID_PACKAGE')
  const payload = record(envelope.payload)
  if (await digest(encode(JSON.stringify(payload))) !== envelope.sha256) throw new Error('BAD_INTEGRITY')
  const title = string(payload.title, 180)
  const articles = array(payload.articles, 3000).map(validateArticle)
  const collections: Collection[] = array(payload.collections, 100).map((value) => {
    const entry = record(value)
    return { id: string(entry.id, 120), name: string(entry.name, 80), color: Math.floor(number(entry.color, 4)) }
  })
  const assets: Asset[] = []
  for (const item of array(payload.assets, 3000)) assets.push(await validateAsset(item))
  const hashes = new Set(assets.map((asset) => asset.digest))
  if (articles.some((article) => article.blocks.some((block) => block.kind === 'image' && !hashes.has(block.asset)))) {
    throw new Error('BAD_INTEGRITY')
  }
  return { title, articles, collections, assets }
}

export function packageFor(title: string, articles: Article[], collections: Collection[], allAssets: Asset[]): PackagePayload {
  const referenced = new Set(articles.flatMap((article) => article.blocks.flatMap((block) => block.kind === 'image' ? [block.asset] : [])))
  const assets = allAssets.filter((asset) => referenced.has(asset.digest))
  const hashes = new Set(assets.map((asset) => asset.digest))
  const portable = articles.map((article) => {
    const blocks = article.blocks.filter((block) => block.kind !== 'image' || hashes.has(block.asset))
    return { ...article, blocks, omitted: article.omitted + article.blocks.length - blocks.length }
  })
  return { title, articles: portable, collections, assets }
}

export function assetUrl(asset: Asset): string {
  return `data:${asset.mime};base64,${asset.data}`
}

export function renderBlocks(blocks: Block[], assets: ReadonlyMap<string, Asset>, depth = 2): string {
  const output: string[] = []
  let bullet = false
  for (const block of blocks) {
    if (block.kind !== 'bullet' && bullet) {
      output.push('</ul>')
      bullet = false
    }
    const text = e(block.text)
    switch (block.kind) {
      case 'heading': output.push(`<h${depth}>${text}</h${depth}>`); break
      case 'paragraph': output.push(`<p>${text}</p>`); break
      case 'quote': output.push(`<blockquote>${text}</blockquote>`); break
      case 'bullet':
        if (!bullet) output.push('<ul>')
        bullet = true
        output.push(`<li>${text}</li>`)
        break
      case 'image': {
        const asset = assets.get(block.asset)
        if (asset) output.push(`<figure><img loading="lazy" decoding="async" alt="${text}" src="${e(assetUrl(asset))}"></figure>`)
        break
      }
    }
  }
  if (bullet) output.push('</ul>')
  return output.join('')
}

export function renderLinks(article: Article, heading: string, local = new Map<string, string>(), depth = 2): string {
  const links = (article.links ?? []).flatMap((link) => {
    const url = safeUrl(link.url)
    if (!url) return []
    const bookmark = local.get(normalizeUrl(url))
    const href = bookmark ? '#' + bookmark : url
    return [`<li><a href="${e(href)}" ${bookmark ? 'data-local-link' : 'rel="noreferrer noopener" target="_blank"'}>${e(link.label)}</a></li>`]
  })
  return links.length ? `<h${depth}>${e(heading)}</h${depth}><ul>${links.join('')}</ul>` : ''
}

const shareScript = `const field=document.querySelector('input');const entries=[...document.querySelectorAll('details')];field.addEventListener('input',()=>{const terms=field.value.normalize('NFKD').toLowerCase().replace(/\\p{M}/gu,'').match(/[\\p{L}\\p{N}]+/gu)||[];let count=0;for(const entry of entries){const words=entry.dataset.index.split(' ');entry.hidden=!terms.every(term=>words.some(word=>word.startsWith(term)));if(!entry.hidden)count++}document.querySelector('[role=status]').textContent=count+' of '+entries.length+' pages';});document.addEventListener('click',event=>{const link=event.target.closest('a[data-local-link]');if(!link)return;const entry=document.getElementById(link.hash.slice(1));if(entry){field.value='';field.dispatchEvent(new Event('input'));entry.open=true;}});`

export async function createSharePage(payload: PackagePayload): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encode(shareScript)))
  const scriptHash = btoa(String.fromCharCode(...bytes))
  const packageHash = await digest(encode(JSON.stringify(payload)))
  const assets = new Map(payload.assets.map((asset) => [asset.digest, asset]))
  const local = new Map(payload.articles.flatMap((item, i) => item.url ? [[normalizeUrl(item.url), `page-${i + 1}`]] : []))
  const cards = payload.articles.map((article, i) => {
    const index = [...new Set(tokens([article.title, article.summary, article.source, ...article.tags, ...article.blocks.map((block) => block.text)].join(' ')))].join(' ')
    const url = safeUrl(article.url)
    return `<details id="page-${i + 1}" data-index="${e(index)}"><summary>${e(article.title)} <small>${e(article.source)}</small></summary><article>${renderBlocks(article.blocks, assets, 2)}${renderLinks(article, 'Links from this page', local)}${url ? `<p><a href="${e(url)}" rel="noreferrer">Open original website</a></p>` : ''}</article></details>`
  }).join('')
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'sha256-${scriptHash}'; base-uri 'none'; form-action 'none'"><meta name="collection-manifest" content="pocketweb-collection/v1 sha256:${packageHash}"><title>${e(payload.title)}</title><style>body{font:1.07rem/1.65 system-ui,sans-serif;background:#f8f8f3;color:#23352a;margin:0}main{max-width:740px;margin:auto;padding:48px 24px}h1{font:3rem/1.12 Georgia,serif;margin:0 0 24px}label{display:block;margin-bottom:8px}input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #a5afa4;border-radius:8px;font:inherit}details{border-bottom:1px solid #cad4cb}summary{cursor:pointer;font-weight:650;padding:18px 0}small{font-weight:400;color:#5b6d60;display:block}article{padding:0 16px 18px}article img{max-width:100%;height:auto}a{color:#24583e}blockquote{margin-inline:0;padding-inline-start:1rem;border-inline-start:2px solid #6a9078}[hidden]{display:none}</style><main><h1>${e(payload.title)}</h1><label for="search">Search this collection</label><input id="search" type="search"><p role="status">${payload.articles.length} pages</p>${cards}</main><script>${shareScript}</script></html>`
}

export function download(text: string, filename: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function compact(value: string | null | undefined): string {
  return value?.replace(/\s+/g, ' ').trim() ?? ''
}

export async function fileCapture(file: File): Promise<Capture> {
  if (file.size > 2 * 1024 * 1024) throw new Error('IMPORT_LIMIT')
  const raw = await file.text()
  const name = file.name.replace(/\.[^.]+$/, '').slice(0, 250)
  let title = name
  let blocks: Block[]
  let omitted = 0
  if (/\.html?$/i.test(file.name)) {
    const template = document.createElement('template')
    template.innerHTML = raw
    const tree = template.content
    title = compact(tree.querySelector('h1,title')?.textContent).slice(0, 250) || name
    tree.querySelectorAll('script,style,nav,header,footer,form,iframe,object,svg,template,title,noscript').forEach((node) => node.remove())
    const main = tree.querySelector('article,main,[role=main]') ?? tree
    omitted = Math.min(600, main.querySelectorAll('img,video,audio').length)
    blocks = [...main.querySelectorAll('h2,h3,h4,p,li,blockquote')].slice(0, 550).flatMap((node) => {
      const text = compact(node.textContent).slice(0, 12000)
      if (!text || node.parentElement?.closest('li,blockquote')) return []
      const kind = /^H/.test(node.tagName) ? 'heading' : node.tagName === 'LI' ? 'bullet' : node.tagName === 'BLOCKQUOTE' ? 'quote' : 'paragraph'
      return [{ kind, text }]
    })
    const fallback = compact(main.textContent).slice(0, 20000)
    if (!blocks.length && fallback) blocks.push({ kind: 'paragraph', text: fallback })
  } else {
    blocks = raw.trim().split(/\r?\n\s*\r?\n/).slice(0, 550).flatMap((value) => {
      const text = compact(value).slice(0, 12000)
      return text ? [{ kind: 'paragraph', text }] : []
    })
  }
  if (!blocks.length) throw new Error('EMPTY_FILE')
  return { title, url: '', source: file.name.slice(0, 300), summary: blocks[0].text.slice(0, 180), blocks, omitted, assets: [] }
}

export function duplicateOf(articles: Article[], candidate: Article): Article | undefined {
  const url = normalizeUrl(candidate.url)
  const text = candidate.blocks.filter((block) => block.kind !== 'image').map((block) => block.text).join(' ').trim()
  return articles.find((article) => (url && normalizeUrl(article.url) === url) ||
    (text && article.blocks.filter((block) => block.kind !== 'image').map((block) => block.text).join(' ').trim() === text))
}
