/**
 * Story 734: a person's temporary records, as their workspace's page and
 * `crombolo workspace records` list them: each record's kind, name and what tells it apart.
 * docs/workspaces.md, "Temporary records".
 */
import type { ScratchKind, ScratchRecord } from '@crombolo/data'
import type { ScratchPage } from './site-content.ts'
import type { ScratchMember } from './site-members.ts'

/** The kinds a list may hold, in the order their toggles are shown. */
export const SCRATCH_KINDS: readonly ScratchKind[] = ['member', 'page']

export const isScratchKind = (kind: unknown): kind is ScratchKind =>
  typeof kind === 'string' && (SCRATCH_KINDS as readonly string[]).includes(kind)

export interface ListedRecord {
  kind: ScratchKind
  key: string
  name: string
  /** What tells it apart: a member's e-mail address; none for a page. */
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
  const page = record.data as ScratchPage
  return { ...base, name: pageName(page), detail: null, state: stateOf(page) }
}

/** How many of each kind a list holds, in the toggles' order; a kind it lacks is left out. Pure. */
export function kindCounts(
  records: readonly { kind: ScratchKind }[],
): { kind: ScratchKind; count: number }[] {
  return SCRATCH_KINDS.map((kind) => ({
    kind,
    count: records.filter((r) => r.kind === kind).length,
  })).filter((k) => k.count > 0)
}
