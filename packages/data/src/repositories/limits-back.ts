/**
 * Who may see what an undo brings back (story 931): each item's own rule as its change kept it,
 * and a page a draft where that would let anybody more in. docs/changes.md, "Who may see what
 * comes back".
 */
import {
  type MediaPolicy,
  normaliseUuid,
  ObjectTypes,
  SYSTEM_MEDIA_TYPE_KEYS,
} from '@crombolo/core'
import { appendCacheInstruction } from '../cluster.ts'
import type { Db } from '../database.ts'
import { inChunks } from '../read-ahead.ts'
import { DomainRepository } from './domains.ts'
import { type KeptLimits, type KeptMediaRule, mediaRuleOf } from './kept-limits.ts'
import { limitsSince } from './limits-since.ts'
import { MediaAccessRepository } from './media-access.ts'
import { NodeRepository } from './nodes.ts'
import { type PageAccess, PublicAccessRepository } from './public-access.ts'

/** An item an undo brings back, and where to. */
export interface ComingBack {
  key: string
  kind: string
  contentTypeKey?: string | undefined
  parentKey: string | null
  limits: KeptLimits | undefined
  /** Deleted for good, and made again; else it comes out of the recycle bin. */
  madeAgain: boolean
  /** It comes out with what is above it. */
  below?: boolean
}

/** What else the undo does that decides who may see a page. */
export interface AlsoUndone {
  /** Pages it takes away. */
  going?: ReadonlySet<string>
  /** Rules it puts back on pages that stand, null for none. */
  rules?: ReadonlyMap<string, PageAccess | null>
  /** Where it moves pages that stand. */
  moved?: ReadonlyMap<string, string | null>
  /** The change it undoes. */
  change?: string
}

export interface LimitsBack {
  /**
   * Why it is less open than it was: its rule can't be as it was, or its change does not say
   * whether there was one. A page is a draft, a file closed to visitors.
   */
  held?: 'rule' | 'unsure'
  /** The rule to put on it. */
  access?: PageAccess
  media?: {
    rule?: KeptMediaRule
    policies?: { readPolicy: MediaPolicy; writePolicy: MediaPolicy; creator: string | null }
  }
}

const within = (some: readonly string[], all: readonly string[]) => {
  const names = new Set(all.map((name) => name.toLowerCase()))
  return some.every((name) => names.has(name.toLowerCase()))
}

/** Whether a rule lets nobody in that another did not. Pure. */
export const noWiderAccess = (now: PageAccess | null, was: PageAccess): boolean =>
  now !== null &&
  within(now.memberGroups, was.memberGroups) &&
  within(now.memberUserNames, was.memberUserNames)

/** The same of media, to see and to change. Pure. */
export function noWiderMedia(now: KeptMediaRule | null, was: KeptMediaRule): boolean {
  if (!now) return was.publicRead
  const may = (rule: KeptMediaRule, act: 'read' | 'write') => [
    ...rule.groups.filter((g) => g[act]).map((g) => `group:${g.name}`),
    ...rule.members.filter((m) => m[act]).map((m) => `member:${m.key}`),
  ]
  const reads = was.publicRead || (!now.publicRead && within(may(now, 'read'), may(was, 'read')))
  return reads && within(may(now, 'write'), may(was, 'write'))
}

/** How each of these comes back, by its key. */
export async function limitsBack(
  db: Db,
  coming: readonly ComingBack[],
  { going = new Set(), rules = new Map(), moved = new Map(), change }: AlsoUndone = {},
): Promise<Map<string, LimitsBack>> {
  const out = new Map<string, LimitsBack>()
  const of = new Map(coming.map((item) => [normaliseUuid(item.key), item]))
  const nodes = new NodeRepository(db)
  const pageRules = new PublicAccessRepository(db)
  const mediaRules = new MediaAccessRepository(db)

  const asked = coming.flatMap(({ limits }) =>
    limits?.access?.own ? [limits.access.own.loginNode, limits.access.own.errorNode] : [],
  )
  const standing = new Set<string>()
  for (const some of inChunks(new Set(asked.map(normaliseUuid))))
    for (const node of await nodes.byKeys(some))
      if (!node.trashed && node.objectType === ObjectTypes.Document)
        standing.add(normaliseUuid(node.key))
  const isThere = (key: string) =>
    !going.has(normaliseUuid(key)) &&
    (standing.has(normaliseUuid(key)) || of.get(normaliseUuid(key))?.kind === 'document')
  const canBe = (rule: PageAccess) => isThere(rule.loginNode) && isThere(rule.errorNode)

  /** The nearest rule over an item once all is back, asked of each once. */
  const nearest = <T>(own: (key: string) => Promise<T | null>) => {
    const known = new Map<string, Promise<T | null>>()
    const over = (key: string | null): Promise<T | null> => {
      if (key === null) return Promise.resolve(null)
      const found = known.get(key) ?? read(key)
      known.set(key, found)
      return found
    }
    const read = async (key: string): Promise<T | null> => {
      const rule = await own(key)
      if (rule) return rule
      const item = of.get(key)
      if (item) return over(item.parentKey && normaliseUuid(item.parentKey))
      if (moved.has(key)) return over(moved.get(key) ?? null)
      const node = await nodes.byKey(key)
      const parent = node && node.parentId > 0 ? await nodes.byId(node.parentId) : undefined
      return over(parent ? normaliseUuid(parent.key) : null)
    }
    return over
  }

  const pageOver = nearest<PageAccess>(async (key) => {
    const item = of.get(key)
    if (!item) return rules.has(key) ? (rules.get(key) ?? null) : pageRules.ruleOf(key)
    const was = item.limits?.access?.own ?? null
    if (item.madeAgain) return was && canBe(was) ? was : null
    const now = await pageRules.ruleOf(key)
    return was && !noWiderAccess(now, was) && canBe(was) ? was : now
  })
  /** The rules to put on media, found as each is asked of. */
  const mediaSet = new Map<string, KeptMediaRule>()
  const mediaOver = nearest<KeptMediaRule>(async (key) => {
    const item = of.get(key)
    const entry = item?.madeAgain ? undefined : await mediaRules.byNodeKey(key)
    const now = entry ? mediaRuleOf(entry) : null
    const was = item?.limits?.media
    if (!item || !was) return now
    if (was.own && !item.madeAgain && noWiderMedia(now, was.own)) return now
    if (!was.own && (now || !was.above)) return now
    if (!was.own) {
      const above = await mediaOver(item.parentKey && normaliseUuid(item.parentKey))
      if (noWiderMedia(above, was.above as KeptMediaRule)) return null
    }
    // A file has no draft: one whose rule stood on a folder above has it itself from now on.
    const rule = (was.own ?? was.above) as KeptMediaRule
    mediaSet.set(key, rule)
    return rule
  })

  const since = limitsSince(db, change)
  /** Whether one that its change says nothing of may be open to more people than when it went. */
  const mayBeWider = async <T>(
    key: string,
    over: (key: string) => Promise<T | null>,
    noWider: (now: T | null, was: T) => boolean,
  ): Promise<boolean> => {
    const { changed, stoodUnder } = await since(key)
    if (changed) return true
    for (const parent of stoodUnder) {
      const was = await over(parent)
      if (was && !noWider(await over(key), was)) return true
    }
    return false
  }

  for (const [key, item] of of) {
    if (item.kind === 'document') {
      const kept = item.limits?.access
      if (!kept) {
        // One that was below is a draft as it is.
        const wider =
          !item.madeAgain && !item.below && (await mayBeWider(key, pageOver, noWiderAccess))
        out.set(key, item.madeAgain ? { held: 'unsure' } : wider ? { held: 'rule' } : {})
        continue
      }
      const was = kept.own ?? kept.above
      const held = was !== null && !noWiderAccess(await pageOver(key), was)
      const sets =
        kept.own &&
        canBe(kept.own) &&
        (item.madeAgain || !noWiderAccess(await pageRules.ruleOf(key), kept.own))
      out.set(key, {
        ...(held ? { held: 'rule' } : {}),
        ...(sets ? { access: kept.own as PageAccess } : {}),
      })
    } else if (item.kind === 'media') {
      const kept = item.limits?.media
      if (!kept) {
        const file =
          normaliseUuid(item.contentTypeKey ?? '') !== normaliseUuid(SYSTEM_MEDIA_TYPE_KEYS.Folder)
        const closed = { readPolicy: 'none', writePolicy: 'none', creator: null } as const
        const close = file && (item.madeAgain || (await mayBeWider(key, mediaOver, noWiderMedia)))
        out.set(key, close ? { held: 'unsure', media: { policies: closed } } : {})
        continue
      }
      await mediaOver(key)
      const { readPolicy, writePolicy, creator } = kept
      const now = item.madeAgain ? undefined : await mediaRules.itemAccess(key)
      const opened = now && now.readPolicy !== readPolicy && /inherit|public/.test(now.readPolicy)
      const rule = mediaSet.get(key)
      out.set(key, {
        media: {
          ...(rule ? { rule } : {}),
          ...(item.madeAgain || opened ? { policies: { readPolicy, writePolicy, creator } } : {}),
        },
      })
    } else out.set(key, {})
  }
  return out
}

/** Sets who may see items just brought back, in the transaction that brings them. */
export async function putLimits(
  db: Db,
  items: ReadonlyArray<{ key: string; back: LimitsBack; limits?: KeptLimits | undefined }>,
): Promise<void> {
  const access = new PublicAccessRepository(db)
  const domains = new DomainRepository(db)
  const nodes = new NodeRepository(db)
  const told: Record<string, true> = {}
  for (const { key, back, limits } of items) {
    if (back.access) {
      if (!(await access.put(key, back.access)))
        throw new Error(`Who may see ${key} names a page that is not there.`)
      told.publicAccess = true
    }
    if (back.media && (await putMediaLimits(new MediaAccessRepository(db), key, back.media)))
      told.media = true
    if (limits?.domains) {
      const node = await nodes.byKey(key)
      if (node) await domains.putBack(node.id, limits.domains)
      told.domains = true
    }
  }
  if (Object.keys(told).length > 0)
    await appendCacheInstruction(db, { kind: 'content', payload: told })
}

/** The same of a media item made in a workspace, or in Main. Answers whether it set any. */
export async function putMediaLimits(
  access: MediaAccessRepository,
  key: string,
  { rule, policies }: NonNullable<LimitsBack['media']>,
): Promise<boolean> {
  if (rule) await access.save({ nodeKey: key, ...rule })
  if (policies) {
    await access.setItemAccess(key, policies)
    await access.setCreator(key, policies.creator)
  }
  return rule !== undefined || policies !== undefined
}
