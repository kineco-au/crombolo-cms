/** The analytics tool's setup and figures (story 602), at `<backoffice>/crombolo/api/analytics`. */
const base = () => {
  const href = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
  return href.replace(/\/$/, '')
}

const json = async (path, init) => {
  const response = await fetch(`${base()}/crombolo/api/analytics/${path}`, {
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
    },
    ...init,
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.title ?? 'Analytics could not be loaded.')
  return body
}

export const topPagesHref = () => `${base()}/section/insights/view/top-pages`

/** A page's Analytics tab, in the language it was found in. */
export const pageAnalyticsHref = (key, culture) =>
  `${base()}/section/content/workspace/document/edit/${key}/${encodeURIComponent(culture ?? 'invariant')}/view/analytics`

let asked
/** Whether a tool is set up and searches are counted; asked once a page load. */
export const analyticsStatus = () => {
  asked ??= json('status').catch(() => ({ setUp: false, searches: true }))
  return asked
}
/** Forgets the status, after Settings changes it. */
export const statusChanged = () => {
  asked = undefined
}

export const readSetup = () => json('setup')
/** A tool's IDs; none given clears its connection. */
export const saveConnection = (tool, body) =>
  json(`connections/${encodeURIComponent(tool)}`, { method: 'PUT', body: JSON.stringify(body) })
/** The tool that counts, and the websites counted, as `{ tool, websites: { [key]: counted } }`. */
export const saveCounting = (body) =>
  json('counting', { method: 'PUT', body: JSON.stringify(body) })
export const checkConnection = (tool) =>
  json(`check?${new URLSearchParams({ tool })}`, { method: 'POST' })
export const readPage = (query) => json(`page?${query}`)
export const readTop = (query) => json(`top?${query}`)
