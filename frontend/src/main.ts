import '@fontsource-variable/manrope/wght.css'
import '@fontsource-variable/newsreader/wght.css'
import './styles.css'
import { icon, type Icon } from './icons.ts'
import { translate } from './language.ts'
import { articleStatus, completeness, emptyLibrary, escapeHtml as e, makeArticle, normalizeUrl, readMinutes, safeUrl, SearchIndex, sizeLabel, storageBytes,
  type Article, type Capture, type Collection, type Library, type Sort, type Status } from './model.ts'
import { createPackage, createSharePage, download, duplicateOf, fileCapture, maxImport, packageFor, readPackage, renderBlocks, renderLinks } from './portable.ts'
import { loadLibrary, saveLibrary } from './storage.ts'

type View = 'library' | 'favorites' | 'archive' | `collection:${string}`
const app = document.querySelector<HTMLDivElement>('#app')!
const dialog = document.querySelector<HTMLDialogElement>('#dialog')!
const notice = document.querySelector<HTMLDivElement>('#notice')!
const index = new SearchIndex()
let library = emptyLibrary()
let view: View = 'library'
let status: Status = 'all'
let sort: Sort = 'recent'
let query = ''
let activeId = ''
let navOpen = false
let pending = false
let noticeTimer: ReturnType<typeof setTimeout> | undefined
let writing = false
let bytes = 0
let assets = new Map(library.assets.map((asset) => [asset.digest, asset]))
const t = (key: string) => translate(library.settings.language, key)
const text = (key: string) => e(t(key))
const byId = (id: string) => library.articles.find((article) => article.id === id)
const selectedCollection = () => library.collections.find((collection) => view === `collection:${collection.id}`)
const startingLibrary = () => view === 'library' && !library.articles.length
const statuses: [Status, string][] = [['all', 'All pages'], ['unread', 'Unread'], ['reading', 'Reading'], ['finished', 'Finished']]

function syncDerived(): void {
  assets = new Map(library.assets.map((asset) => [asset.digest, asset]))
  bytes = storageBytes(library)
}

function toast(message: string): void {
  clearTimeout(noticeTimer)
  notice.innerHTML = `${icon('circleCheck', 19)} <span>${text(message)}</span>`
  notice.classList.add('visible')
  noticeTimer = setTimeout(() => notice.classList.remove('visible'), 4300)
}

function errorMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : ''
  const errors: Record<string, string> = {
    STORAGE_LIMIT: 'This change would exceed your storage limit.',
    LIBRARY_CHANGED: 'Your library changed in another tab. Reload and try again.',
    IMPORT_LIMIT: 'The file is too large to process.',
    INVALID_PACKAGE: 'This file could not be imported.',
    BAD_INTEGRITY: 'The package did not pass its integrity check.',
    EMPTY_FILE: 'This file has no readable text.',
    ENGINE_UNAVAILABLE: 'The capture engine is unavailable. You can still import a file.',
    INVALID_URL: 'Please enter a valid public web address.'
  }
  if (error instanceof SyntaxError) return 'This file could not be imported.'
  return errors[code] ?? 'Could not update your library. Try again.'
}

async function update(next: Library): Promise<void> {
  if (writing) throw new Error('WRITE_PENDING')
  writing = true
  try {
    await saveLibrary(next)
    const oldArticles = new Map(library.articles.map((article) => [article.id, article]))
    const nextIds = new Set(next.articles.map((article) => article.id))
    for (const [id] of oldArticles) if (!nextIds.has(id)) index.remove(id)
    for (const article of next.articles) {
      const old = oldArticles.get(article.id)
      if (!old || old.blocks !== article.blocks || old.tags !== article.tags ||
          old.title !== article.title || old.summary !== article.summary) index.add(article)
    }
    library = next
    syncDerived()
  } finally {
    writing = false
  }
}

function updateArticle(article: Article, patch: Partial<Article>): Promise<void> {
  return update({ ...library, articles: library.articles.map((item) => item.id === article.id ? { ...item, ...patch } : item) })
}

function navButton(id: View, label: string, glyph: Icon, count?: number, color?: number): string {
  return `<button class="nav-link ${view === id ? 'selected' : ''}" data-action="view" data-value="${e(id)}" ${view === id ? 'aria-current="page"' : ''}>
    <span class="${color === undefined ? 'nav-icon' : `folder-color color-${color}`}">${icon(glyph, 19)}</span>
    <span class="nav-text">${e(label)}</span>${count === undefined ? '' : `<span class="nav-count">${count}</span>`}</button>`
}

function sidebar(): string {
  const used = Math.min(100, bytes / (library.settings.storageMb * 1048576) * 100)
  const total = library.articles.filter((article) => !article.archived).length
  return `<aside id="library-menu" class="sidebar ${navOpen ? 'nav-open' : ''}" aria-label="${text('Menu')}">
    <button class="brand" type="button" data-action="view" data-value="library" aria-label="PocketWeb">
      <img src="/mark.svg" width="33" height="33" alt=""><span>PocketWeb</span>
    </button>
    <nav class="navigation">
      <div class="nav-label">${text('Library')}</div>
      ${navButton('library', t('All saved'), 'library', total || undefined)}
      ${navButton('favorites', t('Favorites'), 'star')}
      ${navButton('archive', t('Archive'), 'box')}
      <div class="nav-label collections-label">${text('Collections')}</div>
      ${library.collections.map((collection) => navButton(`collection:${collection.id}`, collection.name, 'folder', undefined, collection.color)).join('')}
      <button class="nav-link add-collection" data-action="new-collection">${icon('plus', 19)}<span class="nav-text">${text('New collection')}</span></button>
    </nav>
    <div class="sidebar-footer">
      <button class="nav-link" data-action="import">${icon('upload', 19)}<span class="nav-text">${text('Import')}</span></button>
      <button class="nav-link" data-action="settings">${icon('settings', 19)}<span class="nav-text">${text('Settings')}</span></button>
      <button class="storage" data-action="settings">
        <span class="storage-heading">${icon('disk', 16)}<strong>${text('Local storage')}</strong></span>
        <span class="storage-track"><span style="width:${used}%"></span></span>
        <span class="storage-detail">${sizeLabel(bytes)} / ${library.settings.storageMb} MB</span>
      </button>
    </div>
  </aside>`
}

function topbar(): string {
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'
  return `<header class="topbar">
    <button class="icon-button mobile-menu" data-action="nav" aria-controls="library-menu" aria-expanded="${navOpen}" aria-label="${text('Menu')}">${icon('menu')}</button>
    ${library.articles.length ? `<div class="searchbox">${icon('search',19)}
      <input id="search" type="search" maxlength="180" autocomplete="off" aria-label="${text('Search your library…')}" placeholder="${text('Search your library…')}" value="${e(query)}">
      <button class="icon-button compact clear-search" data-action="clear-search" ${query ? '' : 'hidden'} aria-label="${text('Clear search')}">${icon('close', 15)}</button>
      <kbd ${query ? 'hidden' : ''}>${shortcut}</kbd>
    </div>` : '<span class="mobile-brand">PocketWeb</span>'}
    ${startingLibrary() ? `<span class="device-note">${icon('shield', 17)}${text('Private to this device')}</span>` :
      `<button class="button primary main-save" data-action="save">${icon('plus',19)}<span>${text('Save a page')}</span></button>`}
  </header>`
}

function firstPage(): string {
  return `<section class="first-page" aria-labelledby="first-page-title">
    <div class="first-page-content">
      <h2 id="first-page-title">${text('Save your first page')}</h2>
      <p>${text('Paste a link to an article, recipe, or guide. PocketWeb saves a copy you can read offline.')}</p>
      <form class="quick-save" data-form="save">
        <label for="first-url">${text('Page address')}</label>
        <div class="quick-save-row">
          <div class="input-with-icon">${icon('link', 18)}<input id="first-url" name="url" inputmode="url" autocomplete="url" placeholder="https://" maxlength="4096" required dir="ltr"></div>
          <button class="button primary" type="submit">${text('Save page')}${icon('arrow', 18)}</button>
        </div>
        <p class="form-error" role="alert" hidden></p>
      </form>
      <div class="first-page-actions">
        <button class="text-button" data-action="import">${icon('upload', 16)}${text('Import a file')}</button>
        <button class="text-button" data-action="save">${icon('settings', 16)}${text('Save options')}</button>
      </div>
    </div>
    <div class="pocket-art" aria-hidden="true">
      <div class="pocket-assembly">
        <div class="pocket-back"></div>
        <div class="pocket-sheet"><span></span><i></i></div>
        <div class="pocket-front">${icon('check', 25)}</div>
      </div>
    </div>
  </section>`
}

function resumeReading(): string {
  const current = library.articles.filter((article) => !article.archived && articleStatus(article) === 'reading')
    .sort((a, b) => b.lastRead - a.lastRead)[0]
  if (!current) return ''
  return `<button class="resume-reading" data-action="resume" data-value="${e(current.id)}">
    <span class="resume-icon">${icon('book', 21)}</span>
    <span class="resume-title"><span>${text('Continue reading')}</span><strong>${e(current.title)}</strong></span>
    <span class="resume-progress"><span class="progress-track"><i style="width:${current.progress}%"></i></span>${current.progress}% ${text('read')}</span>
    ${icon('arrow', 18)}
  </button>`
}

function offlineLabel(article: Article): string {
  const health = completeness(article, new Set(assets.keys()))
  const description = health === 'ready' ? 'Offline ready' : health === 'partial' ? 'Partial copy' : 'Missing content'
  return `<span class="offline-label ${health}">${icon(health === 'ready' ? 'circleCheck' : 'file', 15)}${text(description)}</span>`
}

function card(article: Article): string {
  const id = e(article.id)
  const favoriteLabel = article.favorite ? 'Remove from favorites' : 'Add to favorites'
  const firstImage = article.blocks.find((block) => block.kind === 'image')
  const asset = firstImage?.kind === 'image' ? assets.get(firstImage.asset) : undefined
  return `<article class="card ${asset ? 'has-cover' : ''}">
    ${asset ? `<div class="card-cover"><img class="captured-cover" loading="lazy" decoding="async" alt="" src="data:${e(asset.mime)};base64,${e(asset.data)}"></div>` : ''}
    <div class="card-body">
      <div class="card-kicker">
        <span class="card-source">${e(article.source)}</span>
        <button class="icon-button card-star ${article.favorite ? 'is-favorite' : ''}" data-action="favorite" data-value="${id}" aria-label="${text(favoriteLabel)}" aria-pressed="${article.favorite}" title="${text(favoriteLabel)}">${icon('star',18)}</button>
      </div>
      <h3><button data-action="open" data-value="${id}">${e(article.title)}</button></h3>
      ${article.summary ? `<p>${e(article.summary)}</p>` : ''}
      <div class="card-details">${article.tags[0] ? `<span class="tag">${e(article.tags[0])}</span>` : ''}<span class="read-time">${readMinutes(article)} ${text('min read')}</span></div>
      <div class="card-foot">
        ${offlineLabel(article)}
        <button class="icon-button compact" data-action="manage" data-value="${id}" aria-label="${text('Manage page')} · ${e(article.title)}" title="${text('Manage page')}">${icon('dots', 18)}</button>
      </div>
    </div>
  </article>`
}

function scopedArticles(): Article[] {
  if (query.trim()) {
    const matches = index.find(query)
    return library.articles.filter((article) => matches.has(article.id))
  }
  return library.articles.filter((article) => {
    if (view === 'archive') return article.archived
    if (article.archived) return false
    if (view === 'favorites') return article.favorite
    if (view.startsWith('collection:')) return article.collections.includes(view.slice(11))
    return true
  })
}

function list(): string {
  if (startingLibrary()) return firstPage()
  const scoped = scopedArticles()
  const relevant = scoped.filter((article) => status === 'all' || articleStatus(article) === status)
  relevant.sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title) : sort === 'oldest' ? a.savedAt - b.savedAt : b.savedAt - a.savedAt)
  const collection = !query.trim() && selectedCollection()
  const heading = query.trim() ? 'Search results' : 'Saved pages'
  return `${view === 'library' && !query.trim() ? resumeReading() : ''}
    <div class="section-heading"><div class="section-title"><h2>${text(heading)}</h2><span class="page-count">${scoped.length}</span></div>
    ${collection && scoped.length ? `<button class="button secondary" data-action="share-collection">${icon('share',17)}${text('Share collection')}</button>` : ''}</div>
    ${scoped.length ? `<div class="library-tools">
      <div class="filters" role="group" aria-label="${text('Reading')}">
        ${statuses.map(([id, name]) => `<button class="filter ${status === id ? 'active-filter' : ''}" data-action="filter" data-value="${id}" aria-pressed="${status === id}">${text(name)}</button>`).join('')}
      </div>
      <div class="tools-right">
        <label class="sort"><span class="sr-only">${text('Recently saved')}</span><select id="sort">
          ${[['recent', 'Recently saved'], ['oldest', 'Oldest first'], ['title', 'Title A–Z']].map(([value, label]) =>
            `<option value="${value}" ${sort === value ? 'selected' : ''}>${text(label)}</option>`).join('')}
        </select>${icon('chevron', 15)}</label>
        <div class="layout" role="group" aria-label="${text('Grid view')}">
          ${(['grid', 'list'] as const).map((value) => `<button class="icon-button ${library.settings.layout === value ? 'chosen' : ''}" data-action="layout" data-value="${value}" aria-label="${text(value === 'grid' ? 'Grid view' : 'List view')}" aria-pressed="${library.settings.layout === value}">${icon(value, 17)}</button>`).join('')}
        </div>
      </div>
    </div>` : ''}
    ${relevant.length ? `<div class="cards ${library.settings.layout === 'list' ? 'cards-list' : ''}">${relevant.map(card).join('')}</div>` :
      `<div class="empty">${icon(query.trim() ? 'search' : 'book', 38)}<h3>${text('No pages found')}</h3>
      <p>${text(query.trim() || status !== 'all' ? 'Try a different search or filter.' : collection ? 'No pages in this collection yet.' : view === 'favorites' ? 'Star a page to find it here.' : view === 'archive' ? 'Archived pages will appear here.' : 'Pages you save will appear here.')}</p></div>`}`
}

function reader(article: Article): string {
  const url = safeUrl(article.url)
  const finished = articleStatus(article) === 'finished'
  const title = finished ? 'Mark as unread' : 'Mark as finished'
  return `<div class="reader">
    <div class="reader-tools"><button class="button secondary" data-action="back">${icon('back',17)}${text('Back to library')}</button>
      <div class="reader-actions">
        <button class="button secondary" data-action="finished" data-value="${e(article.id)}">${icon('check',18)}${text(title)}</button>
        <button class="icon-button outlined" data-action="favorite" data-value="${e(article.id)}" aria-pressed="${article.favorite}" aria-label="${text(article.favorite ? 'Remove from favorites' : 'Add to favorites')}">${icon('star', 19)}</button>
        <button class="icon-button outlined" data-action="share-article" data-value="${e(article.id)}" aria-label="${text('Share page')}" title="${text('Share page')}">${icon('share',19)}</button>
      </div>
    </div>
    <article class="reading-copy">
      ${article.tags.length ? `<div class="reading-tags">${article.tags.map((tag) => `<span class="tag">${e(tag)}</span>`).join('')}</div>` : ''}
      <h1>${e(article.title)}</h1><p class="reader-summary">${e(article.summary)}</p>
      <div class="reading-meta"><span>${icon('globe',16)}${e(article.source)}</span><span>${readMinutes(article)} ${text('min read')}</span>${offlineLabel(article)}</div>
      ${article.omitted ? `<p class="partial-note">${text('Some media could not be included in this offline copy.')}</p>` : ''}
      <div class="reading-text">${renderBlocks(article.blocks, assets)}${renderLinks(article, t('Links from this page'))}</div>
      ${url ? `<a class="source-link" href="${e(url)}" target="_blank" rel="noreferrer noopener">${icon('globe',18)}${text('Open original website')}</a>` : ''}
    </article></div>`
}

function viewTitle(): string {
  if (view === 'library') return t('Your library')
  if (view === 'favorites') return t('Favorites')
  if (view === 'archive') return t('Archive')
  return selectedCollection()?.name ?? t('Collections')
}

function render(focusSearch = false): void {
  const offset = window.scrollY
  document.documentElement.lang = library.settings.language
  document.documentElement.dir = library.settings.language === 'ar' ? 'rtl' : 'ltr'
  document.title = `PocketWeb — ${viewTitle()}`
  document.querySelector('.skip')!.textContent = t('Skip to library')
  const current = byId(activeId)
  app.innerHTML = `${sidebar()}${navOpen ? '<button class="nav-scrim" data-action="nav" aria-label="' + text('Close') + '"></button>' : ''}
    <div class="workspace">${topbar()}
    <main id="main" tabindex="-1">${current ? reader(current) :
      `<div class="intro"><h1>${e(viewTitle())}</h1></div>
      <section id="results" aria-label="${text('Saved pages')}">${list()}</section>`}</main></div>`
  if (focusSearch) document.querySelector<HTMLInputElement>('#search')?.focus()
  else window.scrollTo(0, offset)
}

function toggleNavigation(): void {
  navOpen = !navOpen
  render()
  const destination = navOpen ? '#library-menu .nav-link[aria-current="page"]' : '.mobile-menu'
  document.querySelector<HTMLElement>(destination)?.focus({ preventScroll: true })
}

function showDialog(title: string, description: string, contents: string, action = '', primary = ''): void {
  dialog.innerHTML = `<form id="dialog-form" data-form="${action}">
    <div class="dialog-head"><h2 id="dialog-title">${text(title)}</h2>
      <button class="icon-button" type="button" data-action="close" aria-label="${text('Close')}">${icon('close')}</button></div>
    ${description ? `<p class="dialog-description">${text(description)}</p>` : ''}
    ${contents}<p class="form-error" role="alert" hidden></p>
    ${primary ? `<div class="dialog-actions"><button class="button secondary" type="button" data-action="close">${text('Cancel')}</button>
      <button class="button primary" type="submit">${text(primary)}</button></div>` : ''}
  </form>`
  dialog.setAttribute('aria-labelledby', 'dialog-title')
  if (navOpen) {
    navOpen = false
    render()
  }
  if (!dialog.open) dialog.showModal()
}

function saveDialog(): void {
  const collection = selectedCollection()
  const address = document.querySelector<HTMLInputElement>('#first-url')?.value ?? ''
  showDialog('Save a page', 'Paste a public link to save a clean, offline copy.',
    `<label class="field"><span>${text('Page address')}</span><span class="input-with-icon">${icon('link',18)}<input name="url" inputmode="url" autocomplete="url" placeholder="https://" maxlength="4096" value="${e(address)}" required autofocus dir="ltr"></span></label>
    ${library.collections.length ? `<label class="field"><span>${text('Add to collection')}</span><select name="collection"><option value="">${text('No collection')}</option>
      ${library.collections.map((item) => `<option value="${e(item.id)}" ${collection?.id === item.id ? 'selected' : ''}>${e(item.name)}</option>`).join('')}</select></label>` : ''}
    <label class="checkbox"><input name="images" type="checkbox">${text('Include images from this site')}</label>
    <p class="privacy-note">${icon('shield',16)}${text('Saving contacts only the website you choose.')}</p>
    <button class="text-button" type="button" data-action="import">${text('Have a file instead?')}</button>`, 'save', 'Save page')
}

function settingsDialog(): void {
  const { downloadMb, storageMb } = library.settings
  showDialog('Settings', 'Your library and preferences are stored in this browser.',
    `<label class="field"><span>${text('Language')}</span><select name="language">
      ${[['en','English'],['es','Español'],['ar','العربية']].map(([value, label]) => `<option value="${value}" ${library.settings.language === value ? 'selected' : ''}>${label}</option>`).join('')}
      </select></label><div class="dual-field">
      <label class="field"><span>${text('Storage limit')} (MB)</span><input name="storage" type="number" min="5" max="100" value="${storageMb}" required></label>
      <label class="field"><span>${text('Download limit per page')} (MB)</span><input name="download" type="number" min="1" max="10" value="${downloadMb}" required></label></div>
      <button class="button secondary" type="button" data-action="export">${icon('offline', 17)}${text('Export library')}</button>`, 'settings', 'Save settings')
}

function collectionDialog(): void {
  showDialog('New collection', 'Give related pages a place of their own.',
    `<label class="field"><span>${text('Collection name')}</span><input name="name" maxlength="80" required autofocus></label>`, 'collection', 'Create collection')
}

function importDialog(): void {
  showDialog('Import a file', 'Bring in a PocketWeb package or a saved HTML or text file.',
    `<label class="field"><span>${text('Choose a file')}</span><input name="file" type="file" accept=".pocketweb,.json,.html,.htm,.txt,.md" required></label>`,
    'import', 'Import')
}

function manageDialog(article: Article): void {
  showDialog('Manage page', article.title, `<input type="hidden" name="id" value="${e(article.id)}">
    <label class="field"><span>${text('Tags, separated by commas')}</span><input maxlength="480" name="tags" value="${e(article.tags.join(', '))}"></label>
    <fieldset><legend>${text('Collections')}</legend>
      ${library.collections.map((item) => `<label class="checkbox"><input name="collections" type="checkbox" value="${e(item.id)}" ${article.collections.includes(item.id) ? 'checked' : ''}>${e(item.name)}</label>`).join('')}
    </fieldset>
    <div class="manage-tools">
      <button class="button secondary" type="button" data-action="share-article" data-value="${e(article.id)}">${icon('share',16)}${text('Share page')}</button>
      <button class="button secondary" type="button" data-action="verify" data-value="${e(article.id)}">${icon('shield',16)}${text('Verify saved copy')}</button>
      <button class="button secondary" type="button" data-action="archive" data-value="${e(article.id)}">${icon('box',16)}${text(article.archived ? 'Restore to library' : 'Archive page')}</button>
      <button class="button secondary danger-text" type="button" data-action="delete" data-value="${e(article.id)}">${icon('trash',16)}${text('Delete page')}</button>
    </div>`, 'manage', 'Save changes')
}

let shareData: ReturnType<typeof packageFor> | undefined

function shareDialog(title: string, articles: Article[], collections: Collection[], page = false): void {
  if (!articles.length) {
    toast('No pages in this collection yet.')
    return
  }
  shareData = packageFor(title, articles, collections, library.assets)
  showDialog(page ? 'Share page' : 'Share collection', 'Anyone can open the HTML file in a browser, even offline. Share content you have permission to redistribute.',
    `<p class="share-title">${e(title)} <span>${articles.length} ${text(articles.length === 1 ? 'page' : 'pages')}</span></p>
    <div class="dialog-actions split"><button class="button secondary" type="button" data-action="download-package">${icon('offline',18)}${text('Download package')}</button>
    <button class="button primary" type="button" data-action="download-html">${icon('share',18)}${text('Download HTML')}</button></div>`)
}

function formError(message: string, container: ParentNode = dialog): void {
  const field = container.querySelector<HTMLElement>('.form-error')
  if (!field) return
  field.hidden = false
  field.textContent = t(message)
}

function mergedAssets(existing: Library['assets'], incoming: Library['assets']): Library['assets'] {
  return [...new Map([...existing, ...incoming].map((asset) => [asset.digest, asset])).values()]
}

function retainedAssets(articles: Article[], values: Library['assets']): Library['assets'] {
  const referenced = new Set(articles.flatMap((article) => article.blocks.flatMap((block) => block.kind === 'image' ? [block.asset] : [])))
  return values.filter((asset) => referenced.has(asset.digest))
}

async function addCapture(capture: Capture, collection: string): Promise<string> {
  const article = makeArticle(capture, library.collections.some((item) => item.id === collection) ? [collection] : [])
  if (duplicateOf(library.articles, article)) return 'This page is already saved.'
  await update({ ...library, articles: [article, ...library.articles], assets: mergedAssets(library.assets, capture.assets) })
  activeId = ''
  view = collection && article.collections.length ? `collection:${collection}` : 'library'
  query = ''
  status = 'all'
  sort = 'recent'
  return 'Page saved for offline reading.'
}

async function importPackage(file: File): Promise<void> {
  if (file.size > maxImport) throw new Error('IMPORT_LIMIT')
  const payload = await readPackage(await file.text())
  const collections = [...library.collections]
  const names = new Map(collections.map((collection) => [collection.name.toLowerCase(), collection.id]))
  const incomingIds = new Map<string, string>()
  for (const item of payload.collections) {
    let id = names.get(item.name.toLowerCase())
    if (!id) {
      if (collections.length >= 100) throw new Error('INVALID_PACKAGE')
      id = crypto.randomUUID()
      collections.push({ ...item, id })
      names.set(item.name.toLowerCase(), id)
    }
    incomingIds.set(item.id, id)
  }
  const articles = [...library.articles]
  for (const item of payload.articles) {
    const remapped = item.collections.flatMap((id) => incomingIds.get(id) ?? [])
    const existing = duplicateOf(articles, item)
    if (existing) {
      const assigned = [...new Set([...existing.collections, ...remapped])]
      articles[articles.indexOf(existing)] = { ...existing, collections: assigned }
    } else {
      if (articles.length >= 3000) throw new Error('INVALID_PACKAGE')
      articles.push({ ...item, id: crypto.randomUUID(), collections: remapped })
    }
  }
  await update({ ...library, collections, articles, assets: retainedAssets(articles, mergedAssets(library.assets, payload.assets)) })
}

async function captureAddress(data: FormData, progress: HTMLButtonElement): Promise<string> {
  let url = String(data.get('url')).trim()
  if (!/^[\w+.-]+:\/\//.test(url) && /^[^/\s]+\.[^/\s]+/.test(url)) url = `https://${url}`
  url = normalizeUrl(url)
  if (!url) throw new Error('INVALID_URL')
  if (library.articles.some((article) => normalizeUrl(article.url) === url)) return 'This page is already saved.'
  progress.innerHTML = `<span class="spinner"></span>${text('Saving page…')}`
  let response: Response
  try {
    response = await fetch('/api/capture', {
      method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', 'X-PocketWeb': '1' },
      body: JSON.stringify({ url, images: data.get('images') === 'on', maxBytes: library.settings.downloadMb * 1048576 }),
      signal: AbortSignal.timeout(55000)
    })
  } catch {
    throw new Error('ENGINE_UNAVAILABLE')
  }
  if (!response.headers.get('Content-Type')?.includes('application/json') || response.status >= 500) throw new Error('ENGINE_UNAVAILABLE')
  const result = await response.json()
  if (!response.ok) {
    formError(typeof result.error === 'string' ? result.error : 'Could not update your library. Try again.', progress.form ?? dialog)
    return ''
  }
  return addCapture(result as Capture, String(data.get('collection') ?? ''))
}

app.addEventListener('input', (event) => {
  const target = event.target
  if (!(target instanceof HTMLInputElement) || target.id !== 'search') return
  query = target.value
  status = 'all'
  if (activeId) {
    activeId = ''
    render(true)
  } else {
    document.querySelector('#results')!.innerHTML = list()
    const empty = !query
    document.querySelector('.clear-search')?.toggleAttribute('hidden', empty)
    document.querySelector('.searchbox kbd')?.toggleAttribute('hidden', !empty)
  }
})

app.addEventListener('change', (event) => {
  const target = event.target
  if (target instanceof HTMLSelectElement && target.id === 'sort') {
    sort = target.value as Sort
    document.querySelector('#results')!.innerHTML = list()
    document.querySelector<HTMLSelectElement>('#sort')?.focus()
  }
})

dialog.addEventListener('cancel', (event) => {
  if (pending) event.preventDefault()
})

async function handleSubmit(event: SubmitEvent): Promise<void> {
  event.preventDefault()
  const form = event.target
  if (!(form instanceof HTMLFormElement) || pending) return
  const data = new FormData(form)
  const action = form.dataset.form
  if (!action) return
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!
  const buttonContent = submit.innerHTML
  const inline = form.classList.contains('quick-save')
  pending = true
  submit.disabled = true
  form.querySelector('.form-error')?.setAttribute('hidden', '')
  try {
    let message = 'Page updated.'
    if (action === 'save') {
      message = await captureAddress(data, submit)
      if (!message) return
    } else if (action === 'collection') {
      const name = String(data.get('name')).trim()
      if (!name || library.collections.length >= 100) throw new Error('INVALID_PACKAGE')
      const found = library.collections.find((collection) => collection.name.toLowerCase() === name.toLowerCase())
      const id = found?.id ?? crypto.randomUUID()
      if (!found) await update({ ...library, collections: [...library.collections, { id, name, color: library.collections.length % 5 }] })
      view = `collection:${id}`
      activeId = query = ''
      status = 'all'
      message = found ? 'Collection saved.' : 'Collection created.'
    } else if (action === 'settings') {
      const language = data.get('language')
      const storageMb = Number(data.get('storage'))
      const downloadMb = Number(data.get('download'))
      if (!Number.isInteger(storageMb) || storageMb < 5 || storageMb > 100 ||
          !Number.isInteger(downloadMb) || downloadMb < 1 || downloadMb > 10) return
      await update({ ...library, settings: { ...library.settings, storageMb, downloadMb, language: language === 'ar' || language === 'es' ? language : 'en' } })
      message = 'Settings saved.'
    } else if (action === 'import') {
      const file = data.get('file')
      if (!(file instanceof File) || !file.size) throw new Error('EMPTY_FILE')
      if (/\.(pocketweb|json)$/i.test(file.name)) {
        await importPackage(file)
        view = 'library'
        activeId = query = ''
        status = 'all'
        message = 'Import complete.'
      } else {
        message = await addCapture(await fileCapture(file), selectedCollection()?.id ?? '')
      }
    } else if (action === 'manage') {
      const article = byId(String(data.get('id')))
      if (!article) return
      const tags = [...new Set(String(data.get('tags')).split(',').map((tag) => tag.trim().slice(0, 48)).filter(Boolean))].slice(0, 20)
      await updateArticle(article, { tags, collections: data.getAll('collections').map(String) })
    } else if (action === 'delete') {
      const id = String(data.get('id'))
      const articles = library.articles.filter((item) => item.id !== id)
      await update({ ...library, articles, assets: retainedAssets(articles, library.assets) })
      if (activeId === id) activeId = ''
      message = 'Page deleted.'
    }
    if (!inline) dialog.close()
    render()
    if (inline) document.querySelector<HTMLElement>('#main')?.focus({ preventScroll: true })
    toast(message)
  } catch (error) {
    formError(errorMessage(error), form)
  } finally {
    pending = false
    submit.disabled = false
    submit.innerHTML = buttonContent
  }
}

dialog.addEventListener('submit', handleSubmit)
app.addEventListener('submit', handleSubmit)

async function actions(event: MouseEvent): Promise<void> {
  const button = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-action]') : null
  if (!button || pending) return
  const action = button.dataset.action
  const value = button.dataset.value ?? ''
  const article = byId(value)
  if (action === 'close') dialog.close()
  if (action === 'nav') toggleNavigation()
  if (action === 'save') saveDialog()
  if (action === 'new-collection') collectionDialog()
  if (action === 'settings') settingsDialog()
  if (action === 'import') importDialog()
  if (action === 'manage' && article) manageDialog(article)
  if (action === 'delete' && article) {
    showDialog('Delete page', 'This removes the saved copy from your library.',
      `<input type="hidden" name="id" value="${e(article.id)}"><p class="share-title">${e(article.title)}</p>`, 'delete', 'Remove')
  }
  if (action === 'view') {
    view = value as View
    activeId = query = ''
    status = 'all'
    navOpen = false
    render()
    window.scrollTo(0, 0)
    document.querySelector<HTMLElement>('#main')?.focus({ preventScroll: true })
  }
  if (action === 'filter') {
    status = value as Status
    document.querySelector('#results')!.innerHTML = list()
    document.querySelector<HTMLElement>(`[data-action="filter"][data-value="${status}"]`)?.focus({ preventScroll: true })
  }
  if (action === 'clear-search') {
    query = ''
    status = 'all'
    render(true)
  }
  if (action === 'layout' && (value === 'grid' || value === 'list')) {
    await update({ ...library, settings: { ...library.settings, layout: value } })
    render()
    document.querySelector<HTMLElement>(`[data-action="layout"][data-value="${value}"]`)?.focus({ preventScroll: true })
  }
  if ((action === 'open' || action === 'resume') && article) {
    if (article.progress < 100) await updateArticle(article, { lastRead: Date.now(), progress: Math.max(1, article.progress) })
    activeId = article.id
    render()
    const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight
    window.scrollTo(0, action === 'resume' ? scrollableHeight * article.progress / 100 : 0)
    document.querySelector<HTMLElement>('#main')?.focus({ preventScroll: true })
  }
  if (action === 'back') {
    activeId = ''
    render()
    window.scrollTo(0, 0)
    document.querySelector<HTMLElement>('#main')?.focus({ preventScroll: true })
  }
  if (action === 'finished' && article) {
    await updateArticle(article, { lastRead: Date.now(), progress: article.progress >= 100 ? 0 : 100 })
    render()
  }
  if (action === 'favorite' && article) {
    await updateArticle(article, { favorite: !article.favorite })
    render()
    const sameButton = [...document.querySelectorAll<HTMLElement>('[data-action="favorite"]')].find((element) => element.dataset.value === article.id)
    sameButton?.focus({ preventScroll: true })
    toast('Favorites updated.')
  }
  if (action === 'archive' && article) {
    await updateArticle(article, { archived: !article.archived })
    dialog.close()
    render()
    toast('Page updated.')
  }
  if (action === 'verify' && article) {
    const payload = packageFor(article.title, [article], [], library.assets)
    const state = completeness(article, new Set(assets.keys()))
    if (state === 'missing') throw new Error('BAD_INTEGRITY')
    await readPackage(await createPackage(payload))
    dialog.close()
    toast(state === 'partial' ? 'Some media could not be included in this offline copy.' : 'The saved text and included images passed verification.')
  }
  if (action === 'share-article' && article) shareDialog(article.title, [article], [], true)
  if (action === 'share-collection') {
    const collection = selectedCollection()
    if (collection) shareDialog(collection.name, scopedArticles(), [collection])
  }
  if (action === 'export') shareDialog(t('Your library'), library.articles, library.collections)
  if ((action === 'download-html' || action === 'download-package') && shareData) {
    const filename = shareData.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80) || 'collection'
    try {
      if (action === 'download-html') download(await createSharePage(shareData), `${filename}.html`, 'text/html')
      else download(await createPackage(shareData), `${filename}.pocketweb`, 'application/json')
    } catch (error) {
      formError(errorMessage(error))
    }
  }
}

function handleClick(event: MouseEvent): void {
  void actions(event).catch((error) => {
    if (dialog.open) formError(errorMessage(error))
    else toast(errorMessage(error))
  })
}

app.addEventListener('click', handleClick)
dialog.addEventListener('click', handleClick)

document.addEventListener('keydown', (event) => {
  if (navOpen && !dialog.open && event.key === 'Escape') {
    event.preventDefault()
    toggleNavigation()
  }
  if (dialog.open || !((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k')) return
  event.preventDefault()
  document.querySelector<HTMLInputElement>('#search')?.focus()
})

let scrollTimer: ReturnType<typeof setTimeout> | undefined
window.addEventListener('scroll', () => {
  if (!activeId) return
  const article = byId(activeId)
  if (!article || article.progress >= 100 || window.scrollY < 100) return
  clearTimeout(scrollTimer)
  scrollTimer = setTimeout(() => {
    if (activeId !== article.id || writing) return
    const range = document.documentElement.scrollHeight - window.innerHeight
    const progress = Math.min(99, Math.round(window.scrollY * 100 / Math.max(range, 1)))
    const current = byId(article.id)
    if (current && progress > current.progress + 3) void updateArticle(current, { progress }).catch(() => {})
  }, 280)
}, { passive: true })

try {
  library = await loadLibrary()
} catch {
  toast('Could not update your library. Try again.')
}
for (const article of library.articles) index.add(article)
syncDerived()
render()

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => {})
}
