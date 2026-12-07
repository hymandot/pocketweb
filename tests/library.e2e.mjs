import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { sampleLibrary } from './fixtures/starter-library.ts'

const browserPath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome'
const base = process.env.POCKETWEB_URL ?? 'http://127.0.0.1:4317'

async function withBrowser(run) {
  const browser = await chromium.launch({ executablePath: browserPath, headless: true, args: process.env.CI ? ['--no-sandbox'] : [] })
  try { await run(browser) } finally { await browser.close() }
}

async function importArticle(page, title, body) {
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByLabel('Choose a file').setInputFiles({
    name: 'reading.html', mimeType: 'text/html',
    buffer: Buffer.from(`<main><h1>${title}</h1>${body}</main>`)
  })
  await page.getByRole('dialog').getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByRole('button', { name: title, exact: true }).waitFor()
}

const recipeTitle = 'Lemony weeknight pasta'
const recipeBody = '<h2>What you need</h2><p>Spaghetti, grated Parmesan, lemon zest, and a small handful of basil.</p>'

test('a new library stays empty until the user adds a collection or page', async () => {
  await withBrowser(async (browser) => {
    const page = await browser.newPage()
    await page.goto(base)
    await page.getByRole('heading', { name: 'Save your first page' }).waitFor()
    assert.equal(await page.locator('.card, [data-value^="collection:"]').count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Offline ready', exact: true }).count(), 0)
    await page.getByLabel('Page address').fill('https://example.org/reading')
    await page.getByRole('button', { name: 'Save options' }).click()
    const saveDialog = page.getByRole('dialog')
    assert.equal(await saveDialog.getByLabel('Page address').inputValue(), 'https://example.org/reading')
    await saveDialog.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('button', { name: 'New collection' }).click()
    await page.getByLabel('Collection name').fill('My reading list')
    await page.getByRole('button', { name: 'Create collection' }).click()
    await page.getByRole('heading', { name: 'My reading list' }).waitFor()
    await page.reload()
    await page.getByRole('heading', { name: 'Save your first page' }).waitFor()
    assert.deepEqual(await page.locator('[data-value^="collection:"] .nav-text').allTextContents(), ['My reading list'])
    assert.equal(await page.locator('.card').count(), 0)
  })
})

test('an upgrade removes the starter selection and preserves personal reading', async () => {
  await withBrowser(async (browser) => {
    const page = await browser.newPage()
    await page.goto(base)
    await page.getByRole('heading', { name: 'Your library' }).waitFor()
    const legacy = sampleLibrary()
    legacy.articles.push({
      ...legacy.articles[1], id: 'e0bb2a40-2775-4132-a359-ec4d77420585', title: 'My saved recipe',
      url: 'https://example.org/recipe', source: 'example.org', cover: undefined, favorite: true
    })
    legacy.collections.push({ id: '0d3a89fe-9a1c-46f6-be37-50d22c78132e', name: 'My collection', color: 0 })
    await page.evaluate((library) => new Promise((resolve, reject) => {
      const request = indexedDB.open('pocketweb', 1)
      request.onsuccess = () => {
        const database = request.result
        const transaction = database.transaction('library', 'readwrite')
        transaction.objectStore('library').put({ revision: 7, library }, 'data')
        transaction.oncomplete = () => { database.close(); resolve() }
        transaction.onabort = () => reject(transaction.error)
      }
      request.onerror = () => reject(request.error)
    }), legacy)
    await page.reload()
    await page.getByRole('button', { name: 'My saved recipe', exact: true }).waitFor()
    assert.deepEqual(await page.locator('[data-value^="collection:"] .nav-text').allTextContents(), ['In the kitchen', 'My collection'])
    assert.equal(await page.locator('.card').count(), 1)
    await page.getByRole('button', { name: 'In the kitchen', exact: true }).click()
    await page.getByRole('button', { name: 'My saved recipe', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Remove from favorites' }).click()
    await page.getByRole('button', { name: 'Add to favorites' }).waitFor()
    await page.reload()
    await page.getByRole('button', { name: 'Add to favorites' }).waitFor()
    assert.equal(await page.locator('.card').count(), 1)
  })
})

test('library, filters, search, reader and favorites persist', async () => {
  await withBrowser(async (browser) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
    await page.goto(base)
    await page.getByRole('heading', { name: 'Your library' }).waitFor()
    await importArticle(page, recipeTitle, recipeBody)
    await importArticle(page, 'Weekend walk', '<p>Follow the river path to a shady picnic spot.</p>')
    await page.getByRole('button', { name: 'Unread', exact: true }).click()
    assert.equal(await page.locator('.card').count(), 2)
    await page.getByRole('searchbox').fill('Parmesan')
    assert.equal(await page.locator('.card').count(), 1)
    await page.getByRole('button', { name: 'Lemony weeknight pasta', exact: true }).click()
    await page.getByRole('heading', { name: 'What you need' }).waitFor()
    await page.getByRole('button', { name: 'Add to favorites' }).click()
    await page.getByRole('button', { name: 'Remove from favorites' }).waitFor()
    await page.getByRole('button', { name: 'Mark as finished' }).click()
    await page.getByRole('button', { name: 'Mark as unread' }).waitFor()
    await page.reload()
    await page.getByRole('button', { name: 'Favorites', exact: true }).click()
    await page.getByRole('button', { name: 'Lemony weeknight pasta', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Finished', exact: true }).click()
    assert.equal(await page.locator('.card').count(), 1)
  })
})

test('import, collection organization, standalone sharing and package import', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pocketweb-e2e-'))
  try {
    await withBrowser(async (browser) => {
      const context = await browser.newContext()
      const page = await context.newPage()
      await page.goto(base)
      await page.getByRole('button', { name: 'New collection' }).click()
      await page.getByLabel('Collection name').fill('Weekend cooking')
      await page.getByRole('button', { name: 'Create collection' }).click()
      await page.getByRole('button', { name: 'Import', exact: true }).click()
      await page.getByLabel('Choose a file').setInputFiles({
        name: 'market-dinner.html', mimeType: 'text/html',
        buffer: Buffer.from('<main><h1>Market dinner</h1><p>Roast squash with rosemary.</p><script>window.captured=true</script></main>')
      })
      await page.getByRole('dialog').getByRole('button', { name: 'Import', exact: true }).click()
      await page.getByRole('button', { name: 'Market dinner', exact: true }).waitFor()
      await page.getByRole('button', { name: 'Share collection' }).click()
      const html = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download HTML' }).click()
      ]).then(([file]) => file)
      const htmlPath = join(directory, html.suggestedFilename())
      await html.saveAs(htmlPath)
      const bundle = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download package' }).click()
      ]).then(([file]) => file)
      const bundlePath = join(directory, bundle.suggestedFilename())
      await bundle.saveAs(bundlePath)

      const recipient = await browser.newContext({ offline: true })
      const offline = await recipient.newPage()
      await offline.goto(pathToFileURL(htmlPath).href)
      await offline.getByRole('heading', { name: 'Weekend cooking' }).waitFor()
      await offline.getByText('Market dinner').click()
      await offline.getByText('Roast squash with rosemary.').waitFor()
      assert.equal(await offline.evaluate(() => window.captured), undefined)
      await offline.getByRole('searchbox').fill('missing phrase')
      await offline.getByText('0 of 1 pages').waitFor()

      await recipient.setOffline(false)
      await offline.goto(base)
      await offline.getByRole('button', { name: 'Import', exact: true }).click()
      await offline.getByLabel('Choose a file').setInputFiles(bundlePath)
      await offline.getByRole('dialog').getByRole('button', { name: 'Import', exact: true }).click()
      await offline.getByRole('button', { name: 'Weekend cooking', exact: true }).click()
      await offline.getByRole('button', { name: 'Market dinner', exact: true }).waitFor()
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('mobile layout, Arabic RTL and offline reload', async () => {
  await withBrowser(async (browser) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const page = await context.newPage()
    await page.goto(base)
    const menu = page.getByRole('button', { name: 'Menu' })
    await menu.focus()
    await page.keyboard.press('Enter')
    assert.equal(await menu.getAttribute('aria-expanded'), 'true')
    assert.equal(await page.locator(':focus').getAttribute('aria-current'), 'page')
    await page.keyboard.press('Escape')
    assert.equal(await menu.getAttribute('aria-expanded'), 'false')
    assert.equal(await menu.evaluate((element) => element === document.activeElement), true)
    await menu.click()
    await importArticle(page, recipeTitle, recipeBody)
    await page.getByRole('button', { name: 'Menu' }).click()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByLabel('Language').selectOption('ar')
    await page.getByRole('button', { name: 'Save settings' }).click()
    await page.getByRole('heading', { name: 'مكتبتك' }).waitFor()
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
    await context.setOffline(true)
    await page.reload()
    await page.getByRole('heading', { name: 'مكتبتك' }).waitFor()
    await page.getByRole('button', { name: 'Lemony weeknight pasta', exact: true }).click()
    await page.getByRole('heading', { name: 'What you need' }).waitFor()
  })
})

test('the save form shows a useful response for a restricted address', async () => {
  await withBrowser(async (browser) => {
    const page = await browser.newPage()
    await page.goto(base)
    await page.getByLabel('Page address').fill('http://127.0.0.1/')
    await page.getByRole('button', { name: 'Save page', exact: true }).click()
    await page.getByRole('alert').getByText('Only public websites can be saved.').waitFor()
  })
})

if (process.env.POCKETWEB_E2E_CAPTURE_URL) {
  test('saves a public page through Rust and finds it offline', async () => {
    await withBrowser(async (browser) => {
      const context = await browser.newContext()
      const page = await context.newPage()
      await page.goto(base)
      await page.getByLabel('Page address').fill(process.env.POCKETWEB_E2E_CAPTURE_URL)
      await page.getByRole('button', { name: 'Save page', exact: true }).click()
      await page.getByRole('status').getByText('Page saved for offline reading.').waitFor({ timeout: 50000 })
      const saved = await page.locator('.card h3 button').first().textContent()
      assert.ok(saved)
      await page.evaluate(async () => { await navigator.serviceWorker.ready })
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
      await context.setOffline(true)
      await page.reload()
      await page.getByRole('searchbox').fill(saved)
      await page.getByRole('button', { name: saved, exact: true }).click()
      await page.getByRole('heading', { name: saved, exact: true }).waitFor()
      assert.ok((await page.locator('.reading-text').textContent()).trim().length > 0)
    })
  })
}
