import { covers, type Library } from './model.ts'

const starterCollections = new Map([
  ['weekend', 'Weekend reads'], ['kitchen', 'In the kitchen'], ['travel', 'Travel plans']
])

export function removeStarterContent(library: Library): Library {
  const articles = library.articles.filter((article) =>
    !(article.source === 'PocketWeb Journal' && !article.url && covers.some((id) => article.id === id && article.cover === id)))
  const usedCollections = new Set(articles.flatMap((article) => article.collections))
  const collections = library.collections.filter((collection) =>
    starterCollections.get(collection.id) !== collection.name || usedCollections.has(collection.id))
  if (articles.length === library.articles.length && collections.length === library.collections.length) return library
  return { ...library, articles, collections }
}
