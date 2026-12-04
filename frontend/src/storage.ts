import { emptyLibrary, storageBytes, type Library } from './model.ts'
import { removeStarterContent } from './upgrade.ts'

const capacity = 1048576
let database: Promise<IDBDatabase> | undefined
let currentRevision = 0

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('pocketweb', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('library')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return database
}

export async function loadLibrary(): Promise<Library> {
  const connection = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction('library', 'readwrite')
    const store = transaction.objectStore('library')
    const request = store.get('data')
    let library = emptyLibrary()
    let revision = 0
    request.onsuccess = () => {
      const saved = request.result as { revision: number; library: Library } | undefined
      if (!saved) return
      library = removeStarterContent(saved.library)
      revision = saved.revision
      if (library !== saved.library) store.put({ revision: ++revision, library }, 'data')
    }
    transaction.oncomplete = () => {
      currentRevision = revision
      resolve(library)
    }
    transaction.onabort = () => reject(transaction.error)
    transaction.onerror = () => reject(transaction.error)
  })
}

export async function saveLibrary(library: Library): Promise<void> {
  if (storageBytes(library) > library.settings.storageMb * capacity) {
    throw new Error('STORAGE_LIMIT')
  }
  const connection = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction('library', 'readwrite')
    const store = transaction.objectStore('library')
    const request = store.get('data')
    let changed = false
    request.onsuccess = () => {
      changed = (request.result?.revision ?? 0) !== currentRevision
      if (changed) transaction.abort()
      else store.put({ revision: currentRevision + 1, library }, 'data')
    }
    transaction.oncomplete = () => {
      currentRevision += 1
      resolve()
    }
    transaction.onabort = () => reject(changed ? new Error('LIBRARY_CHANGED') : transaction.error)
    transaction.onerror = () => reject(transaction.error)
  })
}
