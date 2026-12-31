/**
 * The site's changes over HTTP (story 381), at `<plugin>/api/changes`: every
 * merged workspace, direct edit, applied bundle and revert, newest first; one
 * change with each file's text before and after and its pages; a file's
 * versions, each a change that touched it, compared with the file now; and a
 * revert, which is a change of its own, refused where something later touched
 * the same file or page, and which can reopen the work as a workspace. `POST
 * /check { since?, all? }` checks Main as a whole since a change (story 406).
 */

import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { MergeUndo, mayOpenPage, RECYCLE_BIN_KEY, userActor } from '@crombolo/content'
import { normaliseUuid, reached, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  assertTypesBack,
  binnedIn,
  type Change,
  type ChangeItem,
  ChangeRepository,
  type ChangeSource,
  ChangeSourceRepository,
  type Db,
  heldSchemaState,
  LanguageRepository,
  LEFT_OUT_PREFIX,
  Locks,
  NodeRepository,
  type NodeSchemaState,
  PublicAccessRepository,
  recordedState,
  rowLock,
  settleStanding,
  type TransferChange,
  TransferRunRepository,
  UserRepository,
  type Workspace,
  WorkspaceRefusedError,
  WorkspaceRepository,
} from '@crombolo/data'
import { importsForgotten, putRulesLater, type RuleBack, revertRun } from '@crombolo/transfer'
import { changedActions } from './action-modules.ts'
import { recordAudit } from './adapters/audit.ts'
import { doesWords, doneByChanges, fileDid, liveAmong, pathsOf } from './change-does.ts'
import { inOneStep } from './change-only.ts'
import {
  besideRevert,
  type ChangeUndo,
  cannotHold,
  deleteForGood,
  draftsLeft,
  filesBack,
  languagesEmptied,
  type NotBack,
  notBackOf,
  notReopened,
  placesBack,
  readUndo,
  reopenedInWorkspace,
  type UndoItem,
  UndoRefused,
  undoAsks,
  undoesCode,
  undoInTheWay,
  undoInWorkspace,
  undoItems,
  undoName,
} from './change-undo.ts'
import { belowIn, countsOf, type HoldsFile, leftSaid, topOfEach } from './change-undo-below.ts'
import type { DeletedMedia } from './deleted-media.ts'
import { TypeInUseRefused } from './file-merge-refused.ts'
import { type LanguageGone, languageRefusals } from './language-refusals.ts'
import { mediaHands } from './main-files.ts'
import { openPageSaid } from './members-remote.ts'
import { typeKeptTold } from './openable.ts'
import type { PersonalDetailsGuard } from './personal-details.ts'
import type { ReadyPublicFiles } from './public-ready.ts'
import { UNDONE_NOT_FINISHED, wasMade } from './publish-journal.ts'
import { codeWaits, type PublishedCode, publishedCode } from './published-code.ts'
import { type ReopenedFor, shareReopened } from './reopened-for.ts'
import { type Gate, read, routeTable, write } from './route-table.ts'
import { filesInTheWay } from './scheduled-in-main.ts'
import type { SharedCheck } from './shared-check.ts'
import { WAITING_STATES, type WaitingChanges, type WaitingState } from './waiting-changes.ts'
import { FileMergeRefused, type UndonePlan, type WorkspaceSchema } from './workspace-schema.ts'
import { hiddenInChange, isMainName, MAIN_NAME_TAKEN, mayOpenAmong } from './workspaces.ts'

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
const EDITED_SINCE = 'A page it changed was edited since.'

class RevertRefused extends Error {
  constructor(
    readonly findings: string[],
    says = EDITED_SINCE,
  ) {
    super(says)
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
async function pagesSaid(
  db: Db,
  touched: readonly TransferChange[],
  items: readonly ChangeItem[],
  /** Those its reader may not open, which are left out. */
  hidden: ReadonlySet<string>,
) {
  const pages = touched.filter((p) => !hidden.has(normaliseUuid(p.nodeKey)))
  const keys = [...new Set(pages.map((p) => normaliseUuid(p.nodeKey)))]
  const nodes = new Map(
    (await new NodeRepository(db).byKeys(keys)).map((n) => [normaliseUuid(n.key), n]),
  )
  const live = await liveAmong(db, keys)
  const images = await imagesAmong(
    db,
    pages.filter((p) => p.kind === 'media').map((p) => normaliseUuid(p.nodeKey)),
  )
  // Stories 931 and 934: how many went with each it deleted, or moved to the recycle bin.
  const below = countsOf(
    topOfEach(
      new Map<string, { parentKey: string | null }>([...belowIn(items), ...binnedIn(items)]),
      new Set(keys),
    ).values(),
  )
  return pages.map((p) => {
    const key = normaliseUuid(p.nodeKey)
    const node = nodes.get(key)
    const count = below.get(key)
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
      ...(count ? { below: count } : {}),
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

/** Someone lacks a right the undo asks for, found under its locks. */
class UndoNotAllowed extends Error {
  constructor(readonly refusals: string[]) {
    super(NOT_ALLOWED)
  }
}

/** Story 900: a language that goes with what is in it, which nobody has accepted. */
class LanguageNotAccepted extends Error {}

const VALUES_DROPPED = 'language-values-dropped'

/** The languages undoing it takes with something in them: what goes, and what accepts it. Pure. */
const languagesGo = (languages: readonly LanguageGone[]) =>
  languages.flatMap(({ isoCode, name, uses, seen }) => {
    const id = `${VALUES_DROPPED}:${isoCode}`
    return uses
      ? [{ id, name, says: `${uses} Its values go with it.`, accept: `${id}@${seen}` }]
      : []
  })

/** What has to be accepted still. Pure. */
const notAccepted = (languages: readonly LanguageGone[], accepted: readonly string[]) =>
  languagesGo(languages)
    .filter(({ id, accept }) => ![id, accept, VALUES_DROPPED].some((a) => accepted.includes(a)))
    .map(({ id, says }) => `${says} Accept "${id}" or "${VALUES_DROPPED}" to go ahead.`)

const NOT_ALLOWED = 'You may not make every change it holds.'
const NOTHING_LEFT = 'Nothing it changed is left to undo.'
const NOT_YET_REOPENED =
  'Its work can’t be reopened before it is undone, and this makes a change to publish. Undo it and publish that, then undo the undo and choose *Edit in workspace*.'

/** Whether all it would put back is left, and not only what it made itself. Pure. */
const nothingBack = ({ left, pages, files, orders }: ChangeUndo): boolean =>
  left.some(({ why }) => why !== 'madeHere') && pages.length + files.length + orders.length === 0

/** What a person asks with an undo. `inWorkspace`, from a client before 0.118.0, changes nothing. */
interface UndoAsked {
  toWorkspace: boolean
  /** What the reopened workspace is called. */
  name?: string | undefined
  /** What goes with it that they accept. */
  accept: readonly string[]
}

type Named = { isoCode: string; name: string }

const languageItems = (languages: readonly Named[], becomes: 'removed' | 'empty'): UndoItem[] =>
  languages.map(({ isoCode, name }) => ({ kind: 'language', key: isoCode, name, becomes }))

const namesOf = (languages: readonly Named[]) => languages.map(({ name }) => ({ name }))

type Client = { ipAddress: string | null; forwardedFor: string | null }

export function createChangesApi(
  db: Db,
  options: {
    schema: () => WorkspaceSchema | undefined
    /** What the site takes of its own code while it runs (story 1220). */
    codeNotTaken(code: PublishedCode): Promise<string | undefined>
    /** Installs the packages an undo changed, and says so where they aren't (story 1220). */
    packagesSaid?(): Promise<string[]>
    nodeState?: NodeSchemaState
    /** Told after a revert that changed what is served. */
    onReverted?: () => void | Promise<void>
    /** Story 406: Main checked as a whole since a change. */
    check?: () => SharedCheck | undefined
    /** Whether content is changed on another site, so nothing is undone here. */
    locked?: () => boolean
    /** Story 543: asked before each write; refuses a content write on a locked site. */
    gate?: Gate
    /** Story 855: hides the personal details in a table's rows from whoever may not see them. */
    personal?: PersonalDetailsGuard
    /** Story 1147: the changes not published yet; none where workspaces are off. */
    waiting?: () => WaitingChanges | undefined
    /** Where the files that go with a language are. */
    media?: Pick<DeletedMedia, 'remove' | 'holds' | 'bringBack' | 'putAway'>
    /** Story 1000: the files of a publish that was never finished, put right before it is undone. */
    recover?: () => Promise<unknown>
    /** Does what follows an undo, or says it couldn't and does it later. */
    follow?: (name: string, work: () => Promise<void>) => Promise<boolean>
  },
) {
  const changes = new ChangeRepository(db)

  /** Whether the site has a file still: each is asked of its store once for an undo. */
  const holdsFile = (): HoldsFile => {
    const asked = new Map<string, Promise<boolean>>()
    return (src) => {
      const found = asked.get(src) ?? options.media?.holds(src) ?? Promise.resolve(true)
      asked.set(src, found)
      return found
    }
  }

  const personOf = async (key: string) => {
    const found = await new UserRepository(db).byKey(key)
    return found ? { key: found.key, name: found.name } : null
  }

  /** Story 833: who undid a change, by name, and when. */
  async function undoneBy(id: string, hidden: ReadonlySet<string>) {
    const revert = await changes.revertOf(id)
    if (!revert) return null
    const { by, ...rest } = revert
    const drafts = (await draftsOf(id, revert.id)).filter((key) => !hidden.has(key))
    const person = by ? await new UserRepository(db).byKey(by) : undefined
    return { ...rest, by: by && { key: by, name: person?.name ?? null }, drafts }
  }

  /** Story 840: the pages a change made that its undo left as drafts, by key. */
  async function draftsOf(id: string, revertId: string): Promise<string[]> {
    const runs = new TransferRunRepository(db)
    const kept = new Set(
      (await runs.changes(revertId)).flatMap((row) =>
        row.action === 'update' ? [normaliseUuid(row.nodeKey)] : [],
      ),
    )
    return (await runs.changes(id)).flatMap((row) => {
      const key = normaliseUuid(row.nodeKey)
      return row.action === 'create' && kept.has(key) ? [key] : []
    })
  }

  /** Changes as they are answered, each with how it stands, what it did, whose it is and the workspace it is. */
  async function answered(principal: Principal, list: readonly Change[]) {
    const of = await options.waiting?.()?.workspacesOf(principal, list)
    const done = await doneByChanges(
      db,
      list.map(({ id }) => id),
    )
    const ownerOf = ({ madeBy, appliedBy }: Change) => {
      const key = madeBy ?? appliedBy
      return key && normaliseUuid(key) !== RECYCLE_BIN_KEY ? normaliseUuid(key) : null
    }
    const keys = [...new Set(list.flatMap((change) => ownerOf(change) ?? []))]
    const people = new Map(
      (await new UserRepository(db).byKeys(keys)).map((u) => [normaliseUuid(u.key), u.name]),
    )
    return list.map((change) => {
      const state = recordedState(change)
      const workspace = of?.get(change.id)
      const owner = ownerOf(change)
      return {
        ...changeAnswered(change),
        ...(state ? { state, stands: state } : {}),
        does: doesWords(done.get(change.id)?.items ?? [], done.get(change.id)?.files, true),
        owner: owner ? { key: owner, name: people.get(owner) ?? '' } : null,
        ...(workspace ? { workspace } : {}),
      }
    })
  }

  /** Each with the change it undoes, and the one that undid it, by id and name (story 1119). */
  async function withUndos<T extends object>(items: readonly T[]): Promise<T[]> {
    const known = items as ReadonlyArray<T & { id?: string; workspaceKey?: string | null }>
    const undos = await new ChangeSourceRepository(db).undos(
      known.flatMap(({ id, workspaceKey }) => (id ? [{ id, workspaceKey }] : [])),
    )
    return known.map((one) => ({ ...one, ...(one.id ? undos.get(one.id) : {}) }))
  }

  /** The site's changes, newest first; with a state, those not published yet that stand so. */
  async function listed(
    principal: Principal,
    {
      skip,
      take,
      state,
      others = false,
    }: { skip: number; take: number; state: string | null; others?: boolean },
  ): Promise<Response> {
    if (state === null) {
      const page = await changes.list(skip, take)
      return json({ ...page, items: await withUndos(await answered(principal, page.items)) })
    }
    if (!WAITING_STATES.includes(state as WaitingState))
      return refused(
        `Name the state as ${WAITING_STATES.slice(0, -1).join(', ')} or ${WAITING_STATES.at(-1)}.`,
        400,
      )
    const waiting = options.waiting?.()
    if (!waiting) return refused('Workspaces are not turned on for this site.', 404)
    const page = await waiting.list(principal, state as WaitingState, skip, take, others)
    return json({ ...page, items: await withUndos(page.items) })
  }

  /**
   * One by its id: a recorded change, one not published yet that `principal` may open, or the
   * one a workspace or a change from another site was published in.
   */
  async function found(key: string, principal: Principal) {
    const one = await foundAlone(key, principal)
    return one && (await withUndos([one]))[0]
  }

  async function foundAlone(key: string, principal: Principal) {
    const recorded = await detail(key, principal)
    if (recorded) return recorded
    const waiting = options.waiting?.()
    const waits = await waiting?.one(principal, key)
    if (waits) return waits
    const id = await waiting?.heldIn(key)
    return id ? detail(id, principal) : undefined
  }

  /** A change with what it holds: its files, and those of its pages `principal` may open with what each did. */
  async function detail(id: string, principal: Principal) {
    const change = await changes.byId(id)
    if (!change) return undefined
    const all = await changes.itemsOf(id, { pages: true })
    const items = all.filter((i) => i.kind !== 'page')
    const pages = await new TransferRunRepository(db).changes(id)
    const hidden = await hiddenInChange(db, principal, pages, all)
    const open = (await openPagesOf(db, change)).filter((page) => !hidden.has(page.key))
    const [said = changeAnswered(change)] = await answered(principal, [change])
    const done = new Map(
      ((await doneByChanges(db, [id])).get(id)?.items ?? []).map((d) => [d.key, d]),
    )
    const paths = await pathsOf(
      db,
      [...done.keys()].filter((key) => !hidden.has(key)),
      (keys) => mayOpenAmong(db, principal, keys),
    )
    return {
      ...said,
      does: doesWords(
        [...done.values()].filter(({ key }) => !hidden.has(key)),
        items.map(({ before, after }) => fileDid(before, after)),
        true,
      ),
      publishedBy: change.kind === 'merge' && change.madeBy ? await personOf(change.madeBy) : null,
      ...(change.status === 'reverted' ? { undone: await undoneBy(id, hidden) } : {}),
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
      pageChanges: (await pagesSaid(db, pages, all, hidden)).map((page) => {
        const key = normaliseUuid(page.key)
        const it = done.get(key)
        return {
          ...page,
          name: page.name ?? it?.was ?? null,
          ...(it ? { did: it.did } : {}),
          ...(it?.forGood ? { forGood: true } : {}),
          path: paths.get(key) ?? [],
        }
      }),
      // Story 492: what an applied site file wrote that this change does not carry.
      leftOut: all
        .filter((i) => i.path.startsWith(LEFT_OUT_PREFIX))
        .map((i) => i.path.slice(LEFT_OUT_PREFIX.length))
        .sort(),
      ...(open.length > 0
        ? { notes: open.map((p) => ({ key: p.key, says: openPageSaid(p.name) })) }
        : {}),
    }
  }

  /** One transaction under the locks a merge takes, in its order: the schema's first, with files. */
  function asOne(
    files: boolean,
    undo: MergeUndo,
    fn: (tx: Db) => Promise<void>,
    how: Parameters<MergeUndo['committed']>[1],
  ): Promise<void> {
    const content = () =>
      db.locks.withLock(Locks.MediaTree, () =>
        db.locks.withLock(Locks.ContentTree, () =>
          db.transaction(async (tx) => {
            await heldSchemaState(tx)
            return fn(tx)
          }),
        ),
      )
    const whole = () => undo.committed(content, how)
    if (!files) return whole()
    return db.locks.withLock(Locks.Schema, async () => {
      await options.recover?.()
      return whole()
    })
  }

  /** Story 608: what the change made that is in the bin now, which keeps no type it brought. */
  async function goneWith(tx: Db, pages: readonly TransferChange[]): Promise<string[]> {
    const made = pages.filter((p) => p.action === 'create').map((p) => p.nodeKey)
    const nodes = await new NodeRepository(tx).byKeys(made)
    return nodes.filter((node) => node.trashed).map((node) => node.key)
  }

  /** Why this change is not undone at all, for whoever asks. */
  async function undoable(
    id: string,
    principal: Principal,
    holds = holdsFile(),
  ): Promise<{ undo: ChangeUndo } | { no: Response }> {
    if (!hasSection(principal, 'site'))
      return { no: refused('Changes are for people who look after content.', 403) }
    const change = await changes.byId(id)
    if (!change) return { no: refused('There is no such change.', 404) }
    if (change.kind === 'bundle')
      return {
        no: refused('An applied bundle is reverted with `crombolo site revert`.', 409),
      }
    if (change.status !== 'applied')
      return { no: refused('This change was reverted already.', 409) }
    const undo = await readUndo(db, change, principal, holds)
    if (undo.administratorsOnly && !principal.isAdmin)
      return { no: refused('Only an administrator reverts this change.', 403) }
    return { undo }
  }

  /**
   * What covers it, and what it writes and takes. `atOnce` is why it is undone in Main at once,
   * as no workspace holds something in it: every other undo is a change to publish, which asks
   * of its languages then.
   */
  async function placed(undo: ChangeUndo, principal: Principal, handle: Db = db) {
    const { refusals, coverage } = await undoAsks(handle, undo, principal)
    const atOnce = cannotHold(undo)
    const plan: UndonePlan | undefined = await options
      .schema()
      ?.undone(handle, undo.files, undo.added)
    if (atOnce) refusals.push(...languageRefusals(principal, plan?.languages))
    return { refusals, coverage, atOnce, plan }
  }

  const lockedCode = (undo: ChangeUndo, principal: Principal) =>
    !principal.isAdmin && undoesCode(undo) && options.schema()?.codeLocked()
      ? refused('The site’s code is locked, so it is not changed here.', 409)
      : undefined

  async function mayUndo(id: string, principal: Principal): Promise<boolean> {
    if (options.locked?.()) return false
    const found = await undoable(id, principal)
    if ('no' in found || lockedCode(found.undo, principal)) return false
    return (await placed(found.undo, principal)).refusals.length === 0
  }

  /** The languages that come back empty. */
  const emptiedBy = async (undo: ChangeUndo) =>
    (await languagesEmptied(db, undo)).map(({ iso, name }) => ({ isoCode: iso, name }))

  /** What undoing a change would do, for the person asking: nothing is changed. */
  async function preview(
    id: string,
    principal: Principal,
    toWorkspace: boolean,
  ): Promise<Response> {
    const found = await undoable(id, principal)
    if ('no' in found) return found.no
    const { undo } = found
    const { refusals, coverage, atOnce, plan } = await placed(undo, principal)
    if (refusals.length > 0) return refused(NOT_ALLOWED, 403, { refusals })
    const locked = lockedCode(undo, principal)
    if (locked) return locked
    const way = await undoInTheWay(
      db,
      undo,
      options.schema(),
      mayOpenPage(db, userActor(principal)),
    )
    const says = [...way.says]
    const held = atOnce === undefined
    if (atOnce && !principal.isAdmin) says.push(atOnce)
    if (!held) says.push(...(plan?.refusals ?? []))
    if (nothingBack(undo)) says.push(...leftSaid(undo.left, held))
    if (toWorkspace && held) says.push(NOT_YET_REOPENED)
    const emptied = await emptiedBy(undo)
    const languages = await new LanguageRepository(db).all()
    return json({
      id,
      name: undo.change.name,
      items: [
        ...undoItems(undo, new Map(languages.map((l) => [l.isoCode, l.cultureName]))),
        ...languageItems(plan?.languages ?? [], 'removed'),
        ...languageItems(emptied, 'empty'),
      ],
      goes: held ? [] : languagesGo(plan?.languages ?? []),
      covered: coverage.workflows.map(({ workflow, items }) => ({
        workflow: workflow.name,
        items: items.map((i) => i.name),
      })),
      inWorkspace: held,
      mayChoose: false,
      ...(atOnce ? { atOnce } : {}),
      inTheWay: way.rows,
      says,
      notBack: await notBackOf(db, undo, held),
      emptied: namesOf(emptied),
      left: [...leftSaid(undo.left, held), ...(toWorkspace ? notReopened(undo) : [])],
    })
  }

  /** The undo as a change with no workspace: Main stays as it is until that is published. */
  async function hold(undo: ChangeUndo, principal: Principal, client: Client) {
    let change: Workspace | undefined
    const notBack = await notBackOf(db, undo, true)
    const emptied = namesOf(await emptiedBy(undo))
    const files = filesBack(undo)
    try {
      await options.media?.bringBack(files)
      const step = await inOneStep(
        {
          db,
          snapshot: async (id, handle) => {
            await options.schema()?.snapshot(id, handle)
          },
        },
        {
          name: undoName(undo.change).slice(0, 255),
          owner: { key: principal.id, name: principal.name },
          from: { source: 'request', ...client },
        },
        (into) => undoInWorkspace(db, undo, principal, options.schema(), { into }),
      )
      change = step.change
      if (!change) throw new UndoRefused(NOTHING_LEFT)
      // Again, now that something names them, in case they were cleared away meanwhile.
      await options.media?.bringBack(files)
    } catch (error) {
      await options.media?.putAway(files)
      if (error instanceof UndoRefused) return refused(error.message, 409)
      throw error
    }
    await audited(undo, principal, client, `, as the change "${change.name}"`)
    const made = { key: change.key, name: change.name }
    return json({
      revertId: null,
      change: made,
      // What a client before 0.118.0 reads.
      undoWorkspace: made,
      notBack,
      emptied,
      drafts: draftsLeft(undo),
      left: leftSaid(undo.left, true),
    })
  }

  const audited = (undo: ChangeUndo, principal: Principal, client: Client, also = '') =>
    recordAudit(db, {
      category: 'content',
      action: 'Revert',
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'Change',
      entityKey: undo.change.id,
      entityName: undo.change.name,
      detail: `Reverted "${undo.change.name ?? undo.change.id}"${also}`,
      ipAddress: client.ipAddress,
      forwardedFor: client.forwardedFor,
    })

  /** Story 1072: whom a reopened workspace is shared with, as sharing it by hand is recorded: people by key. */
  const sharedAudit = async (
    key: string,
    { owner, people, groups }: ReopenedFor,
    principal: Principal,
    client: Client,
  ) => {
    const workspace = await new WorkspaceRepository(db).byKey(key)
    for (const [action, detail] of [
      ...(owner ? [['Reassign', `Belongs to ${owner.key}, as an API client reopened it`]] : []),
      ...people.map((one) => ['Share', `Shared with ${one.key}`]),
      ...groups.map((one) => ['Share', `Shared with the group "${one.name}" (${one.key})`]),
    ] as Array<[string, string]>)
      await recordAudit(db, {
        category: 'content',
        action,
        source: 'request',
        userKey: principal.id,
        userName: principal.name,
        entityType: 'Workspace',
        entityKey: key,
        entityName: workspace?.name ?? null,
        detail,
        ipAddress: client.ipAddress,
        forwardedFor: client.forwardedFor,
      })
  }

  /**
   * Puts a change back, as a change of its own: its pages through a run's revert,
   * its files as they were before it, all or nothing; then, when asked, its work
   * reopened as a workspace to carry on with. All that only where no workspace holds
   * something in it: any other undo is a change to publish (stories 833 and 1119).
   */
  async function revert(id: string, principal: Principal, asked: UndoAsked, client: Client) {
    await options.recover?.()
    const holds = holdsFile()
    const found = await undoable(id, principal, holds)
    if ('no' in found) return found.no
    const reading = found.undo
    const { change } = reading
    const { refusals, atOnce } = await placed(reading, principal)
    if (refusals.length > 0) return refused(NOT_ALLOWED, 403, { refusals })
    const locked = lockedCode(reading, principal)
    if (locked) return locked
    if (atOnce && !principal.isAdmin) return refused(atOnce, 409)
    if (nothingBack(reading)) return refused(leftSaid(reading.left, !atOnce).join(' '), 409)
    if (asked.toWorkspace && !atOnce) return refused(NOT_YET_REOPENED, 409)
    const mayOpen = mayOpenPage(db, userActor(principal))
    const way = await undoInTheWay(db, reading, options.schema(), mayOpen)
    if (way.changes.length > 0)
      return refused('Something changed later touches the same things; revert that first.', 409, {
        files: way.files,
        changes: way.changes,
        inTheWay: way.rows,
      })
    if (way.moved.length > 0)
      return refused('Something it changed was changed again since.', 409, {
        inTheWay: way.rows,
        findings: way.rows.map((row) => row.name),
      })
    if (way.edited.length > 0)
      return refused(EDITED_SINCE, 409, {
        inTheWay: way.rows,
        findings: way.edited.map((row) => row.name),
      })
    if (way.says.length > 0) return refused(way.says.join(' '), 409, { findings: way.says })
    if (!atOnce) return hold(reading, principal, client)
    const items = reading.files
    const code = publishedCode(
      Object.fromEntries(items.map((item) => [item.path, item.before])),
      Object.fromEntries(items.map((item) => [item.path, item.after])),
    )
    const notTaken = await options.codeNotTaken(code)
    if (notTaken) return refused(notTaken, 409)
    const schema = options.schema()
    const pages = await new TransferRunRepository(db).changes(id)

    const undo = new MergeUndo()
    let applied:
      | {
          after(): Promise<void>
          typesFree(): Promise<void>
          atEnd(): Promise<void>
          /** Runs `work` on Main with its files as they are to be. */
          withFiles<T>(work: () => Promise<T>): Promise<T>
        }
      | undefined
    let publicReady: ReadyPublicFiles | undefined
    let revertId = ''
    let committed = false
    let reopened: { key: string; left: string[]; shared?: ReopenedFor } | undefined
    let written = false
    // A workspace takes a copy of Main's files as it opens.
    const withFiles = schema !== undefined && (items.length > 0 || asked.toWorkspace)
    const warnings: string[] = codeWaits(code)
    let drafts: ReturnType<typeof draftsLeft> = []
    const notBack = await notBackOf(db, reading, false)
    const emptied = namesOf(await emptiedBy(reading))
    const media = filesBack(reading)
    const follow = async (work: () => Promise<void>) => {
      const done = await (options.follow?.(change.name ?? 'A change', work) ??
        work().then(() => true))
      if (!done && !warnings.includes(UNDONE_NOT_FINISHED)) warnings.push(UNDONE_NOT_FINISHED)
    }
    const following: Parameters<MergeUndo['committed']>[1] = {
      written: () => written,
      made: () => wasUndone(id, revertId),
      async follow() {
        committed = true
        if (!applied) return
        await reached('publish:to-place')
        await follow(applied.after)
      },
    }
    try {
      await options.media?.bringBack(media)
      const undoneIn = async (tx: Db) => {
        const record = new ChangeRepository(tx)
        // Asked again under the locks: nothing that decides it has changed since.
        const standing = await record.byId(id)
        if (standing?.status !== 'applied')
          throw new RevertRefused([], 'This change was reverted already.')
        const undoing = await readUndo(tx, standing, principal, holds)
        const now = await placed(undoing, principal, tx)
        if (now.refusals.length > 0) throw new UndoNotAllowed(now.refusals)
        const since = await undoInTheWay(tx, undoing, options.schema())
        if (!now.atOnce || [since.changes, since.moved, since.edited].some((one) => one.length > 0))
          throw new RevertRefused(since.rows.map((row) => row.name))
        if (since.says.length > 0) throw new RevertRefused(since.says, since.says.join(' '))
        const going = now.plan
        if (going && going.refusals.length > 0)
          throw new LanguageNotAccepted(going.refusals.join(' '))
        const asks = notAccepted(going?.languages ?? [], asked.accept)
        if (asks.length > 0) throw new LanguageNotAccepted(asks.join(' '))
        await options.media?.bringBack(media, tx)
        const places = placesBack(tx, undoing)
        drafts = draftsLeft(undoing)
        await places.out()
        // Its pages first, through the revert a run has; it refuses where one was edited since.
        let reverting: string
        let rulesLater: readonly RuleBack[] = []
        if (pages.length > 0) {
          const result = await revertRun(tx, id, {
            mayOpen: mayOpenPage(tx, userActor(principal)),
            beside: besideRevert(undoing),
            drafts: new Set(drafts.map((page) => page.key)),
            limits: new Map(
              undoing.pages.flatMap((p) => (p.back && !p.remake ? [[p.key, p.back]] : [])),
            ),
          })
          if (!result.runId) throw new RevertRefused(result.check.outstanding.map((f) => f.message))
          reverting = result.runId
          rulesLater = result.rulesLater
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
          reverting = await record.begin({
            kind: 'revert',
            name: `Revert of ${change.name ?? 'a change'}`,
            madeBy: principal.id,
            revertsId: id,
          })
          await record.items(
            reverting,
            await importsForgotten(tx, id, await record.itemsOf(id, { pages: true })),
          )
        }

        revertId = reverting
        await deleteForGood(tx, undoing)
        // Then its files, each as it was before the change.
        if (items.length > 0 && schema && going) {
          await filesInTheWay(
            tx,
            Object.entries(going.writes).map(([path, after]) => ({
              path,
              before: going.befores[path] ?? null,
              after,
            })),
          )
          const done = await schema.apply(
            tx,
            {
              ...going,
              conflicts: [],
              problems: [],
              routes: [],
              middleware: [],
              change: 'breaking',
              items: [],
              leaving: new Set(await goneWith(tx, pages)),
            },
            undo,
            { hands: mediaHands(options.media), ...(publicReady ? { ready: publicReady } : {}) },
          )
          await done.afterPages()
          applied = done
          for (const item of items)
            await record.item(reverting, {
              path: item.path,
              kind: item.kind,
              class: item.class,
              before: item.after,
              after: going.writes[item.path] ?? null,
            })
          // Beside them, the user groups that named a language that goes, and any that comes back.
          const own = new Set(items.map((item) => item.path))
          await record.items(
            reverting,
            done.items.filter((item) => !own.has(item.path)),
          )
        }

        await record.items(reverting, await places.rest(reverting))
        // Story 1041: nothing it took out of the bin is left with a type that is still gone.
        await assertTypesBack(
          tx,
          undoing.pages.flatMap((p) => (p.row.action === 'recycle' || p.backTo ? [p.key] : [])),
        )
        await putRulesLater(tx, reverting, rulesLater)
        await applied?.typesFree()
        await applied?.atEnd()

        await settleStanding(tx, reverting)
        await record.closeEditsHolding(reverting)
        if (asked.toWorkspace) {
          const open = () =>
            reopen(
              tx,
              asked.name ?? `Reopened: ${change.name ?? 'A change'}`,
              reverting,
              principal,
              holds,
              change,
            )
          reopened = await (applied ? applied.withFiles(open) : open())
        }
        await reached('publish:all-written')
        written = true
      }
      const undoing = (ready?: ReadyPublicFiles) => {
        publicReady = ready
        return asOne(withFiles, undo, undoneIn, following)
      }
      await (schema && items.length > 0
        ? schema.withPublicOf(
            items.map(({ path, before }) => ({ key: path, line: before })),
            undoing,
          )
        : undoing())
    } catch (error) {
      if (!committed) {
        undo.undo()
        await options.media?.putAway(media)
        if (error instanceof UndoNotAllowed)
          return refused(error.message, 403, { refusals: error.refusals })
        if (error instanceof UndoRefused)
          return refused(`Its work can’t be reopened, so nothing was undone. ${error.message}`, 409)
        if (error instanceof RevertRefused)
          return refused(error.message, 409, { findings: error.findings })
        if (error instanceof TypeInUseRefused)
          return refused(await typeKeptTold(db, principal, error.inUse), 409)
        if (
          error instanceof FileMergeRefused ||
          error instanceof LanguageNotAccepted ||
          error instanceof WorkspaceRefusedError ||
          error instanceof UndoRefused
        )
          return refused(error.message, 409)
        throw error
      }
    }
    await audited(reading, principal, client, reopened ? ', its work reopened as a workspace' : '')
    if (reopened?.shared) await sharedAudit(reopened.key, reopened.shared, principal, client)
    await options.onReverted?.()
    if (code.installs.length > 0) warnings.push(...((await options.packagesSaid?.()) ?? []))
    return json({
      revertId,
      ...(reopened ? { workspace: reopened.key, shared: reopened.shared?.says ?? [] } : {}),
      notBack,
      emptied,
      drafts,
      left: [
        ...leftSaid(reading.left, false),
        ...(reopened ? [...notReopened(reading), ...reopened.left] : []),
      ],
      ...(warnings.length > 0 ? { warnings } : {}),
    })
  }

  /** Whether an undo whose commit was not answered was made: the change's row is locked first, to wait for it. */
  const wasUndone = (id: string, change: string) =>
    db.transaction(async (tx) => {
      await tx.q
        .selectFrom('content_transfer_run')
        .select('id')
        .where('id', '=', id)
        .$call(rowLock(tx, 'update'))
        .executeTakeFirst()
      return change !== '' && (await wasMade(tx, { workspaces: [], change }))
    })

  /** A workspace holding what a change held, now it is undone: its key, and what of it is left out. */
  async function reopen(
    tx: Db,
    name: string,
    undone: string,
    principal: Principal,
    holds: HoldsFile,
    published: Change,
  ): Promise<{ key: string; left: string[]; shared?: ReopenedFor }> {
    const change = await new ChangeRepository(tx).byId(undone)
    if (!change) throw new Error(`The undo ${undone} was not recorded.`)
    const undo = await readUndo(tx, change, principal, holds)
    const { key, notBack } = await reopenedInWorkspace(tx, undo, principal, options.schema(), name)
    const lost = (what: NotBack['what']) =>
      notBack.flatMap((each) => (each.what === what ? [`"${each.name}"`] : [])).join(', ')
    const shared = await shareReopened(tx, published, key, principal)
    return {
      key,
      ...(shared ? { shared } : {}),
      left: [
        ...leftSaid(undo.left, true),
        ...(lost('draft') ? [`Reopened without their draft: ${lost('draft')}.`] : []),
      ],
    }
  }

  interface Call {
    request: Request
    url: URL
    principal: Principal
    client: Client
  }

  const pathOf = (url: URL) => url.searchParams.get('path') ?? ''

  const routes = routeTable<Call>([
    read('', ({ url, principal }) => {
      const skip = Math.max(0, Number(url.searchParams.get('skip') ?? 0) || 0)
      const take = Math.min(200, Math.max(1, Number(url.searchParams.get('take') ?? 50) || 50))
      return listed(principal, {
        skip,
        take,
        state: url.searchParams.get('state'),
        others: url.searchParams.get('others') === 'true',
      })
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
    read(':id', async ({ url, principal }, { id }) => {
      const key = normaliseUuid(id as string)
      const change = await found(key, principal)
      if (!change) return refused('There is no such change.', 404)
      // Story 833: whether this person may undo it, for the screen that offers it.
      return json(
        url.searchParams.get('undo') === 'true'
          ? { ...change, mayUndo: await mayUndo(change.id, principal) }
          : change,
      )
    }),
    // An earlier version of one file against the file now.
    read(':id/compare', async ({ url }, { id }) => {
      const path = pathOf(url)
      const item = (await changes.itemsOf(normaliseUuid(id as string))).find((i) => i.path === path)
      if (!item) return refused('That change did not touch that file.', 404)
      const now = (await options.schema()?.textNow(path)) ?? null
      return json({ path, version: item.after, current: now, same: item.after === now })
    }),
    // Story 833: what undoing it would do, what covers it and what is in the way.
    read(':id/revert', ({ url, principal }, { id }) =>
      preview(
        normaliseUuid(id as string),
        principal,
        url.searchParams.get('toWorkspace') === 'true',
      ),
    ),
    write('POST', ':id/revert', 'content', async ({ request, principal, client }, { id }) => {
      const asked = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
      const name = typeof asked.name === 'string' ? asked.name.trim() : ''
      if (name.length > 255)
        return refused('A workspace needs a name of up to 255 characters.', 400)
      if (isMainName(name)) return refused(MAIN_NAME_TAKEN, 400)
      return revert(
        normaliseUuid(id as string),
        principal,
        {
          toWorkspace: asked.toWorkspace === true,
          name: name || undefined,
          accept: Array.isArray(asked.accept)
            ? asked.accept.filter((a): a is string => typeof a === 'string')
            : [],
        },
        client,
      )
    }),
  ])

  return {
    routes,
    listed,

    async handle(
      request: Request,
      principal: Principal,
      rest: string,
      client: Client,
    ): Promise<Response> {
      const call = { request, url: new URL(request.url), principal, client }
      const answer =
        (await routes.handle(request, rest, call, options.gate)) ??
        refused('There is nothing here.', 404)
      return options.personal ? options.personal.answered(principal, answer) : answer
    },
  }
}
