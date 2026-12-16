/** What visitors search for, and how it is counted, at `<backoffice>/crombolo/api/site-searches`. */
const base = () => {
  const href = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
  return href.replace(/\/$/, '')
}

const json = async (path, init) => {
  const response = await fetch(`${base()}/crombolo/api/site-searches${path}`, {
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
    },
    ...init,
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.title ?? 'Site searches could not be loaded.')
  return body
}

export const searchesHref = () => `${base()}/section/insights/view/searches`

export const readSearches = (query) => json(`?${query}`)
export const clearSearches = () => json('', { method: 'DELETE' })
export const readSearchesSettings = () => json('/settings')
export const saveSearchesSettings = (changes) =>
  json('/settings', { method: 'PUT', body: JSON.stringify(changes) })
