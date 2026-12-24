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
  publishAt?: string
  unpublishAt?: string
}

const utc = (at: string | null | undefined) => (at ? new Date(at).toISOString() : undefined)

/** A schedule's entries as outcomes: each language a time is set for. Pure. */
export function scheduledOutcomes(
  page: { key: string; name: string },
  entries: ReadonlyArray<{
    culture: string | null
    publishTime: string | null
    unpublishTime: string | null
  }>,
): PageOutcome[] {
  return entries.flatMap((e) => {
    const publishAt = utc(e.publishTime)
    const unpublishAt = utc(e.unpublishTime)
    if (!publishAt && !unpublishAt) return []
    return [
      {
        key: page.key,
        name: page.name,
        did: 'scheduled' as const,
        culture: e.culture,
        ...(publishAt ? { publishAt } : {}),
        ...(unpublishAt ? { unpublishAt } : {}),
      },
    ]
  })
}

/**
 * The outcomes as the event lists them, as Main holds them after: a deleted page is only
 * deleted, `changed` only where nothing else was done, a language's last schedule stands,
 * and languages with the same outcome share an entry, in order. Pure.
 */
export function mergedPages(outcomes: readonly PageOutcome[]): MergedPage[] {
  const byPage = new Map<string, PageOutcome[]>()
  for (const o of outcomes) {
    const key = normaliseUuid(o.key)
    const held = byPage.get(key) ?? []
    byPage.set(key, held)
    if (o.did === 'scheduled') {
      const was = held.findIndex((h) => h.did === 'scheduled' && h.culture === o.culture)
      if (was >= 0) held.splice(was, 1)
    }
    held.push(o)
  }
  const out: MergedPage[] = []
  for (const held of byPage.values()) {
    const deleted = held.filter((o) => o.did === 'deleted')
    const others = held.filter((o) => o.did !== 'changed')
    const kept =
      deleted.length > 0 ? deleted.slice(-1) : others.length > 0 ? others : held.slice(-1)
    const entries = new Map<string, MergedPage>()
    for (const o of kept) {
      const slot = `${o.did}|${o.publishAt ?? ''}|${o.unpublishAt ?? ''}`
      const entry = entries.get(slot) ?? {
        key: o.key,
        name: o.name,
        did: o.did,
        ...(o.publishAt ? { publishAt: o.publishAt } : {}),
        ...(o.unpublishAt ? { unpublishAt: o.unpublishAt } : {}),
      }
      entries.set(slot, entry)
      if (o.culture !== null)
        entry.cultures = [...new Set([...(entry.cultures ?? []), o.culture])].sort()
    }
    out.push(...entries.values())
  }
  return out
}
