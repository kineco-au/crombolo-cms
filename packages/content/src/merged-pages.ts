/**
 * Story 783: what a workspace's merge did to each page, as its `WorkspacePublished` event says it.
 */
import { normaliseUuid } from '@crombolo/core'
import type { MergedPage } from '@crombolo/data'

/** One thing a merge did to a page, in one language or none, as it did it. */
export interface PageOutcome {
  key: string
  name: string
  did: MergedPage['did']
  culture: string | null
}

/**
 * The outcomes as the event lists them, as Main holds them after: a deleted page is only
 * deleted, `changed` and `sorted` only where nothing else was done,
 * and languages with the same outcome share an entry, in order. Pure.
 */
export function mergedPages(outcomes: readonly PageOutcome[]): MergedPage[] {
  const byPage = new Map<string, PageOutcome[]>()
  for (const o of outcomes) {
    const key = normaliseUuid(o.key)
    const held = byPage.get(key) ?? []
    byPage.set(key, held)
    held.push(o)
  }
  const out: MergedPage[] = []
  for (const held of byPage.values()) {
    const deleted = held.filter((o) => o.did === 'deleted')
    const others = held.filter((o) => o.did !== 'changed' && o.did !== 'sorted')
    const changed = held.filter((o) => o.did === 'changed')
    const kept =
      deleted.length > 0
        ? deleted.slice(-1)
        : others.length > 0
          ? others
          : (changed.length > 0 ? changed : held).slice(-1)
    const entries = new Map<string, MergedPage>()
    for (const o of kept) {
      const entry = entries.get(o.did) ?? {
        key: o.key,
        name: o.name,
        did: o.did,
      }
      entries.set(o.did, entry)
      if (o.culture !== null)
        entry.cultures = [...new Set([...(entry.cultures ?? []), o.culture])].sort()
    }
    out.push(...entries.values())
  }
  return out
}
