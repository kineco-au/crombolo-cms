/**
 * Story 682: a change that takes someone's rights away hands their open workspaces to a new
 * owner. The change is made in a transaction; each person whose rights it changes who owns
 * open workspaces is asked again, as the change leaves them, whether they could still make
 * every change in each (the check a send and the last approval make, story 665). Where one no
 * longer could, the change is rolled back and refused, listing all of that person's open
 * workspaces and who could take them all over, unless a new owner is given, who takes them in
 * the same change. docs/workspaces.md, "A new owner when rights are taken away".
 */
import {
  NewOwnerRefused,
  type Principal,
  type StrandedOwner,
  WorkspacesNeedNewOwner,
} from '@crombolo/api-management/domain'
import { AuthService, AuthStore } from '@crombolo/auth'
import type { MergePlan } from '@crombolo/content'
import { normaliseUuid } from '@crombolo/core'
import {
  type Db,
  requestOpen,
  UserRepository,
  type Workspace,
  WorkspaceHandoverRepository,
  WorkspaceRepository,
  type WorkspaceRequest,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import type { WorkspaceMerging } from './node-operations.ts'
import { principalOf } from './principal.ts'
import { type ApprovedActs, approvedActs, workspaceCoverage } from './workspace-requests.ts'
import type { WorkspaceSchema } from './workspace-schema.ts'
import { fileRefusals, mergeRefusals } from './workspaces.ts'

export interface WorkspaceHandoverOptions {
  db: Db
  merge: () => WorkspaceMerging | undefined
  schema: () => WorkspaceSchema | undefined
}

/** A change to people's rights, made through `change`. */
export interface RightsChange<T> {
  by: Principal
  /** The people whose rights it changes, by key. */
  people: readonly string[]
  /** Who takes the workspaces it would strand: `HandoverAsked.newOwner`. */
  newOwner?: string
  apply(tx: Db): Promise<T>
  /** Whether it was made: a refused change hands nothing over. */
  made(result: T): boolean
  /**
   * False when the change itself is made elsewhere afterwards (a group's file, applied by a
   * sync): it is tried and rolled back, and only the handing over is kept.
   */
  keep?: boolean
}

export interface WorkspaceHandover {
  change<T>(asked: RightsChange<T>): Promise<T>
}

interface Owned {
  workspace: Workspace
  state: StrandedOwner['workspaces'][number]['state']
  waiting: WorkspaceRequest | undefined
  plan: MergePlan
  approved: ApprovedActs
  files: Record<string, unknown> | undefined
}

interface Owner {
  owner: { key: string; name: string }
  owned: Owned[]
  before: Map<number, string[]>
}

interface Handed {
  from: Owner
  to: Principal
}

/** Thrown to roll back a change that is only tried. */
class Tried<T> extends Error {
  constructor(readonly result: T) {
    super('tried')
  }
}

/** `newOwner` as asked: one person for everyone, or `owner=person` pairs. Pure. */
export function newOwnersOf(asked: string | undefined): (owner: string) => string | undefined {
  const text = asked?.trim()
  if (!text) return () => undefined
  if (!text.includes('=')) return () => text
  const pairs = new Map(
    text.split(',').flatMap((pair) => {
      const [owner, person] = pair.split('=').map((part) => part.trim())
      return owner && person ? [[normaliseUuid(owner), person] as const] : []
    }),
  )
  return (owner) => pairs.get(normaliseUuid(owner))
}

/** Whether any of these people owns an open, named workspace. */
export async function ownsOpenWorkspaces(db: Db, people: readonly string[]): Promise<boolean> {
  const keys = [...new Set(people.map(normaliseUuid))]
  if (keys.length === 0) return false
  const found = await db.q
    .selectFrom('workspace')
    .select('id')
    .where('owner_key', 'in', keys)
    .where('state', '=', 'open')
    .where('personal', '=', db.dialect.boolValue(false) as boolean)
    .executeTakeFirst()
  return found !== undefined
}

export function createWorkspaceHandover(options: WorkspaceHandoverOptions): WorkspaceHandover {
  const { db } = options

  const principalIn = async (handle: Db, key: string): Promise<Principal | undefined> => {
    const row = await handle.q
      .selectFrom('user_account')
      .select('id')
      .where('key', '=', normaliseUuid(key))
      .executeTakeFirst()
    const identity = row
      ? await new AuthService(new AuthStore(handle)).identityOf(Number(row.id))
      : undefined
    return identity ? principalOf(handle, identity) : undefined
  }

  const refusalsOf = async (handle: Db, owned: Owned, principal: Principal) => {
    const out = await mergeRefusals(handle, principal, owned.plan, owned.workspace, {
      approved: owned.approved,
    })
    if (owned.files)
      out.push(...fileRefusals(principal, owned.files, !!owned.workspace.stagedChanges))
    return out
  }

  const mayTakeAll = async (handle: Db, owner: Owner, principal: Principal) => {
    for (const owned of owner.owned)
      if ((await refusalsOf(handle, owned, principal)).length > 0) return false
    return true
  }

  const ownedBy = async (key: string, merging: WorkspaceMerging): Promise<Owned[]> => {
    const requests = new WorkspaceRequestRepository(db)
    const out: Owned[] = []
    for (const workspace of await new WorkspaceRepository(db).forUser(key)) {
      if (workspace.state !== 'open') continue
      if (normaliseUuid(workspace.ownerKey) !== normaliseUuid(key)) continue
      const plan = await merging.preview(workspace)
      const latest = (await requests.forWorkspace(workspace.id, 1))[0]
      out.push({
        workspace,
        state:
          latest &&
          latest.state !== 'merged' &&
          latest.state !== 'withdrawn' &&
          latest.state !== 'scheduled'
            ? latest.state
            : 'open',
        waiting: workspace.asks ?? (latest && requestOpen(latest) ? latest : undefined),
        plan,
        approved: approvedActs(await workspaceCoverage(db, workspace, plan)),
        files: (await options.schema()?.plan(workspace.id))?.writes,
      })
    }
    return out
  }

  /** Whether the change leaves them unable to make a change they could make before. */
  const strands = async (handle: Db, owner: Owner) => {
    const after = await principalIn(handle, owner.owner.key)
    if (!after) return true
    for (const owned of owner.owned) {
      const before = new Set(owner.before.get(owned.workspace.id) ?? [])
      if ((await refusalsOf(handle, owned, after)).some((refusal) => !before.has(refusal)))
        return true
    }
    return false
  }

  const strandedView = async (
    handle: Db,
    owner: Owner,
    stranded: ReadonlySet<string>,
  ): Promise<StrandedOwner> => {
    const candidates: StrandedOwner['candidates'] = []
    for (const user of await new UserRepository(handle).all()) {
      if (user.kind === 'Api' || stranded.has(normaliseUuid(user.key))) continue
      const principal = await principalIn(handle, user.key)
      if (principal && (await mayTakeAll(handle, owner, principal)))
        candidates.push({ key: normaliseUuid(user.key), name: user.name, email: user.email })
    }
    candidates.sort((a, b) => a.name.localeCompare(b.name))
    return {
      owner: owner.owner,
      workspaces: owner.owned.map(({ workspace, state }) => ({
        key: workspace.key,
        name: workspace.name,
        state,
      })),
      candidates,
    }
  }

  const personNamed = async (handle: Db, who: string) => {
    const users = new UserRepository(handle)
    const wanted = who.trim().toLowerCase()
    if (/^[0-9a-f-]{32,36}$/i.test(wanted)) return users.byKey(wanted)
    return (await users.all()).find(
      (u) => u.email.toLowerCase() === wanted || u.userName.toLowerCase() === wanted,
    )
  }

  const handOver = async (handle: Db, handed: readonly Handed[], by: Principal) => {
    const workspaces = new WorkspaceRepository(handle)
    const requests = new WorkspaceRequestRepository(handle)
    const told = new WorkspaceHandoverRepository(handle)
    for (const { from, to } of handed)
      for (const owned of from.owned) {
        await workspaces.setOwner(owned.workspace.id, to.id)
        if (owned.waiting) await requests.setSender(owned.waiting.id, to.id)
        await told.record({
          workspaceId: owned.workspace.id,
          from: from.owner,
          to: to.id,
          by: { key: by.id, name: by.name },
        })
        await recordAudit(handle, {
          category: 'content',
          action: 'Reassign',
          source: 'request',
          userKey: by.id,
          userName: by.name,
          entityType: 'Workspace',
          entityKey: owned.workspace.key,
          entityName: owned.workspace.name,
          detail: `Reassigned from ${from.owner.name} to ${to.name}${owned.waiting ? `, with its request ${owned.waiting.asks ? 'to publish' : 'for approval'}` : ''}`,
        })
      }
  }

  return {
    async change<T>(asked: RightsChange<T>): Promise<T> {
      const merging = options.merge()
      const owners: Owner[] = []
      if (merging)
        for (const key of new Set(asked.people.map(normaliseUuid))) {
          const owned = await ownedBy(key, merging)
          if (owned.length === 0) continue
          const principal = await principalIn(db, key)
          // Someone who cannot sign in already loses nothing by the change.
          if (!principal) continue
          const before = new Map<number, string[]>()
          for (const one of owned)
            before.set(one.workspace.id, await refusalsOf(db, one, principal))
          owners.push({ owner: { key, name: principal.name }, owned, before })
        }
      if (owners.length === 0) {
        if (asked.keep !== false) return asked.apply(db)
        return db
          .transaction(async (tx) => {
            throw new Tried(await asked.apply(tx))
          })
          .catch((error: unknown) => {
            if (error instanceof Tried) return error.result as T
            throw error
          })
      }
      const handed: Handed[] = []
      try {
        return await db.transaction(async (tx) => {
          const result = await asked.apply(tx)
          if (!asked.made(result)) return result
          const stranded: Owner[] = []
          for (const owner of owners) if (await strands(tx, owner)) stranded.push(owner)
          if (stranded.length === 0) {
            if (asked.keep === false) throw new Tried(result)
            return result
          }
          const keys = new Set(stranded.map((s) => s.owner.key))
          const chosen = newOwnersOf(asked.newOwner)
          const unnamed = stranded.filter((s) => !chosen(s.owner.key))
          if (unnamed.length > 0)
            throw new WorkspacesNeedNewOwner(
              await Promise.all(unnamed.map((s) => strandedView(tx, s, keys))),
            )
          for (const from of stranded) {
            const who = chosen(from.owner.key) as string
            const person = await personNamed(tx, who)
            if (!person) throw new NewOwnerRefused(`There is nobody called "${who}".`)
            const to = keys.has(normaliseUuid(person.key))
              ? undefined
              : await principalIn(tx, person.key)
            if (!to || !(await mayTakeAll(tx, from, to)))
              throw new NewOwnerRefused(
                `${person.name} could not make every change in ${from.owner.name}'s workspaces.`,
              )
            handed.push({ from, to })
          }
          if (asked.keep === false) throw new Tried(result)
          await handOver(tx, handed, asked.by)
          return result
        })
      } catch (error) {
        if (!(error instanceof Tried)) throw error
        if (handed.length > 0) await db.transaction((tx) => handOver(tx, handed, asked.by))
        return error.result as T
      }
    },
  }
}
