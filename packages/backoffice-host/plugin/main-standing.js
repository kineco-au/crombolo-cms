/**
 * Story 1118: how pages stand in Main and what the person may do to each, read together for all
 * that ask at once, as a tree's rows do, and again whenever something was changed.
 */
import { WORKSPACES_CHANGED, workspacesApi } from './workspace-client.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const AT_ONCE = 50
const GATHERED_FOR_MS = 20

const held = new Map()
const listeners = new Set()
let waiting = new Map()

for (const event of [WORKSPACES_CHANGED, WORKSPACE_CHOSEN])
  globalThis.window?.addEventListener(event, () => {
    held.clear()
    for (const listener of listeners) listener()
  })

async function readTogether() {
  const all = [...waiting]
  waiting = new Map()
  for (let from = 0; from < all.length; from += AT_ONCE) {
    const some = all.slice(from, from + AT_ONCE)
    const { items = [] } = await workspacesApi
      .inMain(some.map(([page]) => page))
      .catch(() => ({ items: [] }))
    const found = new Map(items.map((item) => [item.key.toLowerCase(), item]))
    for (const [page, answer] of some) answer(found.get(page))
  }
}

/** The server's answer for a page; undefined for one Main does not have or the person can't open. */
export function standsInMain(unique) {
  const page = String(unique ?? '').toLowerCase()
  if (!KEY.test(page)) return Promise.resolve(undefined)
  if (!held.has(page))
    held.set(
      page,
      new Promise((resolve) => {
        if (waiting.size === 0) setTimeout(readTogether, GATHERED_FOR_MS)
        waiting.set(page, resolve)
      }),
    )
  return held.get(page)
}

/** Told when an answer may have changed; answers how to stop. */
export function watchMain(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
