/**
 * Story 1154: what the recycle bin's screens ask the server. What is in it comes from the plugin's
 * own route; restoring, deleting and emptying are the Management API's.
 */
import { callerAt, callerOf, managementUrl } from './api.js'
import { coveredFetch } from './covered-fetch.js'
import { binOf, PAGE } from './recycle-bin-list-model.js'
import { WORKSPACES_CHANGED } from './workspace-client.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

const read = callerOf('recycle-bin', { workspace: true })
const write = callerAt(() => managementUrl('/recycle-bin'), {
  workspace: true,
  send: coveredFetch,
})

const at = ({ kind, key, folder }) =>
  `/${binOf(kind).entityType}${folder ? '/folder' : ''}/${encodeURIComponent(key)}`

export const binApi = {
  list: (kind, { search = '', skip = 0 } = {}) =>
    read(`/${kind}?${new URLSearchParams({ search, skip: String(skip), take: String(PAGE) })}`),
  item: (key) => read(`/items/${encodeURIComponent(key)}`),
  /** What restoring it does: where it was, or `to` a place by its key, null for the top level. */
  plan: (key, to) =>
    read(
      `/items/${encodeURIComponent(key)}/restore${to === undefined ? '' : `?to=${encodeURIComponent(to ?? 'top')}`}`,
    ),
  /** Back where it was, or `to` a place by its key, null for the top level. */
  restore: (item, to) =>
    write(`${at(item)}/restore`, {
      method: 'PUT',
      body: to === undefined ? {} : to ? { target: { id: to } } : { target: null, top: true },
    }),
  delete: (item) => write(at(item), { method: 'DELETE' }),
  empty: (kind) => write(`/${binOf(kind).entityType}`, { method: 'DELETE' }),
}

const held = new Map()
const left = new Set()
const listeners = new Set()

for (const event of [WORKSPACES_CHANGED, WORKSPACE_CHOSEN])
  globalThis.window?.addEventListener(event, () => {
    held.clear()
    for (const key of left) held.set(key, undefined)
    left.clear()
    for (const listener of listeners) listener()
  })

/** What the server says of one in the bin, asked once until something changes; undefined for none. */
export function binnedItem(key) {
  if (!held.has(key))
    held.set(
      key,
      binApi.item(key).catch(() => undefined),
    )
  return held.get(key)
}

/** One that has just left the bin: not asked for again when that is told, while its screen is still there. */
export const leftBin = (key) => left.add(key)

/** Told when an answer may have changed; answers how to stop. */
export function watchBin(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
