/**
 * Story 734: a person's temporary records, as their workspace's page and
 * `crombolo workspace records` list them: each record's kind, name and what tells it apart.
 * docs/workspaces.md, "Temporary records".
 */
import type { ScratchKind, ScratchRecord } from '@crombolo/data'
import { type HeldOrder, orderWords } from './scratch-orders.ts'
import type { OwnRecord } from './scratch-own.ts'
import type { ScratchPage } from './site-content.ts'
import type { HeldEntry } from './site-entries.ts'
import type { ScratchMember } from './site-members.ts'

/**
 * Crombolo's own kinds, in the order their toggles are shown; a developer's follow (story 733).
 * An order is one only where the site has a shop, or the list holds one (story 738).
 */
export const SCRATCH_KINDS: readonly ScratchKind[] = ['entry', 'member', 'order', 'page']

export interface ListedRecord {
  /** `entry`, `member`, `order`, `page`, or the kind a developer's own record was kept under. */
  kind: string
  key: string
  name: string
  /** What tells it apart: a member's e-mail address; none for an entry, an order or a page. */
  detail: string | null
  /** Made by the visit, changed, or deleted, from the live site's. */
  state: 'made' | 'changed' | 'deleted'
  madeAt: string
}

const stateOf = (data: { made?: boolean; deleted?: boolean }): ListedRecord['state'] =>
  data.deleted ? 'deleted' : data.made ? 'made' : 'changed'

const pageName = (page: ScratchPage) => {
  const named = page.variants.filter((v) => !v.segment)
  return (named.find((v) => !v.culture) ?? named[0])?.name ?? ''
}

/** A record as it is listed. Pure. */
export function listedRecord(record: ScratchRecord): ListedRecord {
  if (record.kind === 'own') {
    const { kind, key } = record.data as OwnRecord
    return {
      kind,
      key,
      name: key,
      detail: null,
      state: 'made',
      madeAt: record.madeAt.toISOString(),
    }
  }
  const base = { kind: record.kind, key: record.key, madeAt: record.madeAt.toISOString() }
  if (record.kind === 'member') {
    const member = record.data as ScratchMember
    return {
      ...base,
      name: member.name || member.email,
      detail: member.email,
      state: stateOf(member),
    }
  }
  if (record.kind === 'entry')
    return { ...base, name: (record.data as HeldEntry).formName, detail: null, state: 'made' }
  if (record.kind === 'order')
    return { ...base, name: orderWords(record.data as HeldOrder), detail: null, state: 'made' }
  const page = record.data as ScratchPage
  return { ...base, name: pageName(page), detail: null, state: stateOf(page) }
}

/**
 * Every kind a list may be asked for: Crombolo's own, orders where there is a shop, then the
 * developer's it holds. Pure.
 */
export function kindsOf(records: readonly { kind: string }[], shop = false): string[] {
  const held = new Set(records.map((r) => r.kind))
  const own = [...held].filter((kind) => !isCrombolos(kind))
  return [
    ...SCRATCH_KINDS.filter((kind) => kind !== 'order' || shop || held.has(kind)),
    ...own.sort((a, b) => a.localeCompare(b)),
  ]
}

const isCrombolos = (kind: string) => (SCRATCH_KINDS as readonly string[]).includes(kind)

/** How many of each kind a list holds, in the toggles' order; a kind it lacks is left out. Pure. */
export function kindCounts(
  records: readonly { kind: string }[],
): { kind: string; count: number }[] {
  return kindsOf(records)
    .map((kind) => ({
      kind,
      count: records.filter((r) => r.kind === kind).length,
    }))
    .filter((k) => k.count > 0)
}
