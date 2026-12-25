/** What visitors search for, and how it is counted, at `<backoffice>/crombolo/api/site-searches`. */
import { base, callerOf } from './api.js'

const json = callerOf('site-searches', { otherwise: 'Site searches could not be loaded.' })

export const searchesHref = () => `${base()}/section/insights/view/searches`

export const readSearches = (query) => json(`?${query}`)
export const clearSearches = () => json('', { method: 'DELETE' })
export const readSearchesSettings = () => json('/settings')
export const saveSearchesSettings = (changes) => json('/settings', { method: 'PUT', body: changes })
