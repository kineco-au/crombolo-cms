/**
 * Reads and saves search and sharing at `<backoffice>/crombolo/api/seo/*`. The
 * session cookie carries the auth, as it does for the framework's other plugin
 * endpoints; the base comes from `<base href>` because the backoffice path is
 * configurable.
 */
import { coveredFetch } from '../covered-fetch.js'
import { workspaceHeaders } from '../workspace-client.js'

const base = () => {
  const href = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
  return `${href.replace(/\/$/, '')}/crombolo/api/seo`
}

const json = async (path, init) => {
  const response = await coveredFetch(`${base()}${path}`, {
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...workspaceHeaders(),
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
    },
    ...init,
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok)
    throw new Error(
      body.message ?? body.detail ?? body.title ?? 'Search and sharing could not be loaded.',
    )
  return body
}

export const readSettings = () => json('/settings')

export const saveSettings = (changes) =>
  json('/settings', { method: 'PUT', body: JSON.stringify(changes) })

export const readPreview = (documentKey, culture) => {
  const query = new URLSearchParams({ document: documentKey })
  if (culture) query.set('culture', culture)
  return json(`/preview?${query}`)
}

/** Every page of a type's values (story 317): `{ title, description, image, canonical }`. */
export const saveTypeValues = (contentType, seo) =>
  json('/type', { method: 'PUT', body: JSON.stringify({ contentType, seo }) })
