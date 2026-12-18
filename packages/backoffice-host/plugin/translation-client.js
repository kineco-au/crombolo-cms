/** The translation routes, as the back office asks them (story 585). */
const base = () =>
  `${(document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')}/crombolo/api/translation`

async function call(method, path, body) {
  const response = await fetch(`${base()}/${path}`, {
    method,
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const answer = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(answer.message ?? `The server answered ${response.status}.`)
  return answer
}

const job = (id) => `jobs/${encodeURIComponent(id)}`

export const readPage = (key) => call('GET', `page?page=${encodeURIComponent(key)}`)
export const markPage = (page, language) => call('POST', 'page/mark', { page, language })
export const readJobs = () => call('GET', 'jobs')
export const readJob = (id) => call('GET', job(id))
export const sendJobs = (order) => call('POST', 'jobs', order)
export const cancelJob = (id) => call('POST', `${job(id)}/cancel`)
export const collectJob = (id) => call('POST', `${job(id)}/collect`)
export const giveFile = (id, file) => call('POST', `${job(id)}/file`, { file })
export const fileAddress = (id) => `${base()}/${job(id)}/file`
