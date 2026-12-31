/**
 * Story 1121: each person's drafts in Main moved into a workspace of their own, and Main left with
 * what is live. docs/workspaces.md, "Drafts moved at the upgrade".
 */
import { acceptedIn, type MergePlan, previewWorkspaceMerge, SHARED_DRAFT } from '@crombolo/content'
import { ADMIN_GROUP_ALIAS, normaliseUuid, sameValue } from '@crombolo/core'
import {
  type AgreedToDraft,
  asMainWriter,
  begunFromLive,
  currentSchemaState,
  type Db,
  DbDate,
  DocumentRepository,
  type DocumentRepositoryOptions,
  draftOfMain,
  draftOver,
  draftSavedIn,
  type ItemWithDraft,
  itemsEdited,
  type MainDraft,
  type NodeSchemaState,
  OPEN_REQUEST_STATES,
  recordFiles,
  settledOnLive,
  type Workspace,
  WorkspaceRepository,
  workedIn,
  workspacesOver,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import type { CromboloConfig } from './config.ts'
import { logger } from './logging.ts'
import { standingOf, stillStands } from './member-group-names.ts'
import { olderServers } from './upgrade-holding.ts'
import { createWorkspaceSchema } from './workspace-schema.ts'

const log = logger('Upgrade')

export const OF_PEOPLE_WHO_LEFT = 'Drafts of people who have left'

export interface SettledMain {
  /** The drafts moved into a workspace. */
  moved: number
  /** Those that said only what is live: Main was settled, and no workspace needed. */
  same: number
  /** The keys of the workspaces they went into. */
  workspaces: string[]
  /** Those left as they were, each with why. */
  left: Array<{ key: string; name: string; reason: string }>
}

export interface SettleOptions {
  config: CromboloConfig
  /** Asked before each item: the next run goes on from there. */
  stopped?: () => boolean
  now?: Date
  /** The last thing done of an item, inside its transaction. */
  beforeCommit?: (key: string) => void
}

/** Whose a draft is: a person who can go on with it, or someone who has left, by name. */
type Owner = { key: string; name: string; left?: undefined } | { left: string }

/** Whether Main has a time at which an item, or a language of it, goes live: its draft goes with that (story 1122). */
async function waitsOnTime(db: Db, nodeId: number): Promise<boolean> {
  const row = await db.q
    .selectFrom('content_schedule')
    .select('id')
    .where('node_id', '=', nodeId)
    .where('workspace_id', 'is', null)
    .where('action', '=', 'Release')
    .limit(1)
    .executeTakeFirst()
  return row !== undefined
}

const movable = async (db: Db, item: ItemWithDraft): Promise<MainDraft | undefined> =>
  (await waitsOnTime(db, item.nodeId)) ? undefined : draftOfMain(db, item)

/** Whose a draft is. The audit log keeps the name of someone deleted. */
async function ownerOf(db: Db, draft: MainDraft): Promise<Owner> {
  const person =
    draft.userId === null
      ? undefined
      : await db.q
          .selectFrom('user_account')
          .select(['key', 'user_name', 'kind', 'is_approved'])
          .where('id', '=', draft.userId)
          .executeTakeFirst()
  if (person)
    return Number(person.kind) === 0 && person.is_approved
      ? { key: normaliseUuid(String(person.key)), name: String(person.user_name) }
      : { left: String(person.user_name) }
  if (draft.userId === null) return { left: 'The site' }
  const entry = await db.q
    .selectFrom('audit_entry')
    .select('user_name')
    .where('entity_key', '=', draft.key)
    .where('user_name', 'is not', null)
    .where('occurred_at', '<=', DbDate.toDb(new Date(draft.at.getTime() + 60_000)))
    .where('user_key', 'not in', (eb) => eb.selectFrom('user_account').select('key'))
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst()
  return { left: entry?.user_name ?? 'Someone deleted' }
}

/** How many drafts Main holds that would move, and into how many workspaces. Writes nothing. */
export async function draftsToMove(db: Db): Promise<{ drafts: number; workspaces: number }> {
  const owners = new Set<string>()
  let drafts = 0
  for (const item of await itemsEdited(db)) {
    const draft = await movable(db, item)
    if (!draft?.differs) continue
    drafts += 1
    const owner = await ownerOf(db, draft)
    owners.add(owner.left === undefined ? owner.key : '')
  }
  return { drafts, workspaces: owners.size }
}

/** The administrator who has been there longest, with their group. */
async function firstAdministrator(db: Db) {
  const row = await db.q
    .selectFrom('user_account as u')
    .innerJoin('user_group_member as m', 'm.user_id', 'u.id')
    .innerJoin('user_group as g', 'g.id', 'm.user_group_id')
    .select(['u.key', 'u.user_name', 'g.key as group_key'])
    .where('g.alias', '=', ADMIN_GROUP_ALIAS)
    .where('u.kind', '=', 0)
    .where('u.is_approved', '=', db.dialect.boolValue(true) as boolean)
    .orderBy('u.create_date')
    .orderBy('u.id')
    .executeTakeFirst()
  if (!row) throw new Error('There is no administrator to give the drafts of people who have left.')
  return {
    key: normaliseUuid(String(row.key)),
    name: String(row.user_name),
    group: normaliseUuid(String(row.group_key)),
  }
}

const dayOf = (at: Date) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(at)

/** The workspace a draft goes into: the one opened for its person, unless that holds the item, or a new one. */
async function workspaceFor(
  tx: Db,
  options: SettleOptions,
  draft: MainDraft,
  owner: Owner,
): Promise<Workspace> {
  const workspaces = new WorkspaceRepository(tx)
  const who = owner.left === undefined ? owner.key : null
  const over = new Set(await workspacesOver(tx, draft.nodeId))
  for (const one of await workspaces.allMovedFromMain())
    if (
      one.movedFromMain?.who === who &&
      (who === null || one.ownerKey === who) &&
      !one.stagedReadOnly &&
      !over.has(one.id) &&
      !(await workspaces.schemaBuilt(one.id))
    )
      return one
  const admin = owner.left === undefined ? undefined : await firstAdministrator(tx)
  const by = admin ?? (owner as { key: string; name: string })
  const opened = await workspaces.open({
    name: await workspaces.freeName(
      admin ? OF_PEOPLE_WHO_LEFT : `${by.name}'s drafts, ${dayOf(options.now ?? new Date())}`,
    ),
    ownerKey: by.key,
  })
  await workspaces.movedFrom(opened.id, { what: 'drafts', who, whose: {}, told: [] })
  if (admin) await workspaces.addGroup(opened.id, admin.group)
  const { nodeState } = await readingNow(tx)
  await createWorkspaceSchema(tx, options.config, {
    nodeId: options.config.nodeId,
    nodeState: nodeState as NodeSchemaState,
  }).snapshot(opened.id, tx)
  await recordAudit(tx, {
    category: 'content',
    action: 'Open',
    source: 'job',
    userKey: null,
    userName: null,
    entityType: 'Workspace',
    entityKey: opened.key,
    entityName: opened.name,
    detail: `Opened "${opened.name}" for drafts that were in Main`,
  })
  return (await workspaces.byId(opened.id)) as Workspace
}

/** What a workspace's merge does with one item, by field, in Main's languages it publishes. */
function outcomeOf(plan: MergePlan, key: string): AgreedToDraft | undefined {
  const page = plan.pages.find((each) => normaliseUuid(each.page.key) === key)
  if (!page?.publish) return undefined
  const taken = new Set(page.take.map((field) => field.field))
  const cultures = page.publish.cultures
  const inIt = (field: string) => {
    const culture = field.startsWith('@name:') ? field.slice(6) : field.split('|')[1]
    return (
      !culture ||
      cultures === null ||
      cultures.some((each) => each.toLowerCase() === culture.toLowerCase())
    )
  }
  return {
    cultures,
    fields: new Map(
      page.page.fields
        .filter((field) => inIt(field.field) && !['@access', '@template'].includes(field.field))
        .map((field) => [
          field.field,
          (taken.has(field.field) ? field.mine : field.theirs) ?? null,
        ]),
    ),
  }
}

/** What each workspace accepted as it was scheduled, or as it was sent. */
async function acceptedBy(db: Db, workspace: Workspace): Promise<string[][]> {
  const sent = await db.q
    .selectFrom('workspace_request')
    .select('accepted')
    .where('workspace_id', '=', workspace.id)
    .where('state', 'in', [...OPEN_REQUEST_STATES])
    .where('stands_in', 'is', null)
    .execute()
  return [
    ...(workspace.goLive ? [workspace.goLive.accepted] : []),
    ...sent.flatMap((row) => (row.accepted ? [JSON.parse(row.accepted) as string[]] : [])),
  ]
}

const conflictsOver = (plan: MergePlan, key: string) => [
  ...plan.conflicts
    .filter((conflict) => normaliseUuid(conflict.key) === key)
    .map((conflict) => conflict.field),
  ...plan.pending
    .filter(({ pending, conflict }) => conflict && normaliseUuid(pending.key ?? '') === key)
    .map(({ pending }) => pending.kind),
]

/** Items as they are now: read at no state, they have none of the values of a type changed since. */
async function readingNow(db: Db): Promise<DocumentRepositoryOptions> {
  const { version, revision } = await currentSchemaState(db)
  return { nodeState: { version, revision } }
}

/** A workspace that holds the item, moved onto what is live. */
async function over(tx: Db, reading: DocumentRepositoryOptions, draft: MainDraft, id: number) {
  const workspaces = new WorkspaceRepository(tx)
  const one = (await workspaces.byId(id)) as Workspace
  const before = await previewWorkspaceMerge(tx, reading, one)
  const standing = await standingOf(tx, one, reading)
  const accepted = await acceptedBy(tx, one)
  const finding = before.findings.find(
    (each) => each.id.startsWith(`${SHARED_DRAFT}:`) && normaliseUuid(each.key ?? '') === draft.key,
  )
  const agreed =
    finding && accepted.some((some) => acceptedIn(before, finding, some))
      ? outcomeOf(before, draft.key)
      : undefined
  return async (event: number) => {
    const page = before.pages.find((each) => normaliseUuid(each.page.key) === draft.key)?.page
    await begunFromLive(tx, draft, event, id, page, agreed)
    const now = (await workspaces.byId(id)) as Workspace
    const after = await previewWorkspaceMerge(tx, reading, now)
    const were = new Set(conflictsOver(before, draft.key))
    if (conflictsOver(after, draft.key).some((field) => !were.has(field)))
      throw new Error(`"${one.name}" would have a conflict it did not have.`)
    if (agreed) {
      const fields = outcomeOf(after, draft.key)?.fields
      if (
        !fields ||
        [...agreed.fields].some(([name, value]) => !sameValue(value, fields.get(name) ?? null))
      )
        throw new Error(`"${one.name}" would not publish what was agreed.`)
    }
    await stillStands(tx, id, standing, await standingOf(tx, now, reading))
  }
}

const servedNow = async (repo: DocumentRepository, key: string) => {
  const live = await repo.byKeyLive(key)
  if (!live) throw new Error('It is not live.')
  return draftOver(live)
}

/** One item, whole or not at all: looked at again under the content lock. */
async function settleOne(
  db: Db,
  options: SettleOptions,
  item: ItemWithDraft,
): Promise<{ workspace?: Workspace } | undefined> {
  const reading = await readingNow(db)
  const repo = new DocumentRepository(db, { ...reading, kind: item.kind })
  return asMainWriter({ goesAhead: true, silent: true, since: new Date() }, () =>
    repo.atomically(async (main, tx) => {
      const draft = await movable(tx, item)
      if (!draft) return undefined
      const [live, saved] = [
        await servedNow(main, draft.key),
        await main.byKey(draft.key).then((one) => one && draftOver(one)),
      ]
      const others = []
      for (const id of await workspacesOver(tx, draft.nodeId))
        others.push(await over(tx, reading, draft, id))
      const owner = draft.differs ? await ownerOf(tx, draft) : undefined
      const workspace = owner && (await workspaceFor(tx, options, draft, owner))
      const event = await settledOnLive(tx, draft, options.config.nodeId)
      if ((await servedNow(main, draft.key)) !== live)
        throw new Error('What is live would have changed.')
      const now = await main.byKey(draft.key)
      if (now) await recordFiles(tx, item.kind, draft.nodeId, now)
      if (await draftOfMain(tx, item)) throw new Error('Main would still hold a draft.')
      if (workspace) {
        const there = main.inWorkspace(workspace.id)
        await there.begin(draft.key)
        await draftSavedIn(tx, draft, workspace.id)
        await workedIn(tx, workspace.id)
        const kept = await there.byKey(draft.key)
        if (!kept || draftOver(kept) !== saved) throw new Error('The draft would have changed.')
        if (owner.left !== undefined && workspace.movedFromMain)
          await new WorkspaceRepository(tx).movedFrom(workspace.id, {
            ...workspace.movedFromMain,
            whose: { ...workspace.movedFromMain.whose, [draft.key]: owner.left },
          })
      }
      for (const onto of others) await onto(event)
      options.beforeCommit?.(draft.key)
      return workspace ? { workspace } : {}
    }),
  )
}

/**
 * Moves each draft in Main into a workspace of whoever saved it last. An item is moved whole or not
 * at all, so it is run again after a stop, and by several servers at once, and moves each once.
 */
export async function settleMain(db: Db, options: SettleOptions): Promise<SettledMain> {
  const out: SettledMain = { moved: 0, same: 0, workspaces: [], left: [] }
  const into = new Set<string>()
  for (const item of await itemsEdited(db)) {
    if (options.stopped?.()) break
    if (!(await movable(db, item))) continue
    try {
      const done = await settleOne(db, options, item)
      if (done?.workspace) {
        out.moved += 1
        into.add(done.workspace.key)
      } else if (done) out.same += 1
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      out.left.push({ key: item.key, name: item.name, reason })
    }
  }
  out.workspaces = [...into]
  if (out.moved > 0)
    log.info('{moved} drafts in Main moved into {workspaces} workspaces', {
      moved: out.moved,
      workspaces: into.size,
    })
  return out
}

/**
 * `settleMain` for a running server's timer: answers true once there is nothing more to do, and
 * waits while an older server could still save a draft in Main. An item left is tried again, and
 * said again only as the reason changes.
 */
export function mainSettler(db: Db, config: CromboloConfig) {
  let before = ''
  return async (stopped?: () => boolean): Promise<boolean> => {
    if ((await olderServers(db)).length > 0) return false
    const { moved, same, left } = await settleMain(db, { config, stopped })
    const now = JSON.stringify(left)
    if (left.length > 0 && now !== before)
      for (const { name, reason } of left)
        log.warning('The draft of {name} is still in Main: {reason}', { name, reason })
    before = now
    return moved + same + left.length === 0
  }
}
