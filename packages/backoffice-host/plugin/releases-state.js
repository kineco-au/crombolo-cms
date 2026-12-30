/**
 * What the Releases tab shows, held in its address (story 790): `?release=<key>` for one,
 * `?new=1` for making one, with `&workspace=<key>` ticked, `?scheduled=1` for what has a time,
 * `?published=<page>` for what was published, and the releases not published without any; so Back, a reload and a link all come to the same
 * view.
 */
export const RELEASES_PATH = 'section/releases'

const listeners = new Set()
const tell = () => {
  for (const listener of listeners) listener()
}

/** What the address names. Pure. */
export function chosenRelease(search) {
  const query = new URLSearchParams(search)
  if (query.get('new'))
    return { view: 'new', ...(query.get('workspace') ? { workspace: query.get('workspace') } : {}) }
  const key = query.get('release')
  if (key) return { view: 'release', key }
  if (query.has('scheduled')) return { view: 'scheduled' }
  const page = Number(query.get('published'))
  return query.has('published')
    ? { view: 'published', page: Number.isInteger(page) && page > 0 ? page : 1 }
    : { view: 'list' }
}

/** The address of one, of making one, or of the list. Pure. */
export function releasesHref(to = {}, base = document.baseURI) {
  const url = new URL(RELEASES_PATH, base)
  if (to.key) url.searchParams.set('release', to.key)
  if (to.scheduled) url.searchParams.set('scheduled', '1')
  if (to.published) url.searchParams.set('published', String(to.published))
  if (to.making) url.searchParams.set('new', '1')
  if (to.making && to.workspace) url.searchParams.set('workspace', to.workspace)
  return `${url.pathname}${url.search}`
}

export function showReleases(to = {}, replace = false) {
  const address = releasesHref(to)
  if (`${location.pathname}${location.search}` !== address)
    history[replace ? 'replaceState' : 'pushState'](null, '', address)
  tell()
}

export const showRelease = (key) => showReleases({ key })

/** Says one was made or changed: what shows it reads again. */
export const releasesChanged = () => tell()

/** Calls `listener` when what is shown or what there is changed; answers how to stop. */
export function watchReleases(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

globalThis.window?.addEventListener('popstate', tell)
