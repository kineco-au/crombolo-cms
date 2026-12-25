/**
 * Reads and saves search and sharing at `<backoffice>/crombolo/api/seo/*`. The
 * session cookie carries the auth.
 */
import { callerOf } from '../api.js'
import { coveredFetch } from '../covered-fetch.js'

const json = callerOf('seo', {
  workspace: true,
  send: coveredFetch,
  otherwise: 'Search and sharing could not be loaded.',
})

export const readSettings = () => json('/settings')

export const saveSettings = (changes) => json('/settings', { method: 'PUT', body: changes })

export const readPreview = (documentKey, culture) => {
  const query = new URLSearchParams({ document: documentKey })
  if (culture) query.set('culture', culture)
  return json(`/preview?${query}`)
}

/** Every page of a type's values (story 317): `{ title, description, image, canonical }`. */
export const saveTypeValues = (contentType, seo) =>
  json('/type', { method: 'PUT', body: { contentType, seo } })
