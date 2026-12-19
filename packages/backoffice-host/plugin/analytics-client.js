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

const forWebsite = (website) => (website ? `?website=${encodeURIComponent(website)}` : '')
export const readSetup = () => json('setup')
/** A setup for every website, or for one website by its key. */
export const saveSetup = (setup, website) =>
  json(`setup${forWebsite(website)}`, { method: 'PUT', body: JSON.stringify(setup) })
export const clearSetup = (website) => json(`setup${forWebsite(website)}`, { method: 'DELETE' })
export const checkSetup = () => json('check', { method: 'POST' })
export const readPage = (query) => json(`page?${query}`)
export const readTop = (query) => json(`top?${query}`)
