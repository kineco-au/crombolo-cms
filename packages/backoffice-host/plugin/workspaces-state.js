/**
 * What the Workspaces place shares between its list, in the sidebar, and what it shows
 * beside it. Which workspace is chosen, and whether it is being published, are in the
 * address (`?workspace=<key>&view=publish`), and so is its page's tab (`&tab=records`), so
 * Back, a reload and a link all come to the same view.
 */
import { WORKSPACES } from './content-strip-items.js'
import { tellWorkspacesChanged } from './workspace-client.js'

const listeners = new Set()

const tell = (what) => {
  for (const listener of listeners) listener(what)
}

/** The key of the workspace the address names, `shared` for Main; none until one is. */
export const chosenWorkspace = () =>
  new URLSearchParams(location.search).get('workspace') ?? undefined

/**
 * What is shown of a workspace besides its page: its changes to read, its summary once published,
 * and its request (story 668). `publish` and `send` are its page at *Scheduling* (story 1116).
 */
const VIEWS = new Set(['publish', 'changes', 'published', 'send', 'request'])

export const chosenView = () => {
  const view = new URLSearchParams(location.search).get('view')
  return VIEWS.has(view) ? view : 'info'
}

/**
 * Shows a workspace, its merge or its changes, at Workspaces; the tab stays in the workspace it is
 * in. `replace` keeps the step out of the history, for the one first shown.
 */
/** The merge a summary is shown for: its recorded change, by id. */
export const chosenChange = () => new URLSearchParams(location.search).get('change') ?? undefined

/** The address of a past merge's summary, by the change it was recorded as. */
export const mergedAddress = (changeId) => {
  const to = new URL(WORKSPACES.path, document.baseURI)
  to.searchParams.set('view', 'published')
  to.searchParams.set('change', changeId)
  return `${to.pathname}${to.search}`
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

const go = (address) => {
  if (`${location.pathname}${location.search}` !== address) history.pushState(null, '', address)
  tell('chosen')
}

/** Shows a past merge's summary. */
export function showMerged(changeId) {
  go(mergedAddress(changeId))
}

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
