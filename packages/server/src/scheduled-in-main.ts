/**
 * The checkpoint every write to Main passes (story 789): whether it is in the way of a scheduled
 * workspace. Pages, media and the Library are looked at under their tree's lock, before the commit
 * and whoever writes; a file or a setting is asked about before it is written. A person or a
 * program not yet told is refused, saying what and when; the site's own code is let through, and
 * the scheduler told. docs/workspaces.md, "In the way".
 */
import { existsSync } from 'node:fs'
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import {
  clashesBetween,
  clashesWithMain,
  draftMoved,
  draftPinned,
  type MainChange,
  type MergePlan,
  previewWorkspaceMerge,
  type ScheduledConflict,
  SHARED_DRAFT,
  sameAddress,
  settledBy,
  type Touch,
  type Touches,
  touchesOf,
  valueHash,
  type WantedName,
} from '@crombolo/content'
import {
  type DocumentValue,
  normaliseUuid,
  problemDetails,
  problemResponse,
  sameValue,
} from '@crombolo/core'
import {
  afterWrite,
  ChangeRepository,
  connect,
  type Db,
  DbDate,
  DocumentRepository,
  type DocumentRepositoryOptions,
  InTheWayError,
  inChunks,
  isWorkspaceMember,
  type MainCheckpoint,
  type MainItemThen,
  type MainStamp,
  type MainThen,
  type MainWriter,
  mainFields,
  mainStamps,
  mainWriter,
  NodeRepository,
  namesBeneath,
  type RollbackScope,
  type ScheduledAnswer,
  type ScheduledChange,
  SensitiveFieldKept,
  setMainCheckpoint,
  UserRepository,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceGoLiveRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import type { CromboloConfig } from './config.ts'
import { definedKindOfKey } from './definition-tree.ts'
import { sensitiveFieldsAsked } from './sensitive-in-files.ts'
import { siteFileSchemaFor } from './site-file-source.ts'
import { approverIn } from './workspace-approvers.ts'
import type { WorkspaceSchema } from './workspace-schema.ts'

/** What says to go ahead with a change in the way of a scheduled workspace. */
export const ACCEPT_SCHEDULED = 'scheduled'
export const ACCEPT_HEADER = 'crombolo-accept'

/** Whether a request says to go ahead with a change in the way: `Crombolo-Accept: scheduled`. */
export const goesAheadOf = (request: Request): boolean =>
  (request.headers.get(ACCEPT_HEADER) ?? '')
    .split(',')
    .some((accepted) => accepted.trim().toLowerCase() === ACCEPT_SCHEDULED)

/** Whoever a request turns out to be from is asked of the writes to Main it makes. */
export function askFor(principal: Principal | undefined): void {
  const writer = mainWriter()
  if (principal && writer && !writer.asked) writer.asked = principal
}

/** A field or an item, as a person is told of it. */
const FIELD_WORDS: Readonly<Record<string, string>> = {
  '@name': 'Name',
  '@address': 'Address',
  '@place': 'Place',
  '@access': 'Access',
  '@published': 'Published',
  '@template': 'Template',
}

const PLAIN_MS = 330 * 86_400_000

/** "4 January", with its year where that is not the nearest one. In UTC, as nobody's own. Pure. */
export function dayOf(at: Date, now = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(Math.abs(at.getTime() - now.getTime()) < PLAIN_MS ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(at)
}

/** "Prices: Price table" for a field, "Hero image" for the whole of an item. Pure. */
const itemWords = (item: ScheduledChange['items'][number]) =>
  item.what ? `${item.name}: ${item.what}` : item.name

/** "Spring sale changes this on 4 January: Prices: Price table". Pure. */
export const inTheWayWords = (change: ScheduledChange): string =>
  `${change.workspace?.name ?? change.by} ${change.published ? 'changed' : 'changes'} this on ${dayOf(new Date(change.at))}`

export const waysWords = (changes: readonly ScheduledChange[]) =>
  changes
    .map((c) => `${inTheWayWords(c)}: ${[...new Set(c.items.map(itemWords))].join(', ')}`)
    .join('. ')

/** The refusal of a write in the way of a scheduled workspace, or to a sensitive field; undefined for any other error. */
export function inTheWayResponse(error: unknown): Response | undefined {
  if (error instanceof SensitiveFieldKept)
    return problemResponse(
      problemDetails({
        title: error.message,
        status: 403,
        detail: error.message,
        operationStatus: 'NotAllowed',
        message: error.message,
      }),
    )
  if (!(error instanceof InTheWayError)) return undefined
  const [first] = error.changes
  return problemResponse(
    problemDetails({
      title: first ? inTheWayWords(first) : error.message,
      status: 409,
      detail: error.message,
      operationStatus: 'ScheduledChange',
      message: error.message,
      scheduled: error.changes,
    }),
  )
}

/** The same of a job, which others read too: it names no workspace. */
export function inTheWayOfJob(error: InTheWayError) {
  const scheduled = error.changes.map(({ workspace: _, ...change }) => change)
  const [first] = scheduled
  return {
    status: 409,
    code: 'ScheduledChange',
    title: first ? inTheWayWords(first) : '',
    detail: waysWords(scheduled),
    scheduled,
  }
}

/** A file or a setting about to be written in Main, by its key in the site. */
export interface FileWrite {
  path: string
  before: string | null
  after: string | null
}

type Clash = { kind: string; key: string; name: string; field?: string }

/** One scheduled, as the checkpoint reads it: no more than this is read where none is. */
interface Scheduled {
  id: number
  token: string
  state: 'scheduled' | 'published'
}

interface Holding {
  told?: (ids: readonly number[]) => void
  schema?: WorkspaceSchema
  /** Makes `schema` where a process has none yet. */
  makeSchema?: () => Promise<WorkspaceSchema>
  repository?: DocumentRepositoryOptions
  /** Story 1148: whether someone may do all a change with no workspace does. */
  mayAct?: (principal: Principal, workspace: Workspace) => Promise<boolean>
}

/** What each open database's checkpoint was given, by its lock manager. */
const given = new WeakMap<object, Holding>()

/** Every workspace scheduled, and any published since `since`: the one read where there are none. */
export async function scheduledNow(db: Db, since?: Date): Promise<Scheduled[]> {
  const no = db.dialect.boolValue(false) as boolean
  const rows = await db.q
    .selectFrom('workspace')
    .select(['id', 'go_live_token', 'go_live_state'])
    // Story 1117: what takes down what another put up is in no way: it passes over what is gone.
    .where((eb) => eb.or([eb('until_of', 'is', null), eb('change_only', '=', no)]))
    .where((eb) =>
      eb.or([
        eb.and([eb('go_live_state', '=', 'scheduled'), eb('state', '=', 'open')]),
        ...(since
          ? [
              eb.and([
                eb('go_live_state', '=', 'published'),
                eb('merged_at', '>=', DbDate.toDb(since)),
              ]),
            ]
          : []),
      ]),
    )
    .orderBy('go_live_at')
    .orderBy('go_live_set_at')
    .orderBy('id')
    .execute()
  return rows.map((row) => ({
    id: Number(row.id),
    token: String(row.go_live_token),
    state: row.go_live_state === 'published' ? 'published' : 'scheduled',
  }))
}

/** Whether someone may open a workspace: works in it, is shown it, decides it, or administers. */
export async function mayOpen(
  db: Db,
  workspace: Workspace,
  reader: Principal | 'operator' | undefined,
): Promise<boolean> {
  if (reader === 'operator') return true
  if (!reader) return false
  return (
    reader.isAdmin ||
    isWorkspaceMember(workspace, reader.id, reader.groupKeys ?? []) ||
    (workspace.visibility === 'editors' && hasSection(reader, 'site')) ||
    (await approverIn(db, workspace, reader)) ||
    (await given.get(db.locks)?.mayAct?.(reader, workspace)) === true
  )
}

/** What a workspace changes of Main, less what it settled to leave alone, with the plan it is read from. */
async function plannedIn(
  db: Db,
  workspace: Workspace,
  answers?: readonly ScheduledAnswer[],
): Promise<{ touches: Touches; plan: MergePlan }> {
  const settled = answers ?? (await new WorkspaceGoLiveRepository(db).answers(workspace.id))
  const plan = await previewWorkspaceMerge(db, given.get(db.locks)?.repository, workspace, settled)
  const touches = touchesOf(
    plan,
    new Set(settled.filter((a) => a.take === 'theirs').map((a) => `${a.key}|${a.field}`)),
  )
  // By Main's names: a workspace's own are not everyone's to read.
  for (const [id, stamp] of await mainStamps(db, touches.items.keys())) {
    const own = touches.items.get(id)
    if (own) own.name = stamp.name
  }
  return { touches, plan }
}

/** What a workspace changes of Main, less what it settled to leave alone. */
export async function touchesIn(
  db: Db,
  workspace: Workspace,
  answers?: readonly ScheduledAnswer[],
): Promise<Touches> {
  return (await plannedIn(db, workspace, answers)).touches
}

/** Story 817: the pages whose draft in Main a workspace's merge would publish too, by key. */
const draftsIn = (plan: MergePlan) =>
  new Set(
    plan.findings.flatMap((f) =>
      f.key !== null && f.id.startsWith(`${SHARED_DRAFT}:`) ? [normaliseUuid(f.key)] : [],
    ),
  )

/** Story 817: whether Main has a draft of each page, by language; `''` for the page as a whole. */
async function draftsOf(db: Db, ids: readonly number[]): Promise<Map<number, Set<string>>> {
  const out = new Map<number, Set<string>>()
  const add = (id: unknown, language: string) =>
    out.set(Number(id), (out.get(Number(id)) ?? new Set()).add(language))
  const edited = db.dialect.boolValue(true) as boolean
  for (const some of inChunks(ids)) {
    for (const row of await db.q
      .selectFrom('document')
      .select('node_id')
      .where('node_id', 'in', some)
      .where('edited', '=', edited)
      .execute())
      add(row.node_id, '')
    for (const row of await db.q
      .selectFrom('document_culture_variation as c')
      .innerJoin('language as l', 'l.id', 'c.language_id')
      .select(['c.node_id', 'l.iso_code'])
      .where('c.node_id', 'in', some)
      .where('c.edited', '=', edited)
      .execute())
      add(row.node_id, String(row.iso_code))
  }
  return out
}

/**
 * Story 817: whether this person saved a draft of an item since its workspace's time was set
 * and since it was last published, before this write: asked once, they are not asked again.
 */
async function savedSince(
  db: Db,
  asked: MainWriter['asked'],
  was: MainStamp,
  setAt: Date,
): Promise<boolean> {
  if (!asked || asked === 'operator' || was.head === null) return false
  const row = await db.q
    .selectFrom('content_version as v')
    .innerJoin('user_account as u', 'u.id', 'v.user_id')
    .select('v.id')
    .where('v.node_id', '=', was.id)
    .where('v.workspace_id', 'is', null)
    .where('v.id', '<=', was.head)
    .where('v.id', '>', was.event ?? 0)
    .where('v.version_date', '>=', DbDate.toDb(setAt))
    .where('u.key', '=', normaliseUuid((asked as Principal).id))
    .executeTakeFirst()
  return row !== undefined
}

const stood = (stamp: MainStamp, going: boolean): MainItemThen => ({
  parentId: stamp.parentId,
  trashed: stamp.trashed,
  live: stamp.live,
  cultures: Object.entries(stamp.cultures).flatMap(([iso, c]) => (c.live ? [iso] : [])),
  schedule: stamp.schedule,
  ...(going ? { head: stamp.head } : {}),
})

/** Whether Main has moved an item on from where a workspace rests on it, by more than it would itself. */
function movedOn(
  was: MainItemThen,
  now: MainItemThen | undefined,
  own: Touch | undefined,
): boolean {
  if (!now) return own?.going !== true
  if (now.trashed && !was.trashed) return own?.going !== true
  if (!own) return false
  const stays = (culture: string) => own.live.get(culture) !== false
  return (
    (now.parentId !== was.parentId && now.parentId !== own.moves) ||
    (was.live && !now.live && !own.going && stays('')) ||
    (now.live && !own.going && was.cultures.some((c) => !now.cultures.includes(c) && stays(c))) ||
    (now.schedule !== null && now.schedule !== was.schedule) ||
    now.head !== was.head
  )
}

/** The pages it names that another page of Main's already has the name of, there. */
async function namesTakenIn(db: Db, names: readonly WantedName[]): Promise<WantedName[]> {
  if (names.length === 0) return []
  const there = [
    ...(
      await namesBeneath(
        db,
        names.map((n) => n.parentId),
      )
    ).values(),
  ]
  return names.filter((n) =>
    there.some(
      (p) => p.parentId === n.parentId && p.key !== n.key && p.names.includes(n.name.toLowerCase()),
    ),
  )
}

const FOR_PARENT = 'b'

/** Main as a workspace about to be scheduled rests on it, beyond the fields its merge compares. */
export async function mainThen(db: Db, touches: Touches): Promise<MainThen> {
  const stamps = await mainStamps(db, [...touches.items.keys(), ...touches.beneath.keys()])
  const items: MainThen['items'] = {}
  for (const [id, own] of touches.items) {
    const stamp = stamps.get(id)
    if (stamp) items[id] = stood(stamp, own.going === true)
  }
  for (const id of touches.beneath.keys()) {
    const stamp = stamps.get(id)
    if (stamp) items[`${FOR_PARENT}${id}`] = stood(stamp, false)
  }
  return { items, named: (await namesTakenIn(db, touches.names)).map((n) => n.key) }
}

/** The names of what changed in Main under a workspace since `then`, which its merge would not ask about. */
export async function mainSince(db: Db, touches: Touches, then: MainThen): Promise<string[]> {
  const now = await mainThen(db, touches)
  const out = new Set<string>()
  for (const [id, was] of Object.entries(then.items)) {
    const parent = id.startsWith(FOR_PARENT)
    const nodeId = Number(parent ? id.slice(FOR_PARENT.length) : id)
    const name = parent ? touches.beneath.get(nodeId) : touches.items.get(nodeId)?.name
    if (
      name !== undefined &&
      movedOn(was, now.items[id], parent ? undefined : touches.items.get(nodeId))
    )
      out.add(name)
  }
  for (const n of touches.names)
    if (now.named.includes(n.key) && !then.named.includes(n.key)) out.add(n.name)
  return [...out]
}

/** A conflict between two scheduled, with a file's or a page's of the later one's own. */
export interface BetweenScheduled {
  conflicts: ScheduledConflict[]
  /** Pages of the later one's at an address the first makes: one of them is renamed. */
  addresses: string[]
}

/** What `later` changes differently from `first`, which goes before it, or `together` with it in one publish. */
export async function betweenScheduled(
  db: Db,
  first: { workspace: Workspace; touches: Touches },
  later: { workspace: Workspace; touches: Touches },
  together = false,
): Promise<BetweenScheduled> {
  const conflicts = clashesBetween(first.touches, later.touches, together)
  const files = new WorkspaceFileRepository(db)
  const [theirs, mine] = [
    await files.changes(first.workspace.id),
    await files.changes(later.workspace.id),
  ]
  // A file whose text is lost on either side keeps that one from being published, by its name.
  const both = mine.filter(
    (c) => !c.lost && theirs.some((t) => t.path === c.path && !t.lost && t.now !== c.now),
  )
  // One either moved is not at the path the other has it at (story 996).
  const types = [theirs, mine].every((all) => all.some((c) => definedKindOfKey(c.path)))
  const schema = both.length > 0 || types ? await schemaOf(db) : undefined
  if (schema)
    for (const c of await schema.betweenFiles(first.workspace.id, both, db, later.workspace.id))
      conflicts.push({ kind: 'file', key: c.path, field: '@file', ...c })
  return {
    conflicts,
    addresses: sameAddress(first.touches, later.touches).map((n) => n.name),
  }
}

/** An answer to a conflict, as it is kept. */
export const answerTo = (
  conflict: ScheduledConflict,
  other: Workspace,
  take: 'mine' | 'theirs',
): ScheduledAnswer => ({
  kind: conflict.kind,
  key: conflict.key,
  field: conflict.field,
  name: conflict.name,
  with: other.key,
  by: other.goLive?.by ?? other.ownerKey,
  theirs: valueHash(conflict.theirs),
  take,
})

/** The labels of properties by alias, as their item's type names them. */
async function propertyNames(db: Db, items: readonly Clash[]): Promise<Map<string, string>> {
  const aliases = [
    ...new Set(
      items.flatMap((i) => (i.field && !i.field.startsWith('@') ? [aliasOf(i.field)] : [])),
    ),
  ]
  if (aliases.length === 0) return new Map()
  const rows = await db.q
    .selectFrom('property_type')
    .select(['alias', 'name'])
    .where('alias', 'in', aliases)
    .orderBy('id', 'desc')
    .execute()
  return new Map(rows.map((row) => [String(row.alias), String(row.name)]))
}

const aliasOf = (field: string) => field.split('|')[0] as string

/** A field in a person's words; undefined for the whole of an item. */
function fieldLabel(field: string | undefined, names: ReadonlyMap<string, string>) {
  if (field === undefined || field === '@deleted' || field === '@file') return undefined
  if (field.startsWith('@name:')) return `${FIELD_WORDS['@name']} (${field.slice(6)})`
  if (field.startsWith('@')) return FIELD_WORDS[field] ?? field
  const [alias, culture] = field.split('|')
  const name = names.get(alias as string) ?? (alias as string)
  return culture ? `${name} (${culture})` : name
}

/** Labels for the fields of these, by field. */
export async function fieldLabels(
  db: Db,
  items: readonly { kind: string; key: string; name: string; field: string }[],
): Promise<Map<string, string | undefined>> {
  const names = await propertyNames(db, items)
  return new Map(items.map((i) => [i.field, fieldLabel(i.field, names)]))
}

/** One in the way, as `reader` may know of it: its workspace's name only to someone who may open it. */
export async function changeFor(
  db: Db,
  workspace: Workspace,
  clashes: readonly Clash[],
  reader: Principal | 'operator' | undefined,
): Promise<ScheduledChange> {
  const time = workspace.goLive ?? workspace.wentLive
  const names = await propertyNames(db, clashes)
  const by = time ? (await new UserRepository(db).byKeys([time.by]))[0]?.name : undefined
  return {
    at: (time?.at ?? new Date()).toISOString(),
    by: by ?? 'Someone',
    ...((await mayOpen(db, workspace, reader))
      ? { workspace: { key: workspace.key, name: workspace.name } }
      : {}),
    items: clashes.map((c) => {
      const what = fieldLabel(c.field, names)
      return {
        kind: c.kind,
        key: c.key,
        name: c.name,
        ...(c.field ? { field: c.field } : {}),
        ...(what ? { what } : {}),
      }
    }),
    ...(workspace.wentLive ? { published: true as const } : {}),
  }
}

/** Main's nodes a scheduled workspace changes, moves or makes pages beneath. */
async function nodesHeld(db: Db, ids: readonly number[]): Promise<Map<number, Set<number>>> {
  const out = new Map(ids.map((id) => [id, new Set<number>()]))
  const add = (workspace: unknown, node: unknown) => out.get(Number(workspace))?.add(Number(node))
  if (ids.length === 0) return out
  for (const row of await db.q
    .selectFrom('workspace_document as d')
    .innerJoin('node as n', 'n.id', 'd.node_id')
    .select(['d.workspace_id', 'd.node_id', 'n.parent_id', 'n.workspace_id as made'])
    .where('d.workspace_id', 'in', [...ids])
    .execute())
    add(row.workspace_id, row.made === null ? row.node_id : row.parent_id)
  for (const row of await db.q
    .selectFrom('workspace_pending')
    .select(['workspace_id', 'node_id'])
    .where('workspace_id', 'in', [...ids])
    .execute())
    add(row.workspace_id, row.node_id)
  return out
}

/** Where the pages a scheduled workspace makes, names or moves stand: their parents' nodes. */
async function placesHeld(db: Db, ids: readonly number[]): Promise<Map<number, Set<number>>> {
  const out = new Map(ids.map((id) => [id, new Set<number>()]))
  if (ids.length === 0) return out
  for (const row of await db.q
    .selectFrom('workspace_document as d')
    .innerJoin('node as n', 'n.id', 'd.node_id')
    .select(['d.workspace_id', 'n.parent_id'])
    .where('d.workspace_id', 'in', [...ids])
    .execute())
    out.get(Number(row.workspace_id))?.add(Number(row.parent_id))
  for (const row of await db.q
    .selectFrom('workspace_pending')
    .select(['workspace_id', 'target_parent_id'])
    .where('workspace_id', 'in', [...ids])
    .where('kind', '=', 'move')
    .execute())
    if (row.target_parent_id !== null)
      out.get(Number(row.workspace_id))?.add(Number(row.target_parent_id))
  return out
}

/** The runs that published a workspace: its own, or (story 790) its release's. */
async function runsOf(db: Db, workspaceId: number): Promise<string[]> {
  const own = await db.q
    .selectFrom('workspace as w')
    .leftJoin('workspace_release as release', 'release.id', 'w.release_id')
    .select(['w.key', 'release.change_key'])
    .where('w.id', '=', workspaceId)
    .executeTakeFirst()
  if (!own) return ['']
  const rows = await db.q
    .selectFrom('content_transfer_run')
    .select('id')
    .where((eb) =>
      eb.or([
        eb('workspace_key', '=', normaliseUuid(String(own.key))),
        ...(own.change_key ? [eb('change_key', '=', own.change_key)] : []),
      ]),
    )
    .orderBy('started_at', 'desc')
    .execute()
  return rows.length > 0 ? rows.map((row) => String(row.id)) : ['']
}

/** What a scheduled workspace published since a write began: each item, with the events it stood at. */
async function justPublished(db: Db, workspaceId: number) {
  const changed = await db.q
    .selectFrom('content_transfer_change')
    .select(['node_key', 'before_published_event_id', 'before_event_id'])
    .where('run_id', 'in', await runsOf(db, workspaceId))
    .execute()
  const ids = new Map<string, number>()
  for (const some of inChunks([...new Set(changed.map((c) => normaliseUuid(String(c.node_key))))]))
    for (const node of await db.q
      .selectFrom('node')
      .select(['id', 'unique_id'])
      .where('unique_id', 'in', some)
      .where('workspace_id', 'is', null)
      .execute())
      ids.set(normaliseUuid(String(node.unique_id)), Number(node.id))
  return changed.flatMap((c) => {
    const id = ids.get(normaliseUuid(String(c.node_key)))
    return id === undefined ? [] : [{ id, was: c.before_published_event_id ?? c.before_event_id }]
  })
}

/** Main told of a clash gone ahead with: checked on the next run, and at once where a server listens. */
async function tellSchedulers(db: Db, ids: readonly number[]): Promise<void> {
  await new WorkspaceGoLiveRepository(db).checkSoon(ids)
}

const asks = (writer: MainWriter | undefined): writer is MainWriter & { asked: unknown } =>
  writer?.asked !== undefined && !writer.goesAhead

const checkpoint: MainCheckpoint = {
  async ahead(db, roots, moved) {
    const waiting = await scheduledNow(db)
    if (waiting.length === 0) return
    const held = await nodesHeld(
      db,
      waiting.map((s) => s.id),
    )
    const stamps = await mainStamps(
      db,
      [...held.values()].flatMap((own) => [...own]),
    )
    const nodes = new Map(
      (await new NodeRepository(db).byIds([...stamps.keys()])).map((n) => [n.id, n.path]),
    )
    const within = (id: number) =>
      roots.some((root) =>
        moved
          ? root.id === id
          : root.id === id || (nodes.get(id) ?? '').startsWith(`${root.path},`),
      )
    const workspaces = new WorkspaceRepository(db)
    const found: Array<{ workspace: Workspace; clashes: Clash[] }> = []
    for (const [id, own] of held) {
      const clashes = [...own].flatMap((node): Clash[] => {
        const was = stamps.get(node)
        return was && !was.trashed && within(node)
          ? [{ kind: was.kind, key: was.key, name: was.name, field: moved ? '@place' : '@deleted' }]
          : []
      })
      const workspace = clashes.length > 0 ? await workspaces.byId(id) : undefined
      if (workspace) found.push({ workspace, clashes })
    }
    await decide(db, mainWriter(), found)
  },
  async begin(tx, tree) {
    const writer = mainWriter()
    const holding = given.get(tx.locks)
    const listed = await scheduledNow(tx, asks(writer) ? writer.since : undefined)
    if (listed.length === 0) return undefined
    const waiting = listed.filter((s) => s.state === 'scheduled')
    const ids = waiting.map((s) => s.id)
    const held = await nodesHeld(tx, ids)
    const done = new Map<number, Array<{ id: number; was: number | null }>>()
    for (const s of listed)
      if (s.state === 'published') done.set(s.id, await justPublished(tx, s.id))
    const nodes = [
      ...[...held.values()].flatMap((own) => [...own]),
      ...[...done.values()].flatMap((own) => own.map((n) => n.id)),
    ]
    const ofTree = async () =>
      new Map(
        [...(await mainStamps(tx, nodes))].filter(
          ([, s]) => (s.kind === 'media') === (tree === 'media'),
        ),
      )
    const places = tree === 'content' ? await placesHeld(tx, ids) : new Map<number, Set<number>>()
    const beside = () =>
      namesBeneath(
        tx,
        [...places.values()].flatMap((own) => [...own]),
      )
    const before = await ofTree()
    const besideBefore = await beside()
    const draftedBefore =
      tree === 'content' && before.size > 0 ? await draftsOf(tx, [...before.keys()]) : new Map()
    let affected: number[] = []

    return {
      async beforeCommit() {
        const after = await ofTree()
        const besideAfter = await beside()
        const changed = [...before].filter(
          ([id, stamp]) => JSON.stringify(stamp) !== JSON.stringify(after.get(id)),
        )
        const named = [...besideAfter].filter(
          ([id, page]) => JSON.stringify(page) !== JSON.stringify(besideBefore.get(id)),
        )
        if (changed.length === 0 && named.length === 0) return
        const documents = new DocumentRepository(tx, holding?.repository)
        const read = new Map<number, Promise<MainChange>>()
        const changeOf = (id: number, was: MainStamp): Promise<MainChange> => {
          const known = read.get(id)
          if (known) return known
          const now = after.get(id)
          const made = (async (): Promise<MainChange> => ({
            before: was,
            after: now,
            served: {
              before: now ? await mainFields(tx, documents, was) : new Map(),
              after: now ? await mainFields(tx, documents, now) : new Map(),
            },
            ...(now && was.schedule !== now.schedule && now.schedule?.includes('"Release"')
              ? { toServe: await mainFields(tx, documents, now, true) }
              : {}),
          }))()
          read.set(id, made)
          return made
        }
        const workspaces = new WorkspaceRepository(tx)
        const inTheWay: Array<{ workspace: Workspace; clashes: Clash[] }> = []
        const toldOnly = new Set<number>()
        const agreed: Array<{ workspace: Workspace; accepted: string[] }> = []
        for (const { id } of waiting) {
          const own = changed.filter(([node]) => held.get(id)?.has(node))
          const near = named.filter(([, page]) => places.get(id)?.has(page.parentId))
          if (own.length === 0 && near.length === 0) continue
          const workspace = await workspaces.byId(id)
          // Published by this very write, or taken off its time by it.
          if (workspace?.state !== 'open' || workspace.goLive?.state !== 'scheduled') continue
          const answers = await new WorkspaceGoLiveRepository(tx).answers(id)
          const { touches, plan } = await plannedIn(tx, workspace, answers)
          const settled = settledBy(answers)
          const clashes: Clash[] = []
          for (const [node, was] of own) {
            const touch = touches.items.get(node)
            const change = await changeOf(node, was)
            const name = was.name
            // Deleted for good, its change in the workspace went with it.
            if (!change.after && !touch) {
              if (!was.trashed)
                clashes.push({ kind: was.kind, key: was.key, name, field: '@deleted' })
            } else if (touch)
              for (const field of clashesWithMain(touch, change))
                clashes.push({ kind: was.kind, key: was.key, name, field })
            else if (touches.beneath.has(node) && (!change.after || change.after.trashed))
              if (!was.trashed)
                clashes.push({ kind: was.kind, key: was.key, name, field: '@deleted' })
          }
          for (const [node, page] of near) {
            const taken = page.names.find(
              (name) =>
                !besideBefore.get(node)?.names.includes(name) &&
                touches.names.some(
                  (n) =>
                    n.parentId === page.parentId &&
                    n.key !== page.key &&
                    n.name.toLowerCase() === name,
                ),
            )
            if (taken === undefined) continue
            const [stamp] = (await mainStamps(tx, [node])).values()
            clashes.push({
              kind: 'document',
              key: page.key,
              name: stamp?.name ?? taken,
              field: '@address',
            })
          }
          const open: Clash[] = []
          for (const clash of clashes) {
            const answer = settled(clash.key, clash.field as string)
            const node = own.find(([, was]) => was.key === clash.key)
            const now = node ? (await changeOf(...node)).served.after : undefined
            // Settled already, for the value this gives it.
            const stands =
              answer &&
              (writer?.silent ||
                (now?.has(answer.field) && valueHash(now.get(answer.field)) === answer.theirs))
            if (!stands) open.push(clash)
          }
          // Story 817: a draft its merge would publish, written now.
          const drafts = draftsIn(plan)
          let accepted: string[] | undefined
          for (const [node, was] of own) {
            const now = after.get(node)
            if (!now || now.trashed || now.head === was.head || !drafts.has(was.key)) continue
            if (writer?.serving?.has(was.key)) continue
            const kept = accepted ?? workspace.goLive.accepted
            if (writer?.silent) {
              accepted = draftMoved(kept, was.key, was.head, now.head) ?? accepted
              continue
            }
            accepted = draftPinned(kept, was.key, was.head) ?? accepted
            const published = [...(touches.items.get(node)?.live ?? [])].flatMap(([culture, up]) =>
              up ? [culture] : [],
            )
            const had = published.some((culture) => draftedBefore.get(node)?.has(culture))
            if (
              had &&
              asks(writer) &&
              (await savedSince(tx, writer.asked, was, workspace.goLive.setAt))
            )
              toldOnly.add(id)
            else if (!open.some((c) => c.key === was.key))
              open.push({ kind: was.kind, key: was.key, name: was.name })
          }
          if (accepted) agreed.push({ workspace, accepted })
          if (open.length > 0) inTheWay.push({ workspace, clashes: open })
          else if (writer?.silent && workspace.goLive.main) {
            // The one going first has changed what this one rests on, in nobody's way.
            const now = await mainThen(tx, touches)
            const main = { ...workspace.goLive.main, items: { ...workspace.goLive.main.items } }
            for (const [node] of own)
              for (const at of [String(node), `${FOR_PARENT}${node}`]) {
                const item = now.items[at]
                if (item) main.items[at] = item
              }
            await new WorkspaceGoLiveRepository(tx).rebase(id, workspace.goLive.token, main)
          }
        }
        const late: Array<{ workspace: Workspace; clashes: Clash[] }> = []
        if (asks(writer))
          for (const [id, items] of done) {
            const clashes: Clash[] = []
            for (const { id: node, was } of items) {
              const stamp = before.get(node)
              if (!stamp || !changed.some(([changedId]) => changedId === node)) continue
              const change = await changeOf(node, stamp)
              const earlier =
                was === null
                  ? new Map<string, unknown>()
                  : await documents.ofKind(stamp.kind).servedFields(node, Number(was), [])
              for (const [field, value] of change.served.before)
                if (
                  !field.startsWith('@') &&
                  !sameValue(value, earlier.get(field)) &&
                  !sameValue(value, change.served.after.get(field))
                )
                  clashes.push({ kind: stamp.kind, key: stamp.key, name: stamp.name, field })
            }
            const workspace = clashes.length > 0 ? await workspaces.byId(id) : undefined
            if (workspace) late.push({ workspace, clashes })
          }
        await decide(tx, writer, [...late, ...inTheWay])
        for (const { workspace, accepted } of agreed)
          if (workspace.goLive)
            await new WorkspaceGoLiveRepository(tx).agreed(
              workspace.id,
              workspace.goLive.token,
              accepted,
            )
        await tellSchedulers(tx, [...toldOnly])
        affected = [...new Set([...inTheWay.map((each) => each.workspace.id), ...toldOnly])]
      },
      afterCommit() {
        if (affected.length > 0) afterWrite(() => given.get(tx.locks)?.told?.(affected))
      },
    }
  },
}

/** Refuses a write nobody has said to go ahead with; one let through is told to the schedulers. */
async function decide(
  db: Db,
  writer: MainWriter | undefined,
  found: ReadonlyArray<{ workspace: Workspace; clashes: Clash[] }>,
): Promise<void> {
  if (found.length === 0) return
  if (asks(writer)) {
    const reader = writer.asked as Principal | 'operator'
    const changes: ScheduledChange[] = []
    for (const { workspace, clashes } of found)
      changes.push(await changeFor(db, workspace, clashes, reader))
    throw new InTheWayError(waysWords(changes), changes)
  }
  await tellSchedulers(
    db,
    found.flatMap(({ workspace }) => (workspace.state === 'open' ? [workspace.id] : [])),
  )
}

/** Asked before files or settings are written in Main; its schedulers are told once they are. */
export async function filesInTheWay(db: Db, writes: readonly FileWrite[]): Promise<void> {
  const changing = writes.filter((w) => w.before !== w.after)
  if (changing.length === 0) return
  const writer = mainWriter()
  const listed = await scheduledNow(db, asks(writer) ? writer.since : undefined)
  if (listed.length === 0) return
  const schema = await schemaOf(db)
  if (!schema) return
  const workspaces = new WorkspaceRepository(db)
  const found: Array<{ workspace: Workspace; clashes: Clash[] }> = []
  for (const { id, state } of listed) {
    const workspace = await workspaces.byId(id)
    if (!workspace) continue
    const paths =
      state === 'scheduled'
        ? await schema.clashing(id, changing, db)
        : await wroteOver(db, workspace, changing, schema)
    if (paths.length > 0)
      found.push({
        workspace,
        clashes: paths.map((path) => ({ kind: 'file', key: path, name: schema.labelOf(path) })),
      })
  }
  await decide(db, writer, found)
  const ids = found.flatMap(({ workspace }) => (workspace.state === 'open' ? [workspace.id] : []))
  if (ids.length > 0) afterWrite(() => given.get(db.locks)?.told?.(ids))
}

/**
 * Asked before a command writes the site's own files, where nothing has opened its database: a
 * sensitive field first, then what is scheduled. One
 * there is none of, or that this release has not brought up to date, holds nothing scheduled.
 */
export async function siteFilesInTheWay(
  config: CromboloConfig,
  writes: readonly FileWrite[],
): Promise<void> {
  if (config.dialect === 'sqlite' && !existsSync(config.sqliteFile)) return
  const db = await connect({ dialect: config.dialect, file: config.sqliteFile }).catch(
    () => undefined,
  )
  if (!db) return
  try {
    await sensitiveFieldsAsked(db, config, writes)
    watchScheduled(db, { makeSchema: () => siteFileSchemaFor(db, config) })
    if (!(await anythingScheduled(db).catch(() => false))) return
    await filesInTheWay(db, writes)
  } finally {
    await db.close()
  }
}

/** What an item of Main's is about to serve: a version of it, or values as an editor sends them. */
export type AboutToServe =
  | { version: number; scope?: RollbackScope }
  | { values: readonly DocumentValue[] }

/**
 * Asks before an item is saved to be published in a second step, so a refusal writes nothing.
 * The publish is looked at too, as any write is.
 */
export async function askBeforeServing(db: Db, key: string, next: AboutToServe): Promise<void> {
  const writer = mainWriter()
  // Story 817: the draft this leaves is published by its second step.
  if (writer) {
    writer.serving ??= new Set()
    writer.serving.add(normaliseUuid(key))
  }
  if (!asks(writer)) return
  const waiting = await scheduledNow(db)
  if (waiting.length === 0) return
  const node = await new NodeRepository(db).byKey(key)
  const stamp = node && (await mainStamps(db, [node.id])).get(node.id)
  if (!stamp) return
  const held = await nodesHeld(
    db,
    waiting.map((s) => s.id),
  )
  const documents = new DocumentRepository(db, given.get(db.locks)?.repository).ofKind(stamp.kind)
  const now = await mainFields(db, documents, stamp, true)
  if ('version' in next) {
    const { cultures, properties } = next.scope ?? {}
    const then = await mainFields(
      db,
      documents,
      {
        ...stamp,
        head: next.version,
      },
      true,
    )
    for (const field of new Set([...now.keys(), ...then.keys()])) {
      const [alias, culture] = field.split('|')
      if (cultures && !cultures.includes(culture ?? '')) continue
      if (properties && !properties.some((p) => p.alias === alias && (p.culture ?? '') === culture))
        continue
      if (then.has(field)) now.set(field, then.get(field))
      else now.delete(field)
    }
  } else {
    const draft = await documents.byKey(key)
    const same = (a: DocumentValue, b: DocumentValue) =>
      a.alias === b.alias &&
      (a.culture ?? '') === (b.culture ?? '') &&
      (a.segment ?? '') === (b.segment ?? '') &&
      (a.environment ?? '') === (b.environment ?? '')
    for (const v of next.values)
      if (!sameValue(v.value, draft?.values.find((d) => same(d, v))?.value))
        now.set(
          `${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}${v.environment ? `|${v.environment}` : ''}`,
          v.value,
        )
  }
  const change: MainChange = {
    before: stamp,
    after: { ...stamp, live: true },
    served: { before: await mainFields(db, documents, stamp), after: now },
  }
  const found: Array<{ workspace: Workspace; clashes: Clash[] }> = []
  for (const [id, own] of held) {
    if (!own.has(stamp.id)) continue
    const workspace = await new WorkspaceRepository(db).byId(id)
    if (!workspace) continue
    const answers = await new WorkspaceGoLiveRepository(db).answers(id)
    const touch = (await touchesIn(db, workspace, answers)).items.get(stamp.id)
    const settled = settledBy(answers)
    const clashes = (touch ? clashesWithMain(touch, change) : []).flatMap((field): Clash[] =>
      settled(stamp.key, field)?.theirs === valueHash(now.get(field))
        ? []
        : [{ kind: stamp.kind, key: stamp.key, name: stamp.name, field }],
    )
    if (clashes.length > 0) found.push({ workspace, clashes })
  }
  await decide(db, writer, found)
}

/** Whether anything is scheduled, for a write that must work out what it changes to be asked of. */
export const anythingScheduled = async (db: Db): Promise<boolean> =>
  given.has(db.locks) &&
  (await scheduledNow(db, asks(mainWriter()) ? mainWriter()?.since : undefined)).length > 0

/** What compares the site's files: the server's own, or one made for a command. */
async function schemaOf(db: Db): Promise<WorkspaceSchema | undefined> {
  const holding = given.get(db.locks)
  if (holding && !holding.schema && holding.makeSchema) holding.schema = await holding.makeSchema()
  return holding?.schema
}

/** Whether an open workspace changed the file Main has at `path`, wherever it was then (story 996). */
export async function changedInAWorkspace(db: Db, path: string): Promise<boolean> {
  const schema = await schemaOf(db)
  return schema
    ? schema.changedElsewhere(path, db)
    : new WorkspaceFileRepository(db).changedInOpenWorkspace(path)
}

/** The files a workspace published since a write began, which it would write over. */
async function wroteOver(
  db: Db,
  workspace: Workspace,
  writes: readonly FileWrite[],
  schema: WorkspaceSchema,
): Promise<string[]> {
  const [run] = await runsOf(db, workspace.id)
  if (!run) return []
  const items = await new ChangeRepository(db).itemsOf(run)
  return writes.flatMap((w) => {
    const theirs = items.find((i) => i.path === w.path)
    // Where a text of theirs is lost, nobody can tell: the writer is asked.
    return theirs && (theirs.lost || schema.overlaps(w.path, theirs.before, theirs.after, w.after))
      ? [w.path]
      : []
  })
}

/**
 * Puts the checkpoint on a database, for every process that writes to Main: a server, which is
 * told of what comes in a scheduled one's way, and a command.
 */
export function watchScheduled(db: Db, more: Holding): void {
  given.set(db.locks, Object.assign(given.get(db.locks) ?? {}, more))
  setMainCheckpoint(db, checkpoint)
}
