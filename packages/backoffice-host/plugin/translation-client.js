/** The translation routes, as the back office asks them (story 585). */
import { apiUrl, callerOf } from './api.js'

const ask = callerOf('translation')
const call = (method, path, body) => ask(`/${path}`, { method, body })

const job = (id) => `jobs/${encodeURIComponent(id)}`

export const readPage = (key) => call('GET', `page?page=${encodeURIComponent(key)}`)
export const markPage = (page, language) => call('POST', 'page/mark', { page, language })
export const readJobs = () => call('GET', 'jobs')
export const readJob = (id) => call('GET', job(id))
export const sendJobs = (order) => call('POST', 'jobs', order)
export const cancelJob = (id) => call('POST', `${job(id)}/cancel`)
export const collectJob = (id) => call('POST', `${job(id)}/collect`)
export const giveFile = (id, file) => call('POST', `${job(id)}/file`, { file })
const previewLinks = callerOf('preview-link')
export const previewPage = ({ document, culture, workspace }) =>
  previewLinks('', { method: 'POST', body: { document, culture, workspace } })
export const fileAddress = (id) => apiUrl('translation', `/${job(id)}/file`)
