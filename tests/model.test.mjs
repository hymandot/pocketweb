import assert from 'node:assert/strict'
import test from 'node:test'
import { SearchIndex, articleStatus, completeness, normalizeUrl, safeUrl } from '../frontend/src/model.ts'
import { sampleLibrary } from './fixtures/starter-library.ts'
import { createPackage, createSharePage, duplicateOf, packageFor, readPackage, renderBlocks } from '../frontend/src/portable.ts'

test('search covers the saved body, accepts partial words and handles accents', () => {
  const { articles } = sampleLibrary()
  const index = new SearchIndex()
  for (const article of articles) index.add(article)
  assert.deepEqual([...index.find('parmes lemón')], ['lemon'])
  assert.deepEqual([...index.find('pagoda')], ['kyoto'])
  index.remove('lemon')
  assert.equal(index.find('parmes').size, 0)
})

test('reading state and completeness reflect progress and missing dependencies', () => {
  const { articles } = sampleLibrary()
  const article = articles[0]
  assert.equal(articleStatus(article), 'reading')
  assert.equal(articleStatus({ ...article, progress: 100 }), 'finished')
  assert.equal(completeness(article, new Set()), 'ready')
  assert.equal(completeness({ ...article, omitted: 1 }, new Set()), 'partial')
  const dependent = { ...article, blocks: [...article.blocks, { kind: 'image', text: 'Cover', asset: 'digest' }] }
  assert.equal(completeness(dependent, new Set()), 'partial')
  assert.equal(completeness(dependent, new Set(['digest'])), 'ready')
})

test('URL normalization and body deduplication avoid duplicate copies', () => {
  const { articles } = sampleLibrary()
  const article = { ...articles[0], url: 'https://example.org/guide?a=1' }
  assert.equal(normalizeUrl('https://example.org/guide?a=1&utm_source=test#step'), article.url)
  assert.equal(safeUrl('file:///tmp/export'), '')
  assert.equal(safeUrl('https://a@example.org/'), '')
  assert.equal(duplicateOf([article], { ...article, url: '', id: 'copy' }), article)
})

test('portable package round-trips and rejects changes', async () => {
  const library = sampleLibrary()
  const payload = packageFor('Travel plans', [library.articles[0]], library.collections, [])
  const manifest = await createPackage(payload)
  assert.equal((await readPackage(manifest)).articles[0].id, 'coast')
  const tampered = JSON.parse(manifest)
  tampered.payload.title = 'Changed'
  await assert.rejects(readPackage(JSON.stringify(tampered)), /BAD_INTEGRITY/)
  const invalid = { ...payload, articles: [{ ...payload.articles[0], blocks: [{ kind: 'unsupported', text: 'text' }] }] }
  await assert.rejects(readPackage(await createPackage(invalid)), /INVALID_PACKAGE/)
})

test('reader and standalone rendering escape captured text and filter sources', async () => {
  const { articles } = sampleLibrary()
  const unsafe = '<script>document.write("captured")</script>'
  const article = { ...articles[0], title: unsafe, url: 'javascript:alert(1)', blocks: [{ kind: 'paragraph', text: unsafe }] }
  assert.doesNotMatch(renderBlocks(article.blocks, new Map()), /<script>/)
  const html = await createSharePage({ title: unsafe, articles: [article], collections: [], assets: [] })
  assert.match(html, /script-src 'sha256-/)
  assert.doesNotMatch(html, /<script>document\.write|javascript:alert/)
  assert.match(html, /&lt;script&gt;/)
})

test('shared HTML rewrites references to articles inside the collection', async () => {
  const { articles } = sampleLibrary()
  const one = {
    ...articles[0], url: 'https://example.org/one',
    links: [{ label: 'Open the recipe', url: 'https://example.org/two#ingredients' }]
  }
  const two = { ...articles[1], url: 'https://example.org/two' }
  const html = await createSharePage({ title: 'Trip recipes', articles: [one, two], collections: [], assets: [] })
  assert.match(html, /href="#page-2" data-local-link/)
  assert.match(html, /<details id="page-2"/)
})

test('import verifies raster data and dependency digests', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT7sAAAAASUVORK5CYII='
  const bytes = Buffer.from(png, 'base64')
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex')
  const { articles } = sampleLibrary()
  const article = { ...articles[0], blocks: [...articles[0].blocks, { kind: 'image', text: 'A cover', asset: hash }] }
  const payload = { title: 'With an image', articles: [article], collections: [], assets: [{ digest: hash, mime: 'image/png', data: png }] }
  assert.equal((await readPackage(await createPackage(payload))).assets[0].digest, hash)
  const missing = { ...payload, assets: [] }
  await assert.rejects(readPackage(await createPackage(missing)), /BAD_INTEGRITY/)
  const changed = { ...payload, assets: [{ ...payload.assets[0], data: 'AA==' }] }
  await assert.rejects(readPackage(await createPackage(changed)), /BAD_INTEGRITY/)
})
