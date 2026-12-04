import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve('dist')
const entries = (await readdir(root, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
  .map((entry) => resolve(entry.parentPath, entry.name).slice(root.length))
  .sort()
const revision = createHash('sha256')
for (const entry of entries) revision.update(await readFile(root + entry))
const files = ['/', ...entries]
const worker = `const cacheName = 'pocketweb-shell-${revision.digest('hex').slice(0, 16)}'
const files = new Set(${JSON.stringify(files)})

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([...files])).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name.startsWith('pocketweb-shell-') && name !== cacheName).map((name) => caches.delete(name)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !files.has(url.pathname)) return
  event.respondWith(caches.open(cacheName).then(async (cache) => (await cache.match(url.pathname)) ?? fetch(event.request)))
})
`
await writeFile(resolve(root, 'sw.js'), worker)
