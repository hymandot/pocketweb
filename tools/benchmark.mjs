import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { setTimeout as wait } from 'node:timers/promises'
import { completeness, makeArticle, storageBytes } from '../frontend/src/model.ts'
import { duplicateOf } from '../frontend/src/portable.ts'
import { sampleLibrary } from '../tests/fixtures/starter-library.ts'

const binary = process.env.POCKETWEB_BINARY ?? 'target/release/pocketweb'
const browserPath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome'
const targets = process.argv.slice(2)
const start = performance.now()
const engine = spawn(binary, ['--port', '0'])
const exit = once(engine, 'exit')
let browser

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

async function rss(pid) {
  try {
    const status = await readFile(`/proc/${pid}/status`, 'utf8')
    return Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0) / 1024
  } catch {
    return 0
  }
}

try {
  const [line] = await Promise.race([once(engine.stdout, 'data'), exit.then(() => { throw Error('Engine stopped') })])
  const base = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
  if (!base) throw Error('Engine did not report its address')
  for (let attempt = 0; attempt < 20; attempt++) {
    const response = await fetch(base + '/api/health').catch(() => undefined)
    if (response?.ok) break
    if (attempt === 19) throw Error('Engine did not become ready')
    await wait(25)
  }
  const startupMs = performance.now() - start
  const args = ['--disable-gpu']
  if (process.env.CI) args.push('--no-sandbox')
  browser = await chromium.launch({ executablePath: browserPath, headless: true, args })
  const browserSession = await browser.newBrowserCDPSession()
  const renderMs = []
  const heap = []
  let chromeRss
  for (let run = 0; run < 5; run++) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    const page = await context.newPage()
    const session = await context.newCDPSession(page)
    await session.send('Performance.enable')
    await page.goto(base)
    await page.getByRole('heading', { name: 'Your library' }).waitFor()
    renderMs.push(await page.evaluate(() => performance.now()))
    const { metrics } = await session.send('Performance.getMetrics')
    heap.push((metrics.find((metric) => metric.name === 'JSHeapUsedSize')?.value ?? 0) / 1048576)
    if (run === 4) {
      const { processInfo } = await browserSession.send('SystemInfo.getProcessInfo')
      chromeRss = (await Promise.all(processInfo.map(({ id }) => rss(id)))).reduce((sum, size) => sum + size, 0)
    }
    await context.close()
  }

  const library = sampleLibrary()
  const candidate = { ...library.articles[0], id: 'duplicate-probe' }
  const baselineBytes = storageBytes(library)
  const duplicateSuppressed = Boolean(duplicateOf(library.articles, candidate))
  const captureResults = []
  for (const url of targets) {
    const started = performance.now()
    try {
      const response = await fetch(base + '/api/capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PocketWeb': '1' },
        body: JSON.stringify({ url, images: true, maxBytes: 5242880 }),
        signal: AbortSignal.timeout(50000)
      })
      const body = await response.json()
      const state = response.ok
        ? completeness(makeArticle(body), new Set(body.assets.map(({ digest }) => digest)))
        : null
      captureResults.push({ url, status: response.status, offline: state, elapsedMs: Math.round(performance.now() - started), error: body.error })
    } catch (error) {
      captureResults.push({ url, error: error.message, elapsedMs: Math.round(performance.now() - started) })
    }
  }

  console.log(JSON.stringify({
    engineStartupMs: Math.round(startupMs),
    engineRssMiB: Number((await rss(engine.pid)).toFixed(1)),
    firstLibraryRenderMedianMs: Math.round(median(renderMs)),
    rendererHeapMedianMiB: Number(median(heap).toFixed(2)),
    summedChromeRssMiB: Number(chromeRss.toFixed(1)),
    sampleOfflineReady: library.articles.filter((article) => completeness(article, new Set()) === 'ready').length,
    sampleArticles: library.articles.length,
    sampleStorageBytes: baselineBytes,
    duplicateSuppressed,
    duplicateExtraBytesAvoided: duplicateSuppressed
      ? storageBytes({ ...library, articles: [...library.articles, candidate] }) - baselineBytes
      : 0,
    captureSuccesses: captureResults.filter((result) => result.offline).length,
    captureAttempts: captureResults.length,
    captureResults
  }, null, 2))
} finally {
  await browser?.close()
  engine.kill()
  await exit
}
