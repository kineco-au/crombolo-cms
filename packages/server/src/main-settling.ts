/** What the move of drafts and times out of Main at the upgrade is made of (stories 1121, 1122). */
import { acceptedIn, type MergePlan, previewWorkspaceMerge, SHARED_DRAFT } from '@crombolo/content'
import { ADMIN_GROUP_ALIAS, normaliseUuid, sameValue } from '@crombolo/core'
import {
  type AgreedToDraft,
  begunFromLive,
  currentSchemaState,
  type Db,
  DbDate,
  type DocumentRepository,
  type DocumentRepositoryOptions,
  draftOver,
  type ItemWithDraft,
  lastSavedBy,
  type MainDraft,
  type NodeSchemaState,
  OPEN_REQUEST_STATES,
  timeSetBy,
  type Workspace,
  WorkspaceRepository,
  workspacesOver,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import type { CromboloConfig } from './config.ts'
import { standingOf, stillStands } from './member-group-names.ts'
import { createWorkspaceSchema } from './workspace-schema.ts'

export const OF_PEOPLE_WHO_LEFT = 'Drafts of people who have left'

export interface SettleOptions {
  config: CromboloConfig
  /** Asked before each item: the next run goes on from there. */
  stopped?: () => boolean
  now?: Date
  /** The last thing done of an item, inside its transaction. */
  beforeCommit?: (key: string) => void
}

/** Whose a draft is: a person who can go on with it, or someone who has left, by name. */
export type Owner = { key: string; name: string; left?: undefined } | { left: string }

/** Whose a draft is. The audit log keeps the name of someone deleted. */
export async function ownerOf(db: Db, draft: MainDraft): Promise<Owner> {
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

/** The administrators, the one who has been there longest first, each with that group. */
export async function administrators(db: Db) {
  const rows = await db.q
    .selectFrom('user_account as u')
    .innerJoin('user_group_member as m', 'm.user_id', 'u.id')
    .innerJoin('user_group as g', 'g.id', 'm.user_group_id')
    .select(['u.key', 'u.user_name', 'g.key as group_key'])
    .where('g.alias', '=', ADMIN_GROUP_ALIAS)
    .where('u.kind', '=', 0)
    .where('u.is_approved', '=', db.dialect.boolValue(true) as boolean)
    .orderBy('u.create_date')
    .orderBy('u.id')
    .execute()
  return rows.map((row) => ({
    key: normaliseUuid(String(row.key)),
    name: String(row.user_name),
    group: normaliseUuid(String(row.group_key)),
  }))
}

export async function firstAdministrator(db: Db) {
  const [admin] = await administrators(db)
  if (!admin)
    throw new Error('There is no administrator to give what people who have left had in Main.')
  return admin
}

/** Whoever set a time, or else last saved the item; undefined where nobody is known to have. */
export async function whoTimed(
  db: Db,
  item: ItemWithDraft,
  changeKey: string | null,
): Promise<{ key: string; name: string; left: boolean } | undefined> {
  const set = await timeSetBy(db, item, changeKey)
  const saved = set ? null : await lastSavedBy(db, item.nodeId)
  if (!set && saved === null) return undefined
  const person = await db.q
    .selectFrom('user_account')
    .select(['key', 'user_name', 'kind', 'is_approved'])
    .$if(set !== undefined, (q) => q.where('key', '=', set?.key as string))
    .$if(set === undefined, (q) => q.where('id', '=', saved as number))
    .executeTakeFirst()
  if (person)
    return {
      key: normaliseUuid(String(person.key)),
      name: String(person.user_name),
      left: Number(person.kind) !== 0 || !person.is_approved,
    }
  return set && { key: set.key, name: set.name ?? 'Someone deleted', left: true }
}

/** The copy of the site's files a workspace opened here is compared with. */
export const snapshotFor =
  (options: SettleOptions) =>
  async (id: number, tx: Db): Promise<void> => {
    const { nodeState } = await readingNow(tx)
    await createWorkspaceSchema(tx, options.config, {
      nodeId: options.config.nodeId,
      nodeState: nodeState as NodeSchemaState,
    }).snapshot(id, tx)
  }

const dayOf = (at: Date) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(at)

/** The workspace a draft goes into: the one opened for its person, unless that holds the item, or a new one. */
export async function workspaceFor(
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
      one.movedFromMain?.what === 'drafts' &&
      one.movedFromMain.who === who &&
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
  await snapshotFor(options)(opened.id, tx)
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
export async function readingNow(db: Db): Promise<DocumentRepositoryOptions> {
  const { version, revision } = await currentSchemaState(db)
  return { nodeState: { version, revision } }
}

/** A workspace that holds the item, moved onto what is live. */
export async function over(
  tx: Db,
  reading: DocumentRepositoryOptions,
  draft: MainDraft,
  id: number,
) {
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

export const servedNow = async (repo: DocumentRepository, key: string) => {
  const live = await repo.byKeyLive(key)
  if (!live) throw new Error('It is not live.')
  return draftOver(live)
}
