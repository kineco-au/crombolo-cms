/**
 * The count on the Inbox's tab (story 595): on this side what waits on the person, on the live
 * side the entries its site last said wait there; and beside it the Releases tab's (story 791). Read again whenever the server, or a screen
 * here, says what waits has changed; the Inbox's own screens follow the same event.
 */
import { liveSiteState } from './live-site.js'
import { RELEASES_CHANGED, RELEASES_EVENT, RELEASES_SECTION, readStuck } from './releases-count.js'

export const INBOX_SECTION = 'Crombolo.Section.Approvals'

/** Raised on the window when what waits on people changed. */
export const INBOX_CHANGED = 'crombolo:inbox-changed'

export const inboxChanged = () => window.dispatchEvent(new Event(INBOX_CHANGED))

const apiBase = () =>
  `${(document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')}/crombolo/api/inbox`

/**
 * What waits on the person: `{ total, items }`, or undefined when it cannot be read.
 *
 * @param {number} [skip]
 * @param {number} [take] 0 only counts
 */
export async function readInbox(skip = 0, take = 25) {
  const response = await fetch(`${apiBase()}?skip=${skip}&take=${take}`, {
    credentials: 'include',
    headers: { accept: 'application/json' },
  }).catch(() => undefined)
  return response?.ok ? response.json() : undefined
}

/**
 * The count a tab shows, or undefined for a section with none.
 *
 * @param {string} alias
 * @param {'here' | 'live'} side
 * @param {{ here?: number, live?: number, releases?: number }} counts
 */
export const sectionCount = (alias, side, counts) =>
  alias === INBOX_SECTION
    ? counts[side]
    : alias === RELEASES_SECTION && side === 'here'
      ? counts.releases
      : undefined

/**
 * Runs `work` at once, then at most once every `ms`, the last call never dropped.
 *
 * @param {() => void} work
 * @param {number} ms
 */
export function atMostEvery(work, ms) {
  let timer
  let again = false
  const run = () => {
    work()
    timer = setTimeout(() => {
      timer = undefined
      if (!again) return
      again = false
      run()
    }, ms)
  }
  return () => {
    if (timer === undefined) run()
    else again = true
  }
}

/** How often, at most, a busy site's changes are read. */
const READ_EVERY_MS = 1000

export const onInit = async (host) => {
  const [{ umbCromboloHooks }, { UMB_MANAGEMENT_API_SERVER_EVENT_CONTEXT }] = await Promise.all([
    import('@umbraco-cms/backoffice/extension-registry'),
    import('@umbraco-cms/backoffice/management-api'),
  ])
  let here
  let releases
  const show = () => window.dispatchEvent(new Event('crombolo:section-counts'))
  umbCromboloHooks.sectionCount = (alias, side) =>
    sectionCount(alias, side, { here, live: liveSiteState.get()?.toReview, releases })
  const read = async () => {
    const inbox = await readInbox(0, 0)
    // A read that failed leaves the count as it was last known.
    if (!inbox) return
    here = inbox.total
    show()
  }
  const readReleases = async () => {
    const stuck = await readStuck()
    if (stuck === undefined) return
    releases = stuck
    show()
  }
  window.addEventListener(INBOX_CHANGED, read)
  window.addEventListener(RELEASES_CHANGED, readReleases)
  liveSiteState.subscribe(show)
  const tell = atMostEvery(inboxChanged, READ_EVERY_MS)
  const tellReleases = atMostEvery(
    () => window.dispatchEvent(new Event(RELEASES_CHANGED)),
    READ_EVERY_MS,
  )
  host.consumeContext(UMB_MANAGEMENT_API_SERVER_EVENT_CONTEXT, (context) => {
    if (!context) return
    host.observe(context.byEventSourcesAndEventTypes(['Crombolo:Inbox'], ['Changed']), tell)
    host.observe(context.byEventSourcesAndEventTypes([RELEASES_EVENT], ['Changed']), tellReleases)
  })
  // Anything missed while the tab slept or its connection was down.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    tell()
    tellReleases()
  })
  await Promise.all([read(), readReleases()])
}
