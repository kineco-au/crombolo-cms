/**
 * Who may see what a change deletes, kept with it (story 931), so that undoing it opens nothing to
 * more people than before. docs/changes.md, "Who may see what comes back".
 */
import {
  type MediaPolicy,
  type NewMediaRead,
  type NewMediaWrite,
  normaliseUuid,
  ObjectTypes,
} from '@crombolo/core'
import type { Db } from '../database.ts'
import { inChunks } from '../read-ahead.ts'
import { DomainRepository, type KeptDomain } from './domains.ts'
import {
  type MediaAccessEntry,
  type MediaAccessGroup,
  type MediaAccessMember,
  MediaAccessRepository,
  mediaGroupsRenamed,
} from './media-access.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { accessRenamed, type PageAccess, PublicAccessRepository } from './public-access.ts'

/** A media folder's or item's rule, apart from where it stands. */
export interface KeptMediaRule {
  publicRead: boolean
  groups: MediaAccessGroup[]
  members: MediaAccessMember[]
  newRead: NewMediaRead | null
  newWrite: NewMediaWrite | null
  memberTypes: string[]
  memberMaxBytes: number | null
}

/** Who may see an item: its own rule, and the nearest one above it. */
export interface KeptLimits {
  /** A page's. */
  access?: { own: PageAccess | null; above: PageAccess | null }
  /** A media item's or folder's, with its own policies. */
  media?: {
    own: KeptMediaRule | null
    above: KeptMediaRule | null
    readPolicy: MediaPolicy
    writePolicy: MediaPolicy
    creator: string | null
  }
  domains?: KeptDomain[]
  /** It was to be published or taken down by itself, which no undo puts back. */
  scheduled?: true
}

export const mediaRuleOf = (entry: MediaAccessEntry): KeptMediaRule => ({
  publicRead: entry.publicRead,
  groups: entry.groups,
  members: [...(entry.members ?? [])],
  newRead: entry.newRead,
  newWrite: entry.newWrite,
  memberTypes: entry.memberTypes,
  memberMaxBytes: entry.memberMaxBytes,
})

const idsIn = (path: string) =>
  path
    .split(',')
    .map(Number)
    .filter((id) => id > 0)

/**
 * Of these items of Main's, by key. `under` is where one in the recycle bin came from, by its id;
 * `beyond` stands above all of them where nothing on their own paths does.
 */
export async function keptLimits(
  db: Db,
  nodes: readonly NodeRow[],
  { under, beyond }: { under?: ReadonlyMap<number, NodeRow | undefined>; beyond?: KeptLimits } = {},
): Promise<Map<string, KeptLimits>> {
  const out = new Map<string, KeptLimits>()
  const pages = nodes.filter((node) => node.objectType === ObjectTypes.Document)
  const media = nodes.filter((node) => node.objectType === ObjectTypes.Media)
  /** The ids above an item, the nearest first. */
  const above = (node: NodeRow) =>
    (under?.has(node.id)
      ? idsIn(under.get(node.id)?.path ?? '')
      : idsIn(node.path).slice(0, -1)
    ).reverse()
  const onPaths = (some: readonly NodeRow[]) =>
    inChunks(new Set(some.flatMap((node) => [node.id, ...above(node)])))
  const nearest = <T>(node: NodeRow, rules: ReadonlyMap<number, T>, else_: T | null = null) => {
    for (const id of above(node)) if (rules.has(id)) return rules.get(id) as T
    return else_
  }
  if (pages.length > 0) {
    const rules = new Map<number, PageAccess>()
    for (const ids of onPaths(pages))
      for (const [id, rule] of await new PublicAccessRepository(db).rulesOfNodes(ids))
        rules.set(id, rule)
    const domains = await new DomainRepository(db).keptOf(pages.map(({ id }) => id))
    const scheduled = await scheduledAmong(db, pages)
    for (const node of pages) {
      const own = domains.get(node.id)
      out.set(normaliseUuid(node.key), {
        access: {
          own: rules.get(node.id) ?? null,
          above: nearest(node, rules, beyond?.access?.above),
        },
        ...(own ? { domains: own } : {}),
        ...(scheduled.has(node.id) ? { scheduled: true } : {}),
      })
    }
  }
  if (media.length > 0) {
    const access = new MediaAccessRepository(db)
    const rules = new Map<number, KeptMediaRule>()
    for (const ids of onPaths(media))
      for (const entry of await access.ofNodes(ids)) rules.set(entry.nodeId, mediaRuleOf(entry))
    const items = await access.itemsAccess(media.map(({ id }) => id))
    for (const node of media) {
      const item = items.get(node.id)
      out.set(normaliseUuid(node.key), {
        media: {
          own: rules.get(node.id) ?? null,
          above: nearest(node, rules, beyond?.media?.above),
          readPolicy: item?.readPolicy ?? 'inherit',
          writePolicy: item?.writePolicy ?? 'inherit',
          creator: item?.creatorMemberKey ?? null,
        },
      })
    }
  }
  return out
}

async function scheduledAmong(db: Db, nodes: readonly NodeRow[]): Promise<Set<number>> {
  const out = new Set<number>()
  for (const ids of inChunks(new Set(nodes.map(({ id }) => id))))
    for (const row of await db.q
      .selectFrom('content_schedule')
      .select('node_id')
      .where('node_id', 'in', ids)
      .where('workspace_id', 'is', null)
      .execute())
      out.add(Number(row.node_id))
  return out
}

/** Of items just moved to the recycle bin, as they stood where they came from. */
export async function limitsBeforeBin(
  db: Db,
  node: NodeRow,
  from: string | null | undefined,
): Promise<KeptLimits | undefined> {
  const parent = from ? await new NodeRepository(db).byKey(from) : undefined
  const kept = await keptLimits(db, [node], { under: new Map([[node.id, parent]]) })
  return kept.get(normaliseUuid(node.key))
}

/** With its groups by the names `now` gives them, once one is renamed (story 850). Pure. */
export function limitsRenamed(limits: KeptLimits, now: (name: string) => string): KeptLimits {
  const { access, media } = limits
  const page = (rule: PageAccess | null) => rule && accessRenamed(rule, now)
  const file = (rule: KeptMediaRule | null) =>
    rule && { ...rule, groups: mediaGroupsRenamed(rule.groups, now) }
  return {
    ...limits,
    ...(access ? { access: { own: page(access.own), above: page(access.above) } } : {}),
    ...(media ? { media: { ...media, own: file(media.own), above: file(media.above) } } : {}),
  }
}
