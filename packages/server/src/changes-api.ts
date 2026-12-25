/**
 * The site's changes over HTTP (story 381), at `<plugin>/api/changes`: every
 * merged workspace, direct edit, applied bundle and revert, newest first; one
 * change with each file's text before and after and its pages; a file's
 * versions, each a change that touched it, compared with the file now; and a
 * revert, which is a change of its own, refused where something later touched
 * the same file or page, and which can reopen the work as a workspace. `POST
 * /check { since?, all? }` checks Main as a whole since a change (story 406).
 */
import type { Principal } from '@crombolo/api-management/domain'
import { MergeUndo, mayOpenPage, userActor } from '@crombolo/content'
import { normaliseUuid, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ChangeRepository,
  type ChangeSource,
  type Db,
  DocumentRepository,
  LEFT_OUT_PREFIX,
  LEVELLED,
  Locks,
  NodeRepository,
  type NodeSchemaState,
  PublicAccessRepository,
  type TransferChange,
  TransferRunRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { revertRun } from '@crombolo/transfer'
import { changedActions } from './action-modules.ts'
import { recordAudit } from './adapters/audit.ts'
import { isWorkflowKey } from './definition-tree.ts'
import { openPageSaid } from './members-remote.ts'
import { type Gate, read, routeTable, write } from './route-table.ts'
import { filesInTheWay } from './scheduled-in-main.ts'
import type { SharedCheck } from './shared-check.ts'
import { FileMergeRefused, type WorkspaceSchema } from './workspace-schema.ts'

const json = (body: unknown, status = 200) => Response.json(body, { status })
const refused = (message: string, status: number, extra: Record<string, unknown> = {}) =>
  json({ message, ...extra }, status)

/**
 * Story 604: the pages an import's change leaves that only members see here, where neither
 * it nor a change since recorded the rule, as none did before 0.101.0.
 */
export async function openPagesOf(
  db: Db,
  change: { id: string; kind: string },
): Promise<Array<{ key: string; name: string }>> {
  if (change.kind !== 'bundle' && change.kind !== 'replace') return []
  const closed = new Set((await new PublicAccessRepository(db).allRules()).map((r) => r.nodeId))
  if (closed.size === 0) return []
  const recorded = await new ChangeRepository(db).rulesRecorded({ change: change.id })
  const touched = (await new TransferRunRepository(db).changes(change.id))
    .filter((row) => row.kind === 'document' && row.action !== 'recycle')
    .map((row) => normaliseUuid(row.nodeKey))
    .filter((key) => !recorded.has(key))
  return (await new NodeRepository(db).byKeys(touched))
    .filter((row) => closed.has(row.id))
    .map((row) => ({ key: normaliseUuid(row.key), name: row.text ?? row.key }))
}

/** A page the change wrote was edited since, so nothing of it is undone. */
class RevertRefused extends Error {
  constructor(readonly findings: string[]) {
    super('A page it changed was edited since.')
  }
}

/** Rows for keys, some at a time. */
async function byParts<T>(keys: readonly string[], read: (part: string[]) => Promise<T[]>) {
  const out: T[] = []
  for (let at = 0; at < keys.length; at += 500) out.push(...(await read(keys.slice(at, at + 500))))
  return out
}

/** Story 793: which of these media are images. */
export async function imagesAmong(db: Db, keys: readonly string[]): Promise<Set<string>> {
  const rows = await byParts(keys, (part) =>
    db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .innerJoin('node as type', 'type.id', 'c.content_type_id')
      .select(['n.unique_id'])
      .where('n.unique_id', 'in', part)
      .where('type.unique_id', '=', SYSTEM_MEDIA_TYPE_KEYS.Image)
      .execute(),
  )
  return new Set(rows.map((row) => normaliseUuid(String(row.unique_id))))
}

/** Story 793: what a change's summary says of each page: what it is, and whether it is live. */
async function pagesSaid(db: Db, pages: readonly TransferChange[]) {
  const keys = [...new Set(pages.map((p) => normaliseUuid(p.nodeKey)))]
  const nodes = new Map(
    (await new NodeRepository(db).byKeys(keys)).map((n) => [normaliseUuid(n.key), n]),
  )
  const live = new Set(
    (
      await byParts(keys, (part) =>
        db.q
          .selectFrom('node as n')
          .innerJoin('document as d', 'd.node_id', 'n.id')
          .select(['n.unique_id'])
          .where('n.unique_id', 'in', part)
          .where('n.workspace_id', 'is', null)
          .where('d.published', '=', db.dialect.boolValue(true) as boolean)
          .execute(),
      )
    ).map((row) => normaliseUuid(String(row.unique_id))),
  )
  const images = await imagesAmong(
    db,
    pages.filter((p) => p.kind === 'media').map((p) => normaliseUuid(p.nodeKey)),
  )
  return pages.map((p) => {
    const key = normaliseUuid(p.nodeKey)
    const node = nodes.get(key)
    return {
      key: p.nodeKey,
      action: p.action,
      kind: p.kind,
      name: node?.text ?? null,
      live: live.has(key),
      wasLive: p.servedBefore
        ? p.servedBefore.some((served) => served.eventId !== null)
        : p.beforePublishedEventId !== null,
      ...(node?.trashed ? { trashed: true } : {}),
      ...(images.has(key) ? { image: true } : {}),
    }
  })
}

/** A change's kind as it is answered (story 794): `merge` is only how it is stored and bundled. */
export type ChangeKindName = Exclude<ChangeSource, 'merge'> | 'published-workspace'

export const changeKindName = (kind: ChangeSource): ChangeKindName =>
  kind === 'merge' ? 'published-workspace' : kind

/** A change as it is answered. */
export const changeAnswered = <T extends { kind: ChangeSource }>(change: T) => ({
  ...change,
  kind: changeKindName(change.kind),
})

type Client = { ipAddress: string | null; forwardedFor: string | null }

export function createChangesApi(
  db: Db,
  options: {
    schema: () => WorkspaceSchema | undefined
    nodeState?: NodeSchemaState
    /** Told after a revert that changed what is served. */
    onReverted?: () => void | Promise<void>
    /** Story 406: Main checked as a whole since a change. */
    check?: () => SharedCheck | undefined
    /** Story 543: asked before each write; refuses a content write on a locked site. */
    gate?: Gate
  },
) {
  const changes = new ChangeRepository(db)

  /** A change with what it holds: its files, and its pages with what each did. */
  async function detail(id: string) {
    const change = await changes.byId(id)
    if (!change) return undefined
    const items = await changes.itemsOf(id)
    const pages = await new TransferRunRepository(db).changes(id)
    const open = await openPagesOf(db, change)
    return {
      ...changeAnswered(change),
      pageEdits:
        change.kind === 'edit' && change.madeBy
          ? await changes.pageEditsBy(
              change.madeBy,
              change.startedAt,
              // An open edit gathers the person's page saves up to now.
              change.closedAt ?? new Date(),
            )
          : undefined,
      files: items.map((i) => ({
        path: i.path,
        kind: i.kind,
        class: i.class,
        before: i.before,
        after: i.after,
      })),
      // Story 645: its action modules apart, each action an endpoint anyone can post to.
      actions: changedActions(items),
      pageChanges: await pagesSaid(db, pages),
      // Story 492: what an applied site file wrote that this change does not carry.
      leftOut: (await changes.itemsOf(id, { pages: true }))
        .filter((i) => i.path.startsWith(LEFT_OUT_PREFIX))
        .map((i) => i.path.slice(LEFT_OUT_PREFIX.length))
        .sort(),
      ...(open.length > 0
        ? { notes: open.map((p) => ({ key: p.key, says: openPageSaid(p.name) })) }
        : {}),
    }
  }

  /** One transaction under the locks a merge takes, in its order: the schema's first, with files. */
  function asOne<T>(files: boolean, fn: (tx: Db) => Promise<T>): Promise<T> {
    const content = () =>
      db.locks.withLock(Locks.MediaTree, () =>
        db.locks.withLock(Locks.ContentTree, () => db.transaction(fn)),
      )
    return files ? db.locks.withLock(Locks.Schema, content) : content()
  }

  /** Story 608: what the change made that is in the bin now, which keeps no type it brought. */
  async function goneWith(tx: Db, pages: readonly TransferChange[]): Promise<string[]> {
    const made = pages.filter((p) => p.action === 'create').map((p) => p.nodeKey)
    const nodes = await new NodeRepository(tx).byKeys(made)
    return nodes.filter((node) => node.trashed).map((node) => node.key)
  }

  /**
   * Puts a change back, as a change of its own: its pages through a run's revert,
   * its files as they were before it, all or nothing; then, when asked, its work
   * reopened as a workspace to carry on with.
   */
  async function revert(id: string, principal: Principal, toWorkspace: boolean, client: Client) {
    const change = await changes.byId(id)
    if (!change) return refused('There is no such change.', 404)
    if (change.kind === 'bundle')
      return refused('An applied bundle is reverted with `crombolo site revert`.', 409)
    if (change.status !== 'applied') return refused('This change was reverted already.', 409)
    const later = await changes.laterTouching(id)
    const laterPages = await new TransferRunRepository(db).laterRunsTouching(id)
    if (later.length > 0 || laterPages.length > 0)
      return refused('Something changed later touches the same things; revert that first.', 409, {
        files: [...new Set(later.map((l) => l.path))],
        changes: [...new Set([...later.map((l) => l.changeId), ...laterPages])],
      })
    // Story 544: a settings file carried whole to level another site is no edit to undo.
    const items = (await changes.itemsOf(id)).filter((i) => i.kind !== LEVELLED)
    const schema = options.schema()
    const pages = await new TransferRunRepository(db).changes(id)

    const undo = new MergeUndo()
    let applied: { after(): Promise<void> } | undefined
    let revertId: string
    try {
      revertId = await asOne(items.length > 0 && schema !== undefined, async (tx) => {
        const written = new ChangeRepository(tx)
        // Its pages first, through the revert a run has; it refuses where one was edited since.
        let reverting: string
        if (pages.length > 0) {
          const result = await revertRun(tx, id, {
            mayOpen: mayOpenPage(tx, userActor(principal)),
          })
          if (!result.runId) throw new RevertRefused(result.check.outstanding.map((f) => f.message))
          reverting = result.runId
          await tx.q
            .updateTable('content_transfer_run')
            .set({
              change_kind: 'revert',
              name: `Revert of ${change.name ?? 'a change'}`,
              made_by: principal.id,
              change_key: reverting,
            })
            .where('id', '=', reverting)
            .execute()
        } else {
          reverting = await written.begin({
            kind: 'revert',
            name: `Revert of ${change.name ?? 'a change'}`,
            madeBy: principal.id,
            revertsId: id,
          })
          await written.setStatus(id, 'reverted')
        }

        undo.change = reverting
        // Then its files, each as it was before the change.
        if (items.length > 0 && schema) {
          await filesInTheWay(
            tx,
            items.map((i) => ({ path: i.path, before: i.after, after: i.before })),
          )
          const done = await schema.apply(
            tx,
            {
              writes: Object.fromEntries(items.map((item) => [item.path, item.before])),
              befores: Object.fromEntries(items.map((item) => [item.path, item.after])),
              conflicts: [],
              problems: [],
              routes: [],
              middleware: [],
              refusals: [],
              change: 'breaking',
              items: [],
              leaving: await goneWith(tx, pages),
            },
            undo,
          )
          await done.afterPages()
          applied = done
          for (const item of items)
            await written.item(reverting, {
              path: item.path,
              kind: item.kind,
              class: item.class,
              before: item.after,
              after: item.before,
            })
        }

        // A revert put back: the change it reverted stands again (story 472).
        if (change.revertsId) await written.setStatus(change.revertsId, 'applied')
        return reverting
      })
    } catch (error) {
      // The database is as it was: so are the files.
      undo.undo()
      if (error instanceof RevertRefused)
        return refused(error.message, 409, { findings: error.findings })
      if (error instanceof FileMergeRefused) return refused(error.message, 409)
      throw error
    }
    await applied?.after()
    undo.over()

    let reopened: string | undefined
    if (toWorkspace) reopened = await reopen(change.name ?? 'A change', items, pages, principal)
    await recordAudit(db, {
      category: 'content',
      action: 'Revert',
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'Change',
      entityKey: id,
      entityName: change.name,
      detail: `Reverted "${change.name ?? id}"${reopened ? ', its work reopened as a workspace' : ''}`,
      ipAddress: client.ipAddress,
      forwardedFor: client.forwardedFor,
    })
    await options.onReverted?.()
    return json({ revertId, ...(reopened ? { workspace: reopened } : {}) })
  }

  /** A workspace holding what a change held: its files as it left them, its pages likewise. */
  async function reopen(
    name: string,
    items: Awaited<ReturnType<ChangeRepository['itemsOf']>>,
    pages: Awaited<ReturnType<TransferRunRepository['changes']>>,
    principal: Principal,
  ): Promise<string> {
    const workspaces = new WorkspaceRepository(db)
    const opened = await workspaces.open({ name: `Reopened: ${name}`, ownerKey: principal.id })
    await options.schema()?.snapshot(opened.id)
    const store = new WorkspaceFileRepository(db)
    // Story 674: a workflow is set in Main, so the reopened workspace holds none.
    for (const item of items)
      if (!isWorkflowKey(item.path)) await store.write(opened.id, item.path, item.after, item.class)
    const shared = new DocumentRepository(db, { nodeState: options.nodeState })
    const own = shared.inWorkspace(opened.id)
    for (const page of pages) {
      if (page.eventId === null) continue
      const held = await shared.atVersion(String(page.eventId))
      if (!held) continue
      const document = held.document
      await own.update({
        key: document.key,
        contentTypeKey: document.contentTypeKey,
        parentKey: document.parentKey,
        values: document.values,
        variants: document.variants.map((v) => ({
          culture: v.culture,
          segment: v.segment,
          name: v.name,
        })),
      })
    }
    return opened.key
  }

  interface Call {
    request: Request
    url: URL
    principal: Principal
    client: Client
  }

  const pathOf = (url: URL) => url.searchParams.get('path') ?? ''

  const routes = routeTable<Call>([
    read('', async ({ url }) => {
      const skip = Math.max(0, Number(url.searchParams.get('skip') ?? 0) || 0)
      const take = Math.min(200, Math.max(1, Number(url.searchParams.get('take') ?? 50) || 50))
      const listed = await changes.list(skip, take)
      return json({ ...listed, items: listed.items.map(changeAnswered) })
    }),
    // Story 406: every page the changes since one affect, and the views' problems. Only reads.
    write('POST', 'check', 'allowed', async ({ request }) => {
      const check = options.check?.()
      if (!check) return refused('There is no such route.', 404)
      const asked = (await request.json().catch(() => ({}))) as Record<string, unknown>
      const since = typeof asked.since === 'string' && asked.since ? asked.since : undefined
      if (since && !/^[0-9a-f-]{36}$/i.test(since))
        return refused('Name the change to check from by its id.', 400)
      const result = await check.check(since, asked.all === true)
      return result ? json(result) : refused('There is no such change here.', 404, { since })
    }),
    read('versions', async ({ url }) => {
      const path = pathOf(url)
      if (!path) return refused('Name the file, by its path.', 400)
      const versions = await changes.versions(path)
      const out = []
      for (const v of versions) {
        const change = await changes.byId(v.changeId)
        out.push({
          changeId: v.changeId,
          name: change?.name ?? null,
          kind: change ? changeKindName(change.kind) : undefined,
          madeBy: change?.madeBy ?? null,
          at: change?.startedAt,
          class: v.class,
          removed: v.after === null,
        })
      }
      return json({ path, versions: out })
    }),
    read(':id', async (_call, { id }) => {
      const found = await detail(normaliseUuid(id as string))
      return found ? json(found) : refused('There is no such change.', 404)
    }),
    // An earlier version of one file against the file now.
    read(':id/compare', async ({ url }, { id }) => {
      const path = pathOf(url)
      const item = (await changes.itemsOf(normaliseUuid(id as string))).find((i) => i.path === path)
      if (!item) return refused('That change did not touch that file.', 404)
      const now = (await options.schema()?.textNow(path)) ?? null
      return json({ path, version: item.after, current: now, same: item.after === now })
    }),
    write('POST', ':id/revert', 'content', async ({ request, principal, client }, { id }) => {
      if (!principal.isAdmin) return refused('Only an administrator reverts a change.', 403)
      const asked = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
      return revert(normaliseUuid(id as string), principal, asked.toWorkspace === true, client)
    }),
  ])

  return {
    routes,

    async handle(
      request: Request,
      principal: Principal,
      rest: string,
      client: Client,
    ): Promise<Response> {
      const call = { request, url: new URL(request.url), principal, client }
      return (
        (await routes.handle(request, rest, call, options.gate)) ??
        refused('There is nothing here.', 404)
      )
    },
  }
}
