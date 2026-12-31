/**
 * What the Workspaces place shares between its list, in the sidebar, and what it shows
 * beside it. Which workspace is chosen, and whether it is being published, are in the
 * address (`?workspace=<key>&view=publish`), and so is its page's tab (`&tab=records`), so
 * Back, a reload and a link all come to the same view.
 */
import { CHANGES, WORKSPACES } from './content-strip-items.js'
import { tellWorkspacesChanged } from './workspace-client.js'

const listeners = new Set()

const tell = (what) => {
  for (const listener of listeners) listener(what)
}

/** The key of the workspace the address names, `shared` for Main; none until one is. */
export const chosenWorkspace = () =>
  new URLSearchParams(location.search).get('workspace') ?? undefined

/**
 * What is shown of a workspace besides its page: its changes to read, and its request (story 668).
 * `publish` and `send` are its page at *Scheduling* (story 1116).
 */
const VIEWS = new Set(['publish', 'changes', 'send', 'request'])

export const chosenView = () => {
  const view = new URLSearchParams(location.search).get('view')
  return VIEWS.has(view) ? view : 'info'
}

/** The change whose page is shown at Changes, by id. */
export const chosenChange = () => new URLSearchParams(location.search).get('change') ?? undefined

/** The address of the list of changes. */
export const changesAddress = () => new URL(CHANGES.path, document.baseURI).pathname

/** The page a change's page was opened from, by key, to lead back to it. */
export const changeOpenedFrom = () => new URLSearchParams(location.search).get('from') ?? undefined

/** The address of a change's page, by its id or, not published yet, its workspace's key. */
export const changeAddress = (id, from) =>
  `${changesAddress()}?${new URLSearchParams({ change: id, ...(from ? { from } : {}) })}`

/** What publishing sent for approval, kept in this tab for the page of what was published. */
export const APPROVALS_KEY = 'crombolo.merge.approvals.'

export function keepForApproval(changeId, items = []) {
  try {
    sessionStorage.setItem(`${APPROVALS_KEY}${changeId}`, JSON.stringify(items.map((p) => p.key)))
  } catch {}
}

/** Whether the address is still the Workspaces place, for what was being read as it was left. */
export const atWorkspaces = () => /\/content\/workspaces\/?$/.test(location.pathname)

/** Leads an address a published change had among the workspaces to its page: whether it was one. */
export function leadToChange() {
  const query = new URLSearchParams(location.search)
  const change = query.get('view') === 'published' ? query.get('change') : null
  if (!change || !atWorkspaces()) return false
  showChange(change, true)
  return true
}

/** The address of a workspace's page. */
export const workspaceAddress = (key) => {
  const to = new URL(WORKSPACES.path, document.baseURI)
  to.searchParams.set('workspace', key)
  return `${to.pathname}${to.search}`
}

/** The address of a workspace's *Scheduling*; with `when` `time`, *At a time* is chosen there. */
export const schedulingAddress = (key, when) => {
  const to = new URL(WORKSPACES.path, document.baseURI)
  to.searchParams.set('workspace', key)
  to.searchParams.set('view', 'publish')
  if (when === 'time') to.searchParams.set('when', when)
  return `${to.pathname}${to.search}`
}

/** Whether the address asks for *At a time*. */
export const chosenWhen = () =>
  new URLSearchParams(location.search).get('when') === 'time' ? 'time' : undefined

/** Shows a workspace's *Scheduling*, from any screen. */
export function showScheduling(key, when) {
  go(schedulingAddress(key, when))
}

const go = (address, replace = false) => {
  if (`${location.pathname}${location.search}` !== address)
    history[replace ? 'replaceState' : 'pushState'](null, '', address)
  tell('chosen')
}

/** Shows a change's page. */
export const showChange = (id, replace, from) => go(changeAddress(id, from), replace)

/** Story 1138: the address of the Inbox, and the way there. */
export const inboxAddress = () => new URL('section/inbox/view/items', document.baseURI).pathname
export const showInbox = () => go(inboxAddress())

/** Shows the list of changes. */
export const showChanges = () => go(changesAddress())

/** Story 734: the tab its page shows, Changes or Temporary records. */
export const TABS = ['changes', 'records']

export const chosenTab = () => {
  const tab = new URLSearchParams(location.search).get('tab')
  return TABS.includes(tab) ? tab : 'changes'
}

/** Story 734: shows a tab of a workspace's page, a step Back returns from. */
export function showTab(key, tab) {
  showWorkspace(key, 'info', false, tab)
}

/**
 * Shows a workspace, or its changes, at Workspaces; the tab stays in the workspace it is in.
 * `replace` keeps the step out of the history, for the one first shown.
 */
export function showWorkspace(key, view = 'info', replace = false, tab = 'changes') {
  const to = new URL(WORKSPACES.path, document.baseURI)
  to.searchParams.set('workspace', key)
  if (VIEWS.has(view)) to.searchParams.set('view', view)
  else if (tab !== 'changes' && TABS.includes(tab)) to.searchParams.set('tab', tab)
  const address = `${to.pathname}${to.search}`
  if (`${location.pathname}${location.search}` !== address)
    history[replace ? 'replaceState' : 'pushState'](null, '', address)
  tell('chosen')
}

/** Says a workspace was opened, renamed, deleted or otherwise changed, so the list reads again. */
export function workspacesChanged() {
  tell('changed')
  tellWorkspacesChanged()
}

/** Calls `listener` with `chosen` or `changed`; answers how to stop. */
export function watchWorkspaces(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

window.addEventListener('popstate', () => tell('chosen'))
