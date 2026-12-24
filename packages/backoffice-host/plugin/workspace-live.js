/**
 * Story 793: how the page open stands in the tab's workspace, asked once for each and again
 * whenever what the workspace holds may have changed.
 */
import { tabWorkspace, WORKSPACES_CHANGED, workspacesApi } from './workspace-client.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const LIVE_KINDS = ['document', 'element']

const held = new Map()
const listeners = new Set()

for (const event of [WORKSPACES_CHANGED, WORKSPACE_CHOSEN])
  globalThis.window?.addEventListener(event, () => {
    held.clear()
    for (const listener of listeners) listener()
  })

/** The server's answer for a page or Library item; undefined in Main, or for one not saved yet. */
export function liveOf(unique) {
  const workspace = tabWorkspace()?.key
  const page = String(unique ?? '')
  if (!workspace || !KEY.test(page)) return Promise.resolve(undefined)
  const at = `${workspace}/${page}`
  if (!held.has(at))
    held.set(
      at,
      workspacesApi.live(workspace, page).catch(() => undefined),
    )
  return held.get(at)
}

/** Told when an answer may have changed; answers how to stop. */
export function watchLive(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
