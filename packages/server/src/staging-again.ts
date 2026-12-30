/**
 * Story 834: a source staged again into the workspace it was staged into before, keeping what was
 * edited there: what it staged last, what it brings now and the workspace as it is are compared
 * item by item, and all of it is staged in one transaction, or none. docs/changes.md, "Keeping
 * edits as a source is staged again". Story 877: an import staged again too, docs/content-transfer.md,
 * "An import into the same workspace again".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { fieldWords, workspaceConflicts } from '@crombolo/content'
import { normaliseUuid, sameValue } from '@crombolo/core'
import {
  ChangeSourceRepository,
  type Db,
  DocumentRepository,
  isDatabaseFile,
  isOrdered,
  type LinkedConflict,
  type LinkedPage,
  type LinkedState,
  Locks,
  orderedUnder,
  orderPlace,
  PageCommentRepository,
  type StagedChange,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceGoLiveRepository,
  WorkspaceRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import {
  type ChangeBundle,
  type ChangeBundlePage,
  type ChangePageState,
  placedIn,
  reordered,
} from '@crombolo/transfer'
import {
  type CarriedMedia,
  type ChangeConflict,
  type ChangeTransferOptions,
  carriedKey,
  createChangeTransfer,
  type KeptEdit,
  liveIn,
  liveOn,
  namedByChange,
  type SitePage,
  type SiteSnapshot,
  type StageOutcome,
  StagingStopped,
  stateOf,
  timesOf,
} from './change-transfer.ts'
import { IMPORT_SOURCE } from './import-source.ts'
import {
  DELETED,
  type End,
  LIVE,
  linkedStateOf,
  MADE,
  PLACE,
  PUBLISHED,
  pageFields,
  type Reading,
  readAs,
  reconcile,
  SCHEDULE,
} from './linked-state.ts'
import { atMainsVersion } from './mains-version.ts'
import { holdStaged, openStaged, stagedKey, stagedKeys, sweepStaged } from './staged-media.ts'
import { createEnds } from './workspace-end.ts'
import { STAGED_WHOLE, sentWords } from './workspaces.ts'

type Difference = Pick<ChangeBundle, 'files' | 'pages'>
type PageKind = ChangeBundlePage['kind']
type Schedules = NonNullable<StagedChange['schedules']>

export interface AgainInput {
  /** The open workspace it is staged into, which the person may work in. */
  workspace: Workspace
  source: string
  /** Story 877: an import, measured from Main now: what the last one staged is as that one left it. */
  imported?: boolean
  /** What the bundle changes, measured from the source's base, with its media. */
  change: ChangeBundle
  media: CarriedMedia
  /** The bundle as this site holds one: what the workspace is remembered as staged from. */
  came: SiteSnapshot
  /** Story 980: what an import brings, and what it replaces with nothing remembered. */
  brought?: SiteSnapshot['brought']
  replacing?: StagedChange['replaced']
  prune: boolean
  /** What a snapshot changes, measured from the same base. */
  difference(snapshot: SiteSnapshot, prune: boolean): Difference
  principal: Principal
  /** Whether the person may discard the workspace, to replace one nobody opened. */
  mayReplace: boolean
  check: boolean
}

/** What staging again did: merged into the workspace, or replaced one nobody had opened. */
type Again = StageOutcome & {
  kept: KeptEdit[]
  replaced: boolean
  /** Story 877: what the last import brought and this one doesn't, as Main has it again. */
  backToMain?: KeptEdit[]
}

export { IMPORT_SOURCE }

/** Something edited in the workspace since the source was staged there. */
interface Edit {
  kind: 'page' | 'file'
  key: string
  field?: string
  name: string
}

/** Thrown to undo what a check staged. */
class Undone extends Error {}

const has = (page: LinkedPage | undefined, field: string) =>
  page !== undefined && field in page.fields
const isLiveField = (field: string) => field === PUBLISHED || field.startsWith(LIVE)
const goesLive = (kind: string) => kind === 'document' || kind === 'element'

/** Whether a page is live, by language where it is in any: the fields the comparison reads. */
function liveFields(state: ChangePageState): Map<string, boolean> {
  const languages = Object.keys(state.names ?? {})
  if (languages.length === 0) return new Map([[PUBLISHED, state.published]])
  const live = liveIn(state)
  return new Map(languages.map((c) => [LIVE + c.toLowerCase(), live.has(c.toLowerCase())]))
}

/** A page's field as a snapshot has it. */
function snapshotField(page: SitePage, field: string): unknown {
  if (field === MADE) return true
  if (field === PLACE) return page.parentKey ? normaliseUuid(page.parentKey) : null
  if (field === SCHEDULE) return timesOf(page.state)
  if (isLiveField(field)) return liveFields(page.state).get(field)
  return pageFields(page.state).get(field) ?? null
}

/** What was edited: what the workspace has that the source did not stage, or no longer as it did. */
export function editsOf(own: End, staged: LinkedState): Edit[] {
  const out: Edit[] = []
  for (const path of new Set([...Object.keys(own.state.files), ...Object.keys(staged.files)])) {
    const mine = path in own.state.files ? own.state.files[path] : (own.texts.get(path) ?? null)
    if (path in staged.files && mine === staged.files[path]) continue
    out.push({ kind: 'file', key: path, name: path })
  }
  for (const key of new Set([...Object.keys(own.state.pages), ...Object.keys(staged.pages)])) {
    const [mine, was] = [own.state.pages[key], staged.pages[key]]
    const name = mine?.name ?? was?.name ?? key
    const reading = own.read.get(key)
    // One deleted there is edited by that alone.
    const gone = reading?.exists !== true
    for (const field of new Set([
      ...Object.keys(mine?.fields ?? {}),
      ...Object.keys(was?.fields ?? {}),
    ])) {
      if (gone && !has(was, DELETED)) {
        out.push({ kind: 'page', key, field: DELETED, name })
        break
      }
      const now = has(mine, field) ? mine?.fields[field] : readAs(reading, field)
      if (has(was, field) && sameValue(now, was?.fields[field])) continue
      out.push({ kind: 'page', key, field, name })
    }
  }
  return out
}

/** A parent's children in the order Main, or a workspace, shows them; `under` as `orderedUnder` says it. */
export async function orderShown(
  db: Db,
  repository: ChangeTransferOptions['repository'],
  under: string | null,
  within?: Workspace,
): Promise<string[]> {
  const { kind, parentKey } = (await orderPlace(db, under)) ?? {
    kind: 'document' as const,
    parentKey: under,
  }
  const pages = new DocumentRepository(db, {
    ...repository,
    kind,
    ...(within ? { workspace: within.id } : {}),
  })
  const { items } = await pages.children(parentKey, 0, 100_000)
  const sorted = new Map(
    within
      ? (await new WorkspaceRepository(db).pending(within.id)).flatMap((p) =>
          p.kind === 'sort' && p.sortOrder !== null ? [[p.nodeId, p] as const] : [],
        )
      : [],
  )
  const placeOf = (n: (typeof items)[number]) => {
    const given = sorted.get(n.id)
    const its = given && (given.baseParentId === null || given.baseParentId === n.parentId)
    return (its ? given.sortOrder : null) ?? n.sortOrder
  }
  return items
    .map((n) => ({ key: normaliseUuid(n.key), at: placeOf(n) }))
    .sort((a, b) => a.at - b.at)
    .map((n) => n.key)
}

/** The order the pages a change placed are left in, by the page above them. */
export async function ordersLeft(
  db: Db,
  repository: ChangeTransferOptions['repository'],
  workspace: Workspace,
  change: Pick<ChangeBundle, 'pages' | 'orders'>,
) {
  const out: NonNullable<SiteSnapshot['orders']> = {}
  for (const { parentKey, keys } of change.orders ?? [])
    out[parentKey ?? ''] = {
      came: keys,
      left: await orderShown(db, repository, parentKey, workspace),
      whole: keys,
    }
  const placed = new Set<string>()
  for (const page of change.pages) {
    const parent = orderedUnder(page.kind, page.parentKey) ?? ''
    if (!page.siblings || placed.has(parent)) continue
    placed.add(parent)
    out[parent] = {
      ...out[parent],
      came: page.siblings.map(normaliseUuid),
      left: await orderShown(db, repository, parent || null, workspace),
    }
  }
  return out
}

const OTHER_CHANGES = 'holds other changes'

/** Story 877: an import's staging as its workspace remembers it: what it changed, not all it carried. */
export const importSnapshot = (staged: LinkedState): SiteSnapshot => ({
  files: {},
  pages: {},
  saysLive: true,
  staged,
})

/**
 * What the source, or an import whatever its file, staged in a workspace last: `unsaid` where one
 * from before 0.116.0 did not say, `not` where something else staged it.
 */
function lastStaged(
  last: { source: string; snapshot: string } | undefined,
  { source, imported }: Pick<AgainInput, 'source' | 'imported'>,
): { before?: SiteSnapshot; remembered: 'said' | 'unsaid' | 'not' } {
  if (!last || (imported ? !last.source.startsWith(IMPORT_SOURCE) : last.source !== source))
    return { remembered: 'not' }
  if (last.snapshot === '{}') return { remembered: 'unsaid' }
  const before = JSON.parse(last.snapshot) as SiteSnapshot
  return (before.staged !== undefined) === (imported === true)
    ? { before, remembered: 'said' }
    : { remembered: 'not' }
}

/** What a workspace nobody opened holds beside what was staged there last: someone's work, or nothing. */
async function heldBeside(
  db: Db,
  workspace: Workspace,
  /** Whether the source, or imports alone, staged all of it. */
  whole: boolean,
): Promise<string | undefined> {
  if (!whole) return OTHER_CHANGES
  if ((await new WorkspaceRequestRepository(db).forWorkspace(workspace.id, 1)).length > 0)
    return 'was sent for approval before'
  if ((await new PageCommentRepository(db).countsIn(workspace.id)).size > 0) return 'has comments'
  return workspace.release ? 'is in a release' : undefined
}

/**
 * Story 877: what an import staged, for the next one to be compared with. Where some of it could
 * not be staged, only what the workspace has of it.
 */
export async function importStaged(
  options: ChangeTransferOptions,
  workspace: Workspace,
  difference: Difference,
  inPart: boolean,
): Promise<LinkedState> {
  const { stagedState, read } = readings(options, options.db, workspace, true)
  const staged = await stagedState(difference)
  if (!inPart) return staged
  const now = await read(staged)
  for (const [path, text] of Object.entries(staged.files))
    if ((now.texts.get(path) ?? null) !== text) delete staged.files[path]
  for (const [key, page] of Object.entries(staged.pages)) {
    if ((now.read.get(key)?.exists === true) === has(page, DELETED)) {
      delete staged.pages[key]
      continue
    }
    for (const [field, value] of Object.entries(page.fields))
      if (!sameValue(valueIn(now, key, field), value)) delete page.fields[field]
    if (Object.keys(page.fields).length === 0) delete staged.pages[key]
  }
  return staged
}

/** Story 877: what two imports into a workspace nobody opened between them left there. Pure. */
export function importsJoined(first: LinkedState, then: LinkedState): LinkedState {
  const pages = { ...first.pages }
  for (const [key, page] of Object.entries(then.pages)) {
    const was = pages[key]
    pages[key] =
      !was || has(was, DELETED) || has(page, DELETED)
        ? page
        : { ...page, fields: { ...was.fields, ...page.fields } }
  }
  return { files: { ...first.files, ...then.files }, pages }
}

/** A page's field as the workspace has it. */
const valueIn = (end: End, key: string, field: string) => {
  const page = end.state.pages[key]
  return has(page, field) ? page?.fields[field] : readAs(end.read.get(key), field)
}

/** How a workspace, and what is staged in it, are read to be compared. */
function readings(options: ChangeTransferOptions, db: Db, workspace: Workspace, imported: boolean) {
  const workspaces = new WorkspaceRepository(db)
  const transfer = createChangeTransfer({ ...options, db })
  const pagesOf = (kind: PageKind, within?: Workspace) =>
    new DocumentRepository(db, {
      ...options.repository,
      ...(within ? { workspace: within.id } : {}),
    }).ofKind(kind)
  const { endOf } = createEnds({
    db,
    repository: options.repository,
    transfer: () => transfer,
    textNow: async (key) => (await options.schema()?.textNow?.(key)) ?? null,
    media: false,
  })

  /** What a source changes, as the workspace would hold it once staged. */
  const stagedState = async (difference: Difference): Promise<LinkedState> => {
    const state = linkedStateOf(difference)
    for (const page of difference.pages) {
      if (page.action === 'delete' || !page.after) continue
      const key = normaliseUuid(page.key)
      const into = state.pages[key] ?? {
        name: page.after.name || key,
        kind: page.kind,
        fields: {},
      }
      delete into.fields[PUBLISHED]
      if (goesLive(page.kind)) {
        const [was, now] = [page.before && liveFields(page.before), liveFields(page.after)]
        for (const [field, live] of now)
          if (live !== (was?.get(field) ?? false)) into.fields[field] = live
        // What it carries that is not live there leaves what is live here as it is.
        const some = page.draft || !page.after.published || page.after.live
        const main = page.before && some ? await pagesOf(page.kind).byKey(key) : undefined
        if (main) {
          const live = liveOn(page, main)
          for (const field of Object.keys(into.fields))
            if (field !== PLACE && !isLiveField(field) && live.keeps(field))
              delete into.fields[field]
        }
      }
      const times = timesOf(page.after)
      if (!sameValue(times, page.before ? timesOf(page.before) : [])) into.fields[SCHEDULE] = times
      if (Object.keys(into.fields).length > 0) state.pages[key] = into
      else delete state.pages[key]
    }
    return state
  }

  /** The workspace now, with whether each page is live as its merge would leave it. */
  const read = async (...also: LinkedState[]): Promise<End> => {
    const now = (await workspaces.byId(workspace.id)) as Workspace
    const end = await endOf(now, ...also)
    const schedules = new Map(
      (now.stagedChanges ?? []).flatMap((c) =>
        (c.schedules ?? []).map((s) => [normaliseUuid(s.key), s.entries] as const),
      ),
    )
    const own = new Map(end.change.pages.map((p) => [normaliseUuid(p.key), p]))
    const rebased = imported ? await workspaces.allStagedBases(now.id) : undefined
    for (const [key, reading] of end.read) {
      const page = end.state.pages[key]
      const fields: Record<string, unknown> = { ...page?.fields }
      delete fields[PUBLISHED]
      if (reading.exists && goesLive(reading.kind)) {
        const live = await pagesOf(reading.kind, now).workspaceLiveness(key)
        if (live) {
          const languages = Object.keys(reading.state.names ?? {})
          reading.state.published = live.live
          delete reading.state.live
          if (languages.length > 0) {
            const up = live.cultures.filter((c) => c.live).map((c) => c.culture)
            reading.state.published = up.length > 0
            reading.state.live = up
            for (const c of live.cultures)
              if (c.live !== c.was) fields[LIVE + c.culture.toLowerCase()] = c.live
          } else if (live.live !== live.was) fields[PUBLISHED] = live.live
        }
      }
      const times = own.get(key)?.after?.schedule ?? schedules.get(key)
      if (times && !(DELETED in fields)) fields[SCHEDULE] = timesOf({ schedule: times } as never)
      // Story 877: what an import brought over a later change in Main is its change still, though
      // the page began the same.
      if (rebased && reading.exists)
        for (const field of Object.keys(rebased.get(key) ?? {}))
          if (!(field in fields)) fields[field] = readAs(reading, field)
      if (Object.keys(fields).length > 0)
        end.state.pages[key] = {
          name: page?.name ?? reading.state.name,
          kind: reading.kind,
          fields,
        }
      else delete end.state.pages[key]
    }
    return end
  }
  return { transfer, pagesOf, stagedState, read }
}

/** The keys in one order that the other has too. */
const shared = (keys: readonly string[], other: readonly string[]) => {
  const there = new Set(other)
  return keys.filter((k) => there.has(k))
}

export async function stageAgain(
  options: ChangeTransferOptions,
  input: AgainInput,
): Promise<Again> {
  const { media } = input
  const refusal = (conflicts: ChangeConflict[]) => ({
    workspace: undefined,
    skipped: [],
    refused: true,
    conflicts: conflicts.map((c) => ({ ...c, change: input.change.key })),
    kept: [],
    replaced: false,
  })
  const store = options.media.store
  let done: Again | undefined
  let replacing: Array<[key: string, bytes: Uint8Array]> = []
  let held: string[] = []
  const letGo = async () => {
    for (const key of held) await store.delete(stagedKey(input.workspace.key, key))
    held = []
  }
  try {
    await options.db.locks.withLock(Locks.Schema, () =>
      options.db.locks.withLock(Locks.MediaTree, () =>
        new DocumentRepository(options.db, options.repository).atomically(async (_all, tx) => {
          held = []
          try {
            const staged = await stageOn(options, tx, input)
            if (input.check) {
              done = staged
              throw new Undone()
            }
            if (staged.replaced) {
              const { delta: _, ...outcome } = staged
              done = outcome
              return
            }
            // A file under a key the workspace lacks is held before the commit, one it has after,
            // but every one is read before: a file changed since the check undoes it all.
            replacing = []
            const has = new Set(await stagedKeys(store, input.workspace.key))
            const named = namedByChange(staged.delta)
            for (const [url, file] of media) {
              const key = carriedKey(options.media, url)
              if (!key || (!named.has(url) && !has.has(key))) continue
              const bytes = typeof file === 'function' ? await file() : file
              if (has.has(key)) {
                const now = await openStaged(store, input.workspace.key, key)
                if (!now || !Buffer.from(await now.bytes()).equals(Buffer.from(bytes)))
                  replacing.push([key, bytes])
              } else {
                held.push(key)
                await holdStaged(store, input.workspace.key, key, bytes)
              }
            }
            const { delta: _, ...outcome } = staged
            done = outcome
          } catch (error) {
            await letGo()
            throw error
          }
        }),
      ),
    )
  } catch (error) {
    if (error instanceof Undone && done) return { ...done, workspace: undefined }
    await letGo()
    // What a workspace that was not opened after all holds staged.
    if (input.workspace.stagedAsCame) await sweepStaged(options.db, store)
    if (error instanceof StagingStopped) return refusal(error.conflicts)
    throw error
  }
  if (done?.replaced) await sweepStaged(options.db, store)
  for (const [key, bytes] of replacing) await holdStaged(store, input.workspace.key, key, bytes)
  return done as Again
}

/** The staging itself, in the transaction `db` is: it throws `StagingStopped` to undo it. */
async function stageOn(
  options: ChangeTransferOptions,
  db: Db,
  input: AgainInput,
): Promise<Again & { delta: Difference }> {
  const { change, prune } = input
  const imported = input.imported === true
  const source = imported ? 'the import' : input.source
  const workspaces = new WorkspaceRepository(db)
  const files = new WorkspaceFileRepository(db)
  const sources = new ChangeSourceRepository(db)
  const stop = (conflicts: Array<Omit<ChangeConflict, 'change'>>): never => {
    throw new StagingStopped(conflicts.map((c) => ({ change: change.key, ...c })))
  }

  await new WorkspaceGoLiveRepository(db).locked(input.workspace.id)
  await files.hold(input.workspace.id)
  const workspace = (await workspaces.byId(input.workspace.id)) as Workspace | undefined
  if (workspace?.state !== 'open')
    return stop([
      {
        item: 'workspace',
        says: `"${input.workspace.name}" is no longer open, so nothing was staged.`,
      },
    ])
  if (workspace.sent)
    return stop([
      { item: 'workspace', says: `${sentWords(workspace)}, so nothing was staged into it.` },
    ])
  const locked = (and = '') =>
    stop([
      {
        item: 'workspace',
        says: `"${workspace.name}" is locked${and}, so nothing was staged. ${STAGED_WHOLE}`,
      },
    ])
  const last = await sources.stagedIn(workspace.id)
  const { before, remembered } = lastStaged(last, input)
  const undone = last && (JSON.parse(last.snapshot) as Partial<SiteSnapshot>).undone
  const remembers = {
    ...(input.brought ? { brought: input.brought } : {}),
    ...(undone ? { undone } : {}),
  }
  const versioned = await atMainsVersion(options.schema()?.textNow)
  if (before) versioned.record(before.files)
  if (before?.staged) versioned.record(before.staged.files)
  if (workspace.stagedAsCame) {
    if (!input.mayReplace) return locked()
    const holds = await heldBeside(
      db,
      workspace,
      remembered !== 'not' &&
        (workspace.stagedChanges?.length === 1 || (imported && before?.alone === true)),
    )
    if (holds) return locked(` and ${holds}`)
  } else if (imported && remembered === 'unsaid')
    return stop([
      {
        item: 'workspace',
        says: `"${workspace.name}" was last imported into before version 0.116.0 and opened since, so what was changed there isn't known. Nothing was staged.`,
      },
    ])

  const { transfer, pagesOf, stagedState, read } = readings(options, db, workspace, imported)
  if (before && !before.saysLive)
    for (const [key, { state }] of Object.entries(before.pages)) {
      const live = input.came.pages[key]?.state.live
      if (state.published && live) state.live = live
    }
  const came = await stagedState(change)
  const asked: LinkedState = before?.staged
    ? structuredClone(before.staged)
    : before
      ? await stagedState(input.difference(before, before.prune ?? prune))
      : { files: {}, pages: {} }
  const own = await read(asked, came)

  // What the workspace still has as the source staged it is the source's, though the source's
  // base has moved since to hold it too.
  if (before) {
    for (const [path, text] of Object.entries(own.state.files))
      if (!(path in asked.files) && text !== null && before.files[path] === text) {
        asked.files[path] = text
        if (!(path in came.files) && input.came.files[path] !== undefined)
          came.files[path] = input.came.files[path] ?? null
      }
    for (const [key, page] of Object.entries(own.state.pages)) {
      const [then, now] = [before.pages[key], input.came.pages[key]]
      if (!then) continue
      for (const [field, value] of Object.entries(page.fields)) {
        if (field === DELETED || has(asked.pages[key], field)) continue
        if (!sameValue(snapshotField(then, field), value)) continue
        const was = asked.pages[key] ?? { name: page.name, kind: page.kind, fields: {} }
        was.fields[field] = value
        asked.pages[key] = was
        if (!now || has(came.pages[key], field) || has(came.pages[key], DELETED)) continue
        const into = came.pages[key] ?? { name: page.name, kind: page.kind, fields: {} }
        into.fields[field] = snapshotField(now, field)
        came.pages[key] = into
      }
    }
  }

  const edits = editsOf(own, asked)
  if (workspace.stagedAsCame) {
    // One staged before 0.114.0 does not say whether it held work already. An import could only go
    // into one nobody had opened.
    if (!before?.alone && !(imported && !before) && edits.length > 0)
      return locked(` and ${OTHER_CHANGES}`)
    return replaced(workspace)
  }
  const pending = await workspaces.pending(workspace.id)
  const nodes = pagesOf('document', workspace).nodes

  /** The pages above one as the workspace has it, by key, nearest last. */
  const above = async (key: string, parentKey?: string | null): Promise<string[]> => {
    const out: string[] = []
    const seen = new Set<number>()
    const from = parentKey === undefined ? key : parentKey
    let node = from ? await nodes.byKey(from) : undefined
    if (node && parentKey !== undefined) out.push(node.key)
    while (node && !seen.has(node.id)) {
      seen.add(node.id)
      const at = node.id
      const moved = pending.find((p) => p.kind === 'move' && p.nodeId === at)
      const parent = moved?.targetParentId ?? node.parentId
      node = parent > 0 ? await nodes.byId(parent) : undefined
      if (node) out.push(node.key)
    }
    return out.map(normaliseUuid)
  }

  // What an edit, or a comment on a page the source made, needs: the pages above it, and any
  // it names.
  const [needed, neededIfMade] = [new Set<string>(), new Set<string>()]
  for (const edit of edits)
    if (edit.kind === 'page' && own.read.get(edit.key)?.exists)
      for (const key of await above(edit.key)) needed.add(key)
  for (const key of (await new PageCommentRepository(db).countsIn(workspace.id)).keys()) {
    neededIfMade.add(key)
    for (const parent of await above(key)) neededIfMade.add(parent)
  }
  const written = edits
    .map((e) =>
      e.kind === 'file'
        ? (own.texts.get(e.key) ?? own.state.files[e.key] ?? '')
        : JSON.stringify(
            (e.field && own.state.pages[e.key]?.fields[e.field]) ??
              readAs(own.read.get(e.key), e.field ?? '') ??
              '',
          ),
    )
    .join('\n')
    .toLowerCase()
  const holds = (key: string, made: boolean) =>
    needed.has(key) ||
    (made && neededIfMade.has(key)) ||
    written.includes(key) ||
    written.includes(key.replaceAll('-', ''))

  const schema = options.schema()
  const reconciled = await reconcile({
    incoming: change,
    theirs: came,
    agreed: asked,
    own,
    conflicts: [],
    merged: async (path, base, mine, theirs) => schema?.merged?.(path, base, mine, theirs),
    source: { holds },
  })
  const clashes: Array<Omit<ChangeConflict, 'change'>> = reconciled.fresh.map((c) =>
    said(source, c),
  )

  // Under a page the workspace deleted, it would go with it.
  for (const page of reconciled.pages) {
    if (page.action === 'delete') continue
    const key = normaliseUuid(page.key)
    const gone = (await above(key, page.parentKey)).find((k) =>
      pending.some((p) => (p.kind === 'trash' || p.kind === 'delete') && p.key === k),
    )
    if (!gone || reconciled.takenBack.some((t) => t.page === gone && t.kind === 'trash')) continue
    if (has(came.pages[gone], DELETED)) continue
    const name = page.after?.name || key
    const parent = pending.find((p) => p.key === gone)?.name ?? gone
    clashes.push({
      item: `"${name}"`,
      says: `"${name}" was changed in ${source}, and "${parent}" above it was deleted in the workspace.`,
      page: key,
      field: DELETED,
    })
  }

  const orders = await ordersOf()
  clashes.push(...orders.clashes)
  if (clashes.length > 0) stop(clashes)

  // Written from here on.
  for (const { page, kind } of reconciled.takenBack)
    for (const waiting of pending)
      if (waiting.key && normaliseUuid(waiting.key) === page)
        await workspaces.dropPending(
          workspace.id,
          waiting.nodeId,
          kind === 'move' ? ['move'] : ['trash', 'delete'],
        )
  // A file the source no longer changes is as Main has it now.
  const back: string[] = []
  const delta: Difference = { pages: reconciled.pages, files: [] }
  for (const file of reconciled.files) {
    if (file.path in came.files) {
      delta.files.push(file)
      continue
    }
    const main = (await schema?.textNow?.(file.path)) ?? null
    back.push(file.path)
    await files.rebase(workspace.id, file.path, main, file.before)
    if (main !== file.before) delta.files.push({ ...file, after: main })
  }

  const named = namedByChange(delta)
  const entries = workspace.stagedChanges ?? []
  const entry =
    entries.find((c) => normaliseUuid(c.key) === before?.change) ??
    (before && !before.change && entries.length === 1 ? entries[0] : undefined)
  const staging: ChangeBundle = {
    ...change,
    key: entry?.key ?? change.key,
    name: entry?.name ?? change.name,
    ...delta,
    // Settled below, against the order the workspace has.
    orders: undefined,
  }
  const outcome = await transfer.stage(
    [
      {
        change: staging,
        media: new Map([...input.media].filter(([url]) => named.has(url))),
      },
    ],
    input.principal,
    workspace,
    true,
    false,
    false,
    'again',
  )
  if (outcome.refused || outcome.conflicts.length > 0) stop(outcome.conflicts)

  // One the source made and no longer brings is gone from the workspace, not left in its bin.
  const unmade = new Set<string>()
  for (const page of delta.pages) {
    const key = normaliseUuid(page.key)
    if (page.action !== 'delete' || !has(asked.pages[key], MADE)) continue
    unmade.add(key)
    await pagesOf(page.kind, workspace).delete(key)
  }
  const live = new Map<string, Array<{ culture: string | null; up: boolean }>>()
  for (const { page, field, take } of reconciled.beside) {
    if (field === SCHEDULE) continue
    const culture = field === PUBLISHED ? null : field.slice(LIVE.length)
    const stands = await pagesOf((own.read.get(page) as Reading).kind, workspace).workspaceLiveness(
      page,
    )
    const was = culture
      ? stands?.cultures.find((c) => c.culture.toLowerCase() === culture)?.was
      : stands?.was
    const up = take.value ? take.value.value === true : was === true
    live.set(page, [...(live.get(page) ?? []), { culture, up }])
  }
  for (const [page, changes] of live) await setLive(page, changes)
  for (const path of back) if (isDatabaseFile(path)) await files.follow(workspace.id, path, null)
  await orders.settle()

  // When its pages go live and come down is the staged change's to say.
  const now = (await workspaces.byId(workspace.id)) as Workspace
  const times = new Map<string, Schedules[number]>()
  for (const one of entries) for (const s of one.schedules ?? []) times.set(normaliseUuid(s.key), s)
  const incoming = new Map(change.pages.map((p) => [normaliseUuid(p.key), p]))
  const timed = [
    ...delta.pages.flatMap((p) => (p.after?.schedule ? [normaliseUuid(p.key)] : [])),
    ...reconciled.beside.flatMap((b) => (b.field === SCHEDULE ? [b.page] : [])),
  ]
  for (const key of timed) {
    const page = incoming.get(key)
    if (page?.after?.schedule)
      times.set(key, { key, kind: page.kind, entries: page.after.schedule })
    else times.delete(key)
  }
  for (const key of unmade) times.delete(key)
  const stagedNow = (now.stagedChanges ?? []).map((one) => {
    const { schedules: _, filed: __, replaced: ___, ...rest } = one
    const filed = one.filed?.filter((f) => !unmade.has(f.key))
    const mine = normaliseUuid(one.key) === normaliseUuid(staging.key) ? [...times.values()] : []
    const bases = structuredClone(one.bases)
    for (const { page, field } of reconciled.undone) delete bases?.[page]?.[field]
    return {
      ...rest,
      ...(bases ? { bases } : {}),
      ...(filed?.length ? { filed } : {}),
      ...(mine.length > 0 ? { schedules: mine } : {}),
      ...(normaliseUuid(one.key) !== normaliseUuid(staging.key)
        ? one.replaced && { replaced: one.replaced }
        : input.replacing?.length && { replaced: input.replacing }),
    }
  })
  await workspaces.setStaged(workspace.id, stagedNow, false)

  // A page with nothing of its own left is Main's again.
  const settled = await read(asked, came)
  for (const key of new Set(reconciled.undone.map((u) => u.page))) {
    const fields = Object.keys(settled.state.pages[key]?.fields ?? {})
    const node = fields.some((f) => f !== PLACE && f !== SCHEDULE)
      ? undefined
      : await nodes.byKey(key)
    if (node && node.workspaceId === null) await workspaces.dropPage(workspace.id, node.id)
  }

  const after = await read(asked, came)
  const lost = check(after)
  if (lost.length > 0) stop(lost)
  if (imported) await measuredFromMain(after)

  await sources.staged(
    workspace.id,
    input.source,
    JSON.stringify({
      ...(imported ? importSnapshot(came) : input.came),
      ...remembers,
      change: normaliseUuid(staging.key),
      prune,
      orders: await orders.left(),
    } satisfies SiteSnapshot),
  )

  // Main moved on beside what was taken: asked as the workspace is published.
  const ids = (await Promise.all(delta.pages.map((p) => nodes.byKey(p.key)))).flatMap(
    (n) => n?.id ?? [],
  )
  const later =
    ids.length > 0 ? await workspaceConflicts(db, options.repository, workspace, ids) : []

  const kept = new Map<string, KeptEdit>()
  for (const { kind, key, name } of editsOf(after, came))
    if (edits.some((e) => e.kind === kind && e.key === key))
      kept.set(`${kind} ${key}`, { kind, key, name })
  const notes: ChangeConflict[] = [
    ...(outcome.notes ?? []),
    ...reconciled.stays.map((s) => ({
      change: change.key,
      item: s.kind === 'file' ? s.name : `"${s.name}"`,
      says: `${s.kind === 'file' ? s.name : `"${s.name}"`} is no longer changed by ${source}, and stays as it was edited in the workspace.`,
    })),
    ...later
      .filter((c) => reconciled.decided.get(`${normaliseUuid(c.key)}#${c.field}`) === 'taken')
      .map((c) => ({
        change: change.key,
        item: `"${c.name}"`,
        says: `"${c.name}": ${fieldWords(c.field)} was changed in Main too. Choose which to keep in the workspace's conflicts.`,
      })),
    ...orders.unknown.map((name) => ({
      change: change.key,
      item: name,
      says: `The order of the pages under ${name} was left as it is in the workspace.`,
    })),
  ]
  return {
    ...outcome,
    workspace: (await workspaces.byId(workspace.id)) as Workspace,
    ...(notes.length > 0 ? { notes } : { notes: undefined }),
    kept: [...kept.values()],
    replaced: false,
    ...(imported ? { backToMain: await wentBack(after) } : {}),
    delta,
  }

  /** What the last import brought, and this one doesn't, that nobody edited and Main hasn't itself. */
  async function wentBack(after?: End): Promise<KeptEdit[]> {
    const out: KeptEdit[] = []
    const edited = new Set(edits.map((e) => `${e.key}#${e.field ?? ''}`))
    for (const [path, text] of Object.entries(asked.files)) {
      if (path in came.files || edited.has(`${path}#`)) continue
      if (((await options.schema()?.textNow?.(path)) ?? null) === text) continue
      out.push({ kind: 'file', key: path, name: path })
    }
    for (const [key, page] of Object.entries(asked.pages)) {
      const now = came.pages[key]
      if (has(now, DELETED) || edited.has(`${key}#${DELETED}`)) continue
      if (has(page, MADE)) {
        if (!now && !after?.read.get(key)?.exists) out.push({ kind: 'page', key, name: page.name })
        continue
      }
      const main = await pagesOf(page.kind as PageKind).byKey(key)
      const inMain = pageFields(main ? stateOf(main) : null)
      const back = Object.entries(page.fields).some(
        ([field, value]) =>
          !has(now, field) &&
          !edited.has(`${key}#${field}`) &&
          !(inMain.has(field) && sameValue(inMain.get(field), value)),
      )
      if (back) out.push({ kind: 'page', key, name: page.name })
    }
    return out
  }

  /**
   * Story 877: what the import brought stands against Main as it is now, as a new import's does,
   * whatever the page or file began as. What someone edited keeps the base it had.
   */
  async function measuredFromMain(after: End): Promise<void> {
    for (const [path, text] of Object.entries(came.files)) {
      if ((after.texts.get(path) ?? null) !== text) continue
      const main = change.files.find((f) => f.path === path)?.before ?? null
      const own = after.change.files.find((f) => f.path === path)
      if ((own ? own.before : text) !== main)
        await files.rebase(input.workspace.id, path, main, text)
    }
    const began = new Map(after.change.pages.map((p) => [normaliseUuid(p.key), p.before]))
    const bases: NonNullable<StagedChange['bases']> = {}
    const settled = new Set<string>()
    for (const [key, page] of Object.entries(came.pages)) {
      const [main, from] = [incoming.get(key)?.before, began.get(key)]
      if (!main || !from) continue
      const [mainHas, fromHas] = [pageFields(main), pageFields(from)]
      for (const [field, value] of Object.entries(page.fields)) {
        if (field === PLACE || field === SCHEDULE || isLiveField(field)) continue
        if (!sameValue(valueIn(after, key, field), value)) continue
        settled.add(`${key}#${field}`)
        const base = mainHas.get(field) ?? null
        if (!sameValue(base, fromHas.get(field) ?? null))
          bases[key] = { ...bases[key], [field]: base }
      }
    }
    const held = ((await workspaces.byId(input.workspace.id)) as Workspace).stagedChanges ?? []
    const next = held.map((one) => {
      const { bases: was = {}, ...rest } = one
      const kept: NonNullable<StagedChange['bases']> = {}
      for (const [key, fields] of Object.entries(was))
        for (const [field, base] of Object.entries(fields))
          if (!settled.has(`${key}#${field}`)) kept[key] = { ...kept[key], [field]: base }
      if (normaliseUuid(one.key) === normaliseUuid(staging.key))
        for (const [key, fields] of Object.entries(bases)) kept[key] = { ...kept[key], ...fields }
      return { ...rest, ...(Object.keys(kept).length > 0 ? { bases: kept } : {}) }
    })
    await workspaces.setStaged(input.workspace.id, next, false)
  }

  /** Story 843: one nobody opened is discarded, and the source staged into a new one in its place. */
  async function replaced(old: Workspace): Promise<Again & { delta: Difference }> {
    const { principal, check, media } = input
    await workspaces.discard(old.id, principal.id, { quiet: check })
    const outcome = await transfer.stage(
      [{ change, media }],
      principal,
      undefined,
      check,
      false,
      false,
      'anew',
    )
    if (outcome.refused || !outcome.workspace) return stop(outcome.conflicts)
    const { id } = outcome.workspace
    await workspaces.rename(id, old.name)
    if (input.replacing?.length) await workspaces.sayReplaced(id, change.key, input.replacing)
    await sources.staged(
      id,
      input.source,
      JSON.stringify({
        ...(imported
          ? importSnapshot(
              await importStaged(
                { ...options, db },
                outcome.workspace,
                change,
                outcome.conflicts.length > 0,
              ),
            )
          : input.came),
        ...remembers,
        change: normaliseUuid(change.key),
        prune,
        orders: await ordersLeft(db, options.repository, outcome.workspace, change),
        alone: true,
      } satisfies SiteSnapshot),
    )
    return {
      ...outcome,
      workspace: (await workspaces.byId(id)) as Workspace,
      kept: [],
      replaced: true,
      ...(imported ? { backToMain: await wentBack() } : {}),
      delta: { files: [], pages: [] },
    }
  }

  /** A page put live or taken down in the workspace, whole or by language. */
  async function setLive(page: string, changes: Array<{ culture: string | null; up: boolean }>) {
    const pages = pagesOf((own.read.get(page) as Reading).kind, workspace)
    const made = (await pages.nodes.byKey(page))?.workspaceId === (workspace as Workspace).id
    const some = (up: boolean) => {
      const those = changes.filter((c) => c.up === up).map((c) => c.culture)
      return those.length === 0 ? undefined : those.includes(null) ? null : (those as string[])
    }
    const [up, down] = [some(true), some(false)]
    if (up !== undefined)
      await (made
        ? pages.arrivesLive(page, up)
        : pages.bringBack(page, up, { beneathUnpublished: true }))
    if (down === undefined) return
    if (made) await pages.arrivesDown(page, down)
    const stands = await pages.workspaceLiveness(page)
    const still = down
      ? stands?.cultures.some((c) => c.live && down.includes(c.culture.toLowerCase()))
      : stands?.live
    if (still) await pages.unpublish(page, down)
    if (made && down && stands?.cultures.every((c) => !c.live)) await pages.arrivesDown(page)
  }

  /** What the staging would have lost of the workspace's edits, or not done: nothing, or it stops. */
  function check(after: End): Array<Omit<ChangeConflict, 'change'>> {
    const out: Array<Omit<ChangeConflict, 'change'>> = []
    const taken = new Map(delta.pages.map((p) => [normaliseUuid(p.key), p]))
    const takenFiles = new Map(delta.files.map((f) => [f.path, f]))
    for (const { kind, key, field, name } of edits) {
      if (kind === 'file') {
        const file = takenFiles.get(key)
        const wanted = file ? file.after : (own.texts.get(key) ?? null)
        if ((after.texts.get(key) ?? null) !== wanted)
          out.push({
            item: name,
            says: `${name} was edited in the workspace, and would not be kept.`,
            file: key,
          })
        continue
      }
      if (field === undefined) continue
      const now = valueIn(after, key, field)
      if (sameValue(now, valueIn(own, key, field))) continue
      const merged = reconciled.decided.get(`${key}#${field}`) === 'taken'
      const wanted = pageFields(taken.get(key)?.after ?? null).get(field)
      if (merged && sameValue(now, wanted)) continue
      out.push({
        item: `"${name}"`,
        says: `"${name}": ${fieldWords(field)} was edited in the workspace, and would not be kept.`,
        page: key,
        field,
      })
    }
    const missed = (key: string, name: string, field: string) =>
      out.push({
        item: `"${name}"`,
        says: `"${name}": ${fieldWords(field)} could not be staged beside what was edited in the workspace.`,
        page: key,
        field,
      })
    for (const page of delta.pages) {
      const key = normaliseUuid(page.key)
      const name = page.after?.name || page.before?.name || key
      const exists = after.read.get(key)?.exists === true
      if (exists === (page.action === 'delete')) missed(key, name, DELETED)
    }
    for (const file of delta.files)
      if ((after.texts.get(file.path) ?? null) !== file.after)
        out.push({
          item: file.path,
          says: `${file.path} could not be staged beside what was edited in the workspace.`,
          file: file.path,
        })
    for (const [id, decision] of reconciled.decided) {
      const at = id.indexOf('#')
      if (decision !== 'taken' || at !== 36) continue
      const [key, field] = [id.slice(0, at), id.slice(at + 1)]
      const page = taken.get(key)
      if (field === MADE || field === DELETED || page?.action === 'delete') continue
      if (!after.read.get(key)?.exists) continue
      const now = valueIn(after, key, field)
      const wanted = came.pages[key]?.fields[field]
      const exact = isLiveField(field) || field === PLACE
      if (!has(came.pages[key], field)) continue
      if (sameValue(now, wanted)) continue
      if (!exact && !sameValue(now, valueIn(own, key, field))) continue
      if (!exact && page && sameValue(now, pageFields(page.after).get(field))) continue
      missed(key, came.pages[key]?.name ?? key, field)
    }
    return out
  }

  /**
   * The order of the pages under each parent the source places pages under: what the source
   * made of it last and makes of it now, and what the workspace has.
   */
  async function ordersOf() {
    const shown = (parentKey: string | null, within?: Workspace) =>
      orderShown(db, options.repository, parentKey, within)
    const tops = new Map([
      [orderedUnder('media', null), 'the top level of Media'],
      [orderedUnder('element', null), 'the top level of the Library'],
    ])
    const wanted = new Map<string, string[]>()
    const whole = new Map((change.orders ?? []).map((o) => [o.parentKey ?? '', o.keys]))
    for (const [parent, keys] of whole) wanted.set(parent, keys)
    // One the last import put in order, and this one has as Main does.
    for (const [parent, { whole: was }] of Object.entries(before?.orders ?? {}))
      if (was && !whole.has(parent)) wanted.set(parent, await shown(parent || null))
    for (const page of change.pages)
      if (page.siblings && isOrdered(page.kind))
        wanted.set(orderedUnder(page.kind, page.parentKey) ?? '', page.siblings.map(normaliseUuid))
    const placedBy = (state: LinkedState, under: string, order: readonly string[]) => {
      const parent = tops.has(under) ? '' : under
      return order.filter((key) => {
        const fields = state.pages[key]?.fields
        return (
          fields !== undefined &&
          PLACE in fields &&
          ((fields[PLACE] as string | null) ?? '') === parent
        )
      })
    }
    const placed = (main: readonly string[], keys: readonly string[], order: readonly string[]) => {
      let out = [...main]
      for (const key of keys)
        out = placedIn(out, key, order) ?? [...out.filter((k) => k !== key), key]
      return out
    }
    const clashes: Array<Omit<ChangeConflict, 'change'>> = []
    const unknown: string[] = []
    const plans: Array<{
      parent: string
      order: string[]
      base: string[]
      left?: string[]
      whole?: string[]
    }> = []
    for (const [parent, order] of wanted) {
      const main = await shown(parent || null)
      const now = await shown(parent || null, workspace)
      const put = whole.get(parent)
      const start = put ? reordered(main, put) : main
      const fresh = placed(start, placedBy(came, parent, order), order)
      const then =
        before?.orders?.[parent] ?? (before && put ? { came: main, left: main } : undefined)
      const earlier =
        then &&
        placed(
          then.whole ? reordered(main, then.whole) : main,
          placedBy(asked, parent, then.came),
          then.came,
        )
      const node = parent ? await nodes.byKey(parent) : undefined
      const place = await orderPlace(db, parent || null)
      const name =
        tops.get(parent) ??
        (parent ? `"${node?.text ?? came.pages[parent]?.name ?? parent}"` : 'the top level')
      const alike = (a: readonly string[], b: readonly string[], among: readonly string[]) =>
        shared(shared(a, b), among).join() === shared(shared(b, a), among).join()
      const edited = then ? !alike(now, then.left, now) : false
      let base = now
      if (earlier && !alike(earlier, fresh, now) && !alike(now, fresh, earlier)) {
        if (edited)
          clashes.push({
            item: name,
            says: `The order of the ${place?.kind === 'document' ? 'pages' : 'items'} under ${name} was changed in both the workspace and ${source}.`,
            ...(parent && !tops.has(parent) ? { page: parent } : {}),
            field: '@order',
          })
        else {
          base = shared(fresh, now)
          for (const key of now)
            if (!base.includes(key)) base = placedIn(base, key, now) ?? [...base, key]
        }
      } else if (before && !then && !alike(now, fresh, now)) unknown.push(name)
      plans.push({
        parent,
        order,
        base,
        ...(edited || !then ? { left: fresh } : {}),
        ...(put ? { whole: put } : {}),
      })
    }
    return {
      clashes,
      unknown,
      async settle() {
        for (const { parent, order, base } of plans) {
          const now = await shown(parent || null, workspace)
          let next = shared(base, now)
          for (const key of order)
            if (now.includes(key) && !next.includes(key))
              next = placedIn(next, key, order) ?? [...next, key]
          for (const key of now) if (!next.includes(key)) next.push(key)
          const place = await orderPlace(db, parent || null)
          if (place && next.join() !== now.join())
            await pagesOf(place.kind, workspace).sort(
              place.parentKey,
              next.map((key, sortOrder) => ({ key, sortOrder })),
            )
        }
      },
      async left() {
        const out: NonNullable<SiteSnapshot['orders']> = {}
        for (const { parent, order, left, whole } of plans)
          out[parent] = {
            came: order,
            left: left ?? (await shown(parent || null, workspace)),
            ...(whole ? { whole } : {}),
          }
        return out
      },
    }
  }
}

/** A conflict in the words it is answered in. */
function said(source: string, c: LinkedConflict): Omit<ChangeConflict, 'change'> {
  if (c.kind === 'file')
    return {
      item: c.key,
      says: `${c.key} was changed in both the workspace and ${source}.`,
      file: c.key,
    }
  const at = { item: `"${c.name}"`, page: c.key, field: c.field as string }
  if (c.field === DELETED)
    return {
      ...at,
      says: c.theirs
        ? `"${c.name}" was deleted in ${source}, and is edited or used in the workspace.`
        : `"${c.name}" was changed in ${source}, and deleted in the workspace.`,
    }
  return {
    ...at,
    says: `"${c.name}": ${fieldWords(c.field as string)} was changed in both the workspace and ${source}.`,
  }
}
