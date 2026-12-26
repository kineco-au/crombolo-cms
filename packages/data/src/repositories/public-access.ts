/**
 * Which pages are protected, and by what.
 *
 * An entry protects the page it names *and everything below it*, so the render
 * path asks "is anything on this node's ancestor path protected?" — which is
 * `entryFor`, resolved against `node.path` rather than by walking parents.
 *
 * Rules are names, not keys: a member group's name or a member's username, as
 * Umbraco stores them, because that is what a signed-in member carries.
 */

import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { Locks } from '../locks.ts'
import { inChunks } from '../read-ahead.ts'
import { NodeRepository } from './nodes.ts'

export const MEMBER_GROUP_RULE = 'MemberRole'
export const MEMBER_USERNAME_RULE = 'MemberUsername'

export interface PublicAccessEntry {
  key: string
  /** The protected page. */
  nodeKey: string
  loginNodeKey: string
  errorNodeKey: string
  memberGroupNames: string[]
  memberUserNames: string[]
}

export interface PublicAccessInput {
  nodeKey: string
  loginNodeKey: string
  errorNodeKey: string
  memberGroupNames: readonly string[]
  memberUserNames: readonly string[]
}

/**
 * A page's rule as it moves with the page (story 460): its sign-in and error pages by key,
 * who may see it by name. A workspace holds one, a change carries one.
 */
export interface PageAccess {
  loginNode: string
  errorNode: string
  memberGroups: string[]
  memberUserNames: string[]
}

/** A rule in one shape, keys normalised and names sorted, so two compare by their JSON. Pure. */
export function pageAccess(rule: {
  loginNode: string
  errorNode: string
  memberGroups?: readonly string[]
  memberUserNames?: readonly string[]
}): PageAccess {
  const names = (list: readonly string[] | undefined) =>
    [...new Set((list ?? []).filter((n) => n.trim() !== ''))].sort()
  return {
    loginNode: normaliseUuid(rule.loginNode),
    errorNode: normaliseUuid(rule.errorNode),
    memberGroups: names(rule.memberGroups),
    memberUserNames: names(rule.memberUserNames),
  }
}

/**
 * Story 850: a rule's groups each by the name `now` gives it, once each. The same rule where none
 * changes. Pure.
 */
export function accessRenamed(rule: PageAccess, now: (name: string) => string): PageAccess {
  if (rule.memberGroups.every((name) => now(name) === name)) return rule
  return pageAccess({ ...rule, memberGroups: groupsRenamed(rule.memberGroups, now) })
}

/** Names by the ones `now` gives them; two that come to differ only in case are one. Pure. */
export function groupsRenamed(names: readonly string[], now: (name: string) => string): string[] {
  const out = new Map<string, string>()
  for (const name of names) {
    const next = now(name)
    if (next !== name || !out.has(next.toLowerCase())) out.set(next.toLowerCase(), next)
  }
  return [...out.values()]
}

/** An entry's rule, as a page carries it. Pure. */
export const accessOfEntry = (entry: PublicAccessEntry): PageAccess =>
  pageAccess({
    loginNode: entry.loginNodeKey,
    errorNode: entry.errorNodeKey,
    memberGroups: entry.memberGroupNames,
    memberUserNames: entry.memberUserNames,
  })

/** A workspace's stored rule: undefined where it set none, `null` where it removed Main's. Pure. */
export function storedAccess(text: string | null | undefined): PageAccess | null | undefined {
  if (text === null || text === undefined) return undefined
  const parsed = JSON.parse(text) as PageAccess | null
  return parsed === null ? null : pageAccess(parsed)
}

interface EntryRow {
  id: number
  node_id: number
  key: string
  node_key: string
  login_key: string
  error_key: string
}

const entries = (db: Db) =>
  db.q
    .selectFrom('public_access as a')
    .innerJoin('node as n', 'n.id', 'a.node_id')
    .innerJoin('node as l', 'l.id', 'a.login_node_id')
    .innerJoin('node as e', 'e.id', 'a.error_node_id')
    .select([
      'a.id',
      'a.node_id',
      'a.key',
      'n.unique_id as node_key',
      'l.unique_id as login_key',
      'e.unique_id as error_key',
    ])

export class PublicAccessRepository {
  #db: Db
  #nodes: NodeRepository

  constructor(db: Db) {
    this.#db = db
    this.#nodes = new NodeRepository(db)
  }

  async #rules(id: number): Promise<{ groups: string[]; users: string[] }> {
    const rows = await this.#db.q
      .selectFrom('public_access_rule')
      .select(['rule_type', 'rule_value'])
      .where('public_access_id', '=', id)
      .orderBy('rule_value')
      .execute()
    return {
      groups: rows
        .filter((r) => r.rule_type === MEMBER_GROUP_RULE)
        .map((r) => String(r.rule_value)),
      users: rows
        .filter((r) => r.rule_type === MEMBER_USERNAME_RULE)
        .map((r) => String(r.rule_value)),
    }
  }

  async #hydrate(row: EntryRow): Promise<PublicAccessEntry> {
    const { groups, users } = await this.#rules(Number(row.id))
    return {
      key: normaliseUuid(String(row.key)),
      nodeKey: normaliseUuid(String(row.node_key)),
      loginNodeKey: normaliseUuid(String(row.login_key)),
      errorNodeKey: normaliseUuid(String(row.error_key)),
      memberGroupNames: groups,
      memberUserNames: users,
    }
  }

  /**
   * Every protected node with who may see it, in two queries: what a request
   * checking many pages at once reads, rather than an entry per page. In a
   * workspace (story 460), the rules it set over Main's.
   */
  async allRules(
    workspace?: number,
  ): Promise<Array<{ nodeId: number; memberGroupNames: string[]; memberUserNames: string[] }>> {
    const all = await this.#db.q.selectFrom('public_access').select(['id', 'node_id']).execute()
    const own = workspace === undefined ? new Map() : await this.#workspaceRules(workspace)
    if (all.length === 0 && own.size === 0) return []
    const rules =
      all.length === 0
        ? []
        : await this.#db.q
            .selectFrom('public_access_rule')
            .select(['public_access_id', 'rule_type', 'rule_value'])
            .execute()
    const shared = all
      .filter((entry) => !own.has(Number(entry.node_id)))
      .map((entry) => {
        const mine = rules.filter((r) => Number(r.public_access_id) === Number(entry.id))
        return {
          nodeId: Number(entry.node_id),
          memberGroupNames: mine
            .filter((r) => r.rule_type === MEMBER_GROUP_RULE)
            .map((r) => r.rule_value),
          memberUserNames: mine
            .filter((r) => r.rule_type === MEMBER_USERNAME_RULE)
            .map((r) => r.rule_value),
        }
      })
    const set = [...own].flatMap(([nodeId, rule]) =>
      rule
        ? [{ nodeId, memberGroupNames: rule.memberGroups, memberUserNames: rule.memberUserNames }]
        : [],
    )
    return [...shared, ...set]
  }

  /** Story 460: the rules a workspace set or removed, by node id; `null` for one removed. */
  async #workspaceRules(
    workspace: number,
    nodeIds?: readonly number[],
  ): Promise<Map<number, PageAccess | null>> {
    if (nodeIds?.length === 0) return new Map()
    let query = this.#db.q
      .selectFrom('workspace_document')
      .select(['node_id', 'access'])
      .where('workspace_id', '=', workspace)
      .where('access', 'is not', null)
    if (nodeIds) query = query.where('node_id', 'in', [...nodeIds])
    const rows = await query.execute()
    return new Map(rows.map((r) => [Number(r.node_id), storedAccess(r.access) ?? null]))
  }

  /** Story 460: a rule a workspace set, as an entry protecting the page it is on. */
  async #workspaceEntry(
    nodeId: number,
    rule: PageAccess,
    nodes: NodeRepository,
  ): Promise<PublicAccessEntry | undefined> {
    const node = await nodes.byId(nodeId)
    if (!node) return undefined
    return {
      key: '',
      nodeKey: normaliseUuid(node.key),
      loginNodeKey: rule.loginNode,
      errorNodeKey: rule.errorNode,
      memberGroupNames: [...rule.memberGroups],
      memberUserNames: [...rule.memberUserNames],
    }
  }

  /** Story 460: the rule on a page itself as Main has it: `null` for none. */
  async ruleOf(nodeKey: string): Promise<PageAccess | null> {
    const entry = await this.byNodeKey(nodeKey)
    return entry ? accessOfEntry(entry) : null
  }

  /** Story 460: the rule on Main's page by its node, `null` for none. */
  async ruleOfNode(nodeId: number): Promise<PageAccess | null> {
    return (await this.rulesOfNodes([nodeId])).get(nodeId) ?? null
  }

  /** Who may see each of several pages as Main has them, by key; one with no rule is absent. */
  async rulesOf(nodeKeys: readonly string[]): Promise<Map<string, PageAccess>> {
    const out = new Map<string, PageAccess>()
    for (const keys of inChunks(new Set(nodeKeys.map(normaliseUuid)))) {
      const rows = await entries(this.#db)
        .where('n.unique_id', 'in', keys)
        // Story 436: Main's item under the key first.
        .orderBy((eb) => eb.case().when('n.workspace_id', 'is', null).then(0).else(1).end())
        .execute()
      for (const row of rows) {
        const key = normaliseUuid(String(row.node_key))
        if (!out.has(key)) out.set(key, accessOfEntry(await this.#hydrate(row)))
      }
    }
    return out
  }

  /** The rules on several of Main's pages by their nodes; one with none is absent. */
  async rulesOfNodes(nodeIds: readonly number[]): Promise<Map<number, PageAccess>> {
    if (nodeIds.length === 0) return new Map()
    const rows = await entries(this.#db)
      .where('a.node_id', 'in', [...nodeIds])
      .execute()
    const out = new Map<number, PageAccess>()
    for (const row of rows) out.set(Number(row.node_id), accessOfEntry(await this.#hydrate(row)))
    return out
  }

  /**
   * Story 850: every rule kept of a page, Main's, its workspaces' and what those began from,
   * naming its groups as `now` does. Answers each rule changed, before and after.
   */
  async renameGroups(
    now: (name: string) => string,
  ): Promise<Array<{ before: PageAccess; after: PageAccess }>> {
    const changed: Array<{ before: PageAccess; after: PageAccess }> = []
    const rows = await this.#db.q
      .selectFrom('public_access_rule')
      .select(['public_access_id', 'rule_value'])
      .where('rule_type', '=', MEMBER_GROUP_RULE)
      .execute()
    const entryIds = new Set(
      rows
        .filter((r) => now(String(r.rule_value)) !== String(r.rule_value))
        .map((r) => Number(r.public_access_id)),
    )
    for (const id of entryIds) {
      const row = await entries(this.#db).where('a.id', '=', id).executeTakeFirst()
      const before = row && accessOfEntry(await this.#hydrate(row))
      const own = rows.filter((r) => Number(r.public_access_id) === id)
      const names = groupsRenamed(
        own.map((r) => String(r.rule_value)),
        now,
      )
      await this.#db.q
        .deleteFrom('public_access_rule')
        .where('public_access_id', '=', id)
        .where('rule_type', '=', MEMBER_GROUP_RULE)
        .execute()
      await this.#db.q
        .insertInto('public_access_rule')
        .values(
          names.map((name) => ({
            public_access_id: id,
            rule_type: MEMBER_GROUP_RULE,
            rule_value: name,
            create_date: DbDate.toDb(new Date()),
          })),
        )
        .execute()
      if (before) changed.push({ before, after: accessRenamed(before, now) })
    }
    for (const row of await this.#db.q
      .selectFrom('workspace_document')
      .select(['workspace_id', 'node_id', 'access', 'base_access'])
      .where((eb) => eb.or([eb('access', 'is not', null), eb('base_access', 'is not', null)]))
      .execute()) {
      const set: { access?: string; base_access?: string } = {}
      for (const column of ['access', 'base_access'] as const) {
        const before = storedAccess(row[column])
        const after = before && accessRenamed(before, now)
        if (!before || !after || after === before) continue
        set[column] = JSON.stringify(after)
        changed.push({ before, after })
      }
      if (Object.keys(set).length > 0)
        await this.#db.q
          .updateTable('workspace_document')
          .set(set)
          .where('workspace_id', '=', Number(row.workspace_id))
          .where('node_id', '=', Number(row.node_id))
          .execute()
    }
    return changed
  }

  /** Story 444: each Main page's own entry whose rule names this member group. */
  async namingGroup(name: string): Promise<PublicAccessEntry[]> {
    const ids = await this.#db.q
      .selectFrom('public_access_rule')
      .select('public_access_id')
      .where('rule_type', '=', MEMBER_GROUP_RULE)
      .where('rule_value', '=', name)
      .execute()
    if (ids.length === 0) return []
    const rows = await entries(this.#db)
      .where(
        'a.id',
        'in',
        ids.map((row) => Number(row.public_access_id)),
      )
      .where('n.workspace_id', 'is', null)
      .execute()
    const found: PublicAccessEntry[] = []
    for (const row of rows) found.push(await this.#hydrate(row))
    return found
  }

  /** The entry protecting this page itself, if any; in a workspace, its own first (story 460). */
  async byNodeKey(nodeKey: string, workspace?: number): Promise<PublicAccessEntry | undefined> {
    if (workspace !== undefined) {
      const nodes = new NodeRepository(this.#db, { workspace })
      const node = await nodes.byKey(nodeKey)
      const own = node ? (await this.#workspaceRules(workspace, [node.id])).get(node.id) : undefined
      if (own === null) return undefined
      if (own && node) return this.#workspaceEntry(node.id, own, nodes)
    }
    const row = await entries(this.#db)
      .where('n.unique_id', '=', normaliseUuid(nodeKey))
      // Story 436: Main's item under the key first.
      .orderBy((eb) => eb.case().when('n.workspace_id', 'is', null).then(0).else(1).end())
      .executeTakeFirst()
    return row ? this.#hydrate(row) : undefined
  }

  /**
   * The entry that governs a page: its own, else the nearest protected
   * ancestor's. `undefined` means the page is open to everyone. In a workspace
   * (story 460), a rule it set or removed stands over Main's on that page.
   */
  async entryFor(nodeKey: string, workspace?: number): Promise<PublicAccessEntry | undefined> {
    const nodes =
      workspace === undefined ? this.#nodes : new NodeRepository(this.#db, { workspace })
    const node = await nodes.byKey(nodeKey)
    if (!node) return undefined
    // `path` is "-1,1050,1063": the ids from the root down. The nearest
    // protected ancestor governs, so the deepest match wins.
    const ids = node.path
      .split(',')
      .map((part) => Number(part))
      .filter((id) => Number.isFinite(id))
    if (ids.length === 0) return undefined
    const own = workspace === undefined ? new Map() : await this.#workspaceRules(workspace, ids)
    if (own.size > 0) {
      const shared = new Map(
        (await entries(this.#db).where('a.node_id', 'in', ids).execute()).map((row) => [
          Number(row.node_id),
          row,
        ]),
      )
      for (const id of [...ids].reverse()) {
        const rule = own.get(id)
        if (rule) return this.#workspaceEntry(id, rule, nodes)
        if (rule === null) continue
        const row = shared.get(id)
        if (row) return this.#hydrate(row)
      }
      return undefined
    }
    const row = await entries(this.#db)
      .where('a.node_id', 'in', ids)
      .orderBy('n.level', 'desc')
      .limit(1)
      .executeTakeFirst()
    return row ? this.#hydrate(row) : undefined
  }

  /** Whether an ancestor above this page is protected, which the editor shows. */
  async isProtectedByAncestor(nodeKey: string, workspace?: number): Promise<boolean> {
    const entry = await this.entryFor(nodeKey, workspace)
    return entry !== undefined && entry.nodeKey !== normaliseUuid(nodeKey)
  }

  /**
   * Creates or replaces the entry for a page. `undefined` means one of the
   * three nodes could not be found.
   */
  async save(input: PublicAccessInput): Promise<PublicAccessEntry | undefined> {
    return this.#db.locks.withLock(Locks.ContentTree, () => this.#save(input))
  }

  async #save(input: PublicAccessInput): Promise<PublicAccessEntry | undefined> {
    const node = await this.#nodes.byKey(input.nodeKey)
    const login = await this.#nodes.byKey(input.loginNodeKey)
    const error = await this.#nodes.byKey(input.errorNodeKey)
    if (!node || !login || !error) return undefined
    const now = DbDate.toDb(new Date())
    await this.#db.transaction(async (tx) => {
      const existing = await tx.q
        .selectFrom('public_access')
        .select('id')
        .where('node_id', '=', node.id)
        .executeTakeFirst()
      let id = existing ? Number(existing.id) : undefined
      if (id === undefined) {
        const key = crypto.randomUUID()
        await tx.q
          .insertInto('public_access')
          .values({
            key,
            node_id: node.id,
            login_node_id: login.id,
            error_node_id: error.id,
            create_date: now,
            update_date: now,
          })
          .execute()
        const created = await tx.q
          .selectFrom('public_access')
          .select('id')
          .where('node_id', '=', node.id)
          .executeTakeFirst()
        id = Number(created?.id)
      } else {
        await tx.q
          .updateTable('public_access')
          .set({ login_node_id: login.id, error_node_id: error.id, update_date: now })
          .where('id', '=', id)
          .execute()
        await tx.q.deleteFrom('public_access_rule').where('public_access_id', '=', id).execute()
      }
      for (const [type, names] of [
        [MEMBER_GROUP_RULE, input.memberGroupNames],
        [MEMBER_USERNAME_RULE, input.memberUserNames],
      ] as const) {
        for (const name of new Set(names.filter((value) => value.trim() !== ''))) {
          await tx.q
            .insertInto('public_access_rule')
            .values({ public_access_id: id, rule_type: type, rule_value: name, create_date: now })
            .execute()
        }
      }
    })
    return this.byNodeKey(input.nodeKey)
  }

  /** Story 460: a page's rule put as a change has it, or removed with `null`; false when a page it names is missing. */
  async put(nodeKey: string, rule: PageAccess | null): Promise<boolean> {
    if (rule === null) {
      await this.remove(nodeKey)
      return true
    }
    const saved = await this.save({
      nodeKey,
      loginNodeKey: rule.loginNode,
      errorNodeKey: rule.errorNode,
      memberGroupNames: rule.memberGroups,
      memberUserNames: rule.memberUserNames,
    })
    return saved !== undefined
  }

  async remove(nodeKey: string): Promise<boolean> {
    const node = await this.#nodes.byKey(nodeKey)
    if (!node) return false
    return this.#db.locks.withLock(Locks.ContentTree, () =>
      this.#db.transaction(async (tx) => {
        const row = await tx.q
          .selectFrom('public_access')
          .select('id')
          .where('node_id', '=', node.id)
          .executeTakeFirst()
        const id = row?.id
        if (id === undefined) return false
        await tx.q.deleteFrom('public_access_rule').where('public_access_id', '=', id).execute()
        await tx.q.deleteFrom('public_access').where('id', '=', id).execute()
        return true
      }),
    )
  }
}
