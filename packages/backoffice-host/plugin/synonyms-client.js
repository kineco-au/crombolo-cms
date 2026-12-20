/** Words that mean the same in site search, at `<backoffice>/crombolo/api/synonyms` (story 596). */
import { coveredFetch } from './covered-fetch.js'
import { workspaceHeaders } from './workspace-client.js'

const base = () => {
  const href = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
  return href.replace(/\/$/, '')
}

const json = async (path = '', method = 'GET', body = undefined) => {
  const response = await coveredFetch(`${base()}/crombolo/api/synonyms${path}`, {
    method,
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...workspaceHeaders(),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const answer = await response.json().catch(() => ({}))
  if (!response.ok)
    throw new Error(answer.detail ?? answer.title ?? 'Synonyms could not be loaded.')
  return answer
}

/** `{ takes }`, false where site search takes none; else the groups and the site's languages. */
export const readSynonyms = () => json()
export const saveSynonyms = ({ id, words, culture }) =>
  id ? json(`/${id}`, 'PUT', { words, culture }) : json('', 'POST', { words, culture })
export const removeSynonyms = (id) => json(`/${id}`, 'DELETE')

/** The Synonyms tab, opened at a phrase searched for. */
export const synonymsHref = (phrase, culture) =>
  `${base()}/section/settings/dashboard/search/synonyms?${new URLSearchParams({
    phrase,
    ...(culture ? { culture } : {}),
  })}`
