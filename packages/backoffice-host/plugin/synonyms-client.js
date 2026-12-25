/** Words that mean the same in site search, at `<backoffice>/crombolo/api/synonyms` (story 596). */
import { base, callerOf } from './api.js'
import { coveredFetch } from './covered-fetch.js'

const call = callerOf('synonyms', {
  workspace: true,
  send: coveredFetch,
  otherwise: 'Synonyms could not be loaded.',
})
const json = (path, method = 'GET', body = undefined) => call(path, { method, body })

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
