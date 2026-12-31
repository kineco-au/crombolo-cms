/**
 * Story 678: one change a workspace lists, copied into another open workspace of the same
 * site as the person's own edits there, with what it needs that only the first workspace
 * made or changed. docs/workspaces.md, "Copying a change to another workspace".
 */
import { posix } from 'node:path'
import type { ChangeAct, ChangeKind } from '@crombolo/api-management/domain'
import {
  type DocumentAggregate,
  type DocumentValue,
  normaliseUuid,
  ObjectTypes,
  sameValue,
  threeWay,
} from '@crombolo/core'
import {
  type Db,
  type DocumentRepository,
  hasSide,
  InvalidParentError,
  keepFromBin,
  keptText,
  Locks,
  type MergeField,
  NodeRepository,
  type NodeRow,
  namingTexts,
  type PageAccess,
  placesIn,
  textIfKept,
  textsOf,
  type Workspace,
  type WorkspaceFileChange,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { copyMediaPolicies } from './media-library.ts'
import { fileName } from './workspace-marks.ts'

/** A page, media item or Library item, by its key. */
export interface CopiedPage {
  page: string
  kind: ChangeKind
  name: string
}

/** A file, by its key in the workspace's list of files. */
export interface CopiedFile {
  path: string
  name: string
}

export type Copied = CopiedPage | CopiedFile

/** What copying a page does in the workspace it goes to: the item there now, and as it would be. */
export interface CopyChanges {
  acts: ChangeAct[]
  /** The languages it takes down or brings back. */
  cultures: string[]
  /** Where its waiting move puts it; null is the top. */
  into?: string | null
  before?: DocumentAggregate
  after?: Pick<DocumentAggregate, 'contentTypeKey' | 'parentKey' | 'values'> & {
    variants: Array<{ culture: string | null; name: string }>
  }
}

export interface CopyPlan {
  item: Copied
  /** What comes along, each before what needs it. */
  along: Copied[]
  /** Whether the target already changed the item, so its change is replaced. */
  replaces: boolean
}

/** Why a copy cannot go, in the person's words. */
export class CopyRefused extends Error {
  /** `item`, where it is refused for one page, which not everyone may be told of. */
  constructor(
    message: string,
    readonly item?: string,
  ) {
    super(message)
  }
}

const KIND_OF: Record<string, ChangeKind> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.WorkspaceDocument]: 'document',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.WorkspaceMedia]: 'media',
  [ObjectTypes.Element]: 'element',
  [ObjectTypes.WorkspaceElement]: 'element',
  [ObjectTypes.DocumentBlueprint]: 'blueprint',
  [ObjectTypes.WorkspaceDocumentBlueprint]: 'blueprint',
}

const UUIDS = /\b[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\b/gi
const RELATIVE_IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*(['"])(\.{1,2}\/(?:(?!\1)[^\n])+)\1/g
const KEY_IN_FILE = /^key\s*=\s*"([0-9a-fA-F-]{36})"/m

/** Every key a page's values name, as written with dashes, lower case. Pure. */
export function keysIn(values: unknown): string[] {
  const out = new Set<string>()
  for (const found of JSON.stringify(values ?? null).match(UUIDS) ?? []) {
    const hex = found.replaceAll('-', '').toLowerCase()
    out.add(
      `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
    )
  }
  return [...out]
}

/** The files a file's text imports by a relative path, as keys beside it. Pure. */
export function importsOf(key: string, text: string | null): string[] {
  const out: string[] = []
  for (const match of (text ?? '').matchAll(RELATIVE_IMPORT)) {
    const joined = posix.normalize(posix.join(posix.dirname(key), match[2] as string))
    out.push(joined)
    if (!/\.[a-z]+$/i.test(joined)) out.push(`${joined}.ts`, `${joined}.tsx`)
  }
  return out
}

/** A page type's definition and its template, each the other's. Pure. */
export function siblingOf(key: string): string | undefined {
  if (key.endsWith('.type.ts')) return key.replace(/\.type\.ts$/, '.tsx')
  if (key.endsWith('.tsx')) return key.replace(/\.tsx$/, '.type.ts')
  return undefined
}

export const isPage = (item: Copied): item is CopiedPage => 'page' in item

/** A node a workspace sees: Main's or its own, never another workspace's of the same key. */
const seenIn = <T extends { workspaceId?: number | null }>(
  node: T | undefined,
  workspace: number,
) =>
  node &&
  (node.workspaceId === null || node.workspaceId === undefined || node.workspaceId === workspace)
    ? node
    : undefined

/** Whether a field is Main's: changed there since the workspace began, and not by the workspace. */
const isMains = (f: MergeField) => sameValue(f.mine, f.base) && !sameValue(f.theirs, f.mine)

const fieldOf = (v: DocumentValue) =>
  `${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}${v.environment ? `|${v.environment}` : ''}`

/**
 * Story 926: a page of Main's as a workspace changed it, over Main's as it is now: what only Main
 * has changed since is Main's, so a copy does not put it back. Pure.
 */
function withMains(
  found: Pick<DocumentAggregate, 'values' | 'variants'>,
  fields: readonly MergeField[],
) {
  const mains = new Map(fields.filter(isMains).map((f) => [f.field, f]))
  const nameOf = (culture: string | null) =>
    mains.get(culture === null ? '@name' : `@name:${culture}`)?.theirs
  return {
    values: [
      ...found.values.filter((v) => !mains.has(fieldOf(v))),
      ...[...mains.values()].flatMap(({ value, theirs }) =>
        value && theirs !== null && theirs !== undefined ? [{ ...value, value: theirs }] : [],
      ),
    ] as DocumentValue[],
    variants: found.variants.map((v) => ({
      culture: v.culture,
      segment: v.segment,
      name: String(nameOf(v.culture) || v.name),
    })),
  }
}

export function createWorkspaceCopy(
  db: Db,
  documents: () => DocumentRepository,
  build: (
    workspace: Workspace,
    files: ReadonlyArray<CopiedFile & { text: string | null; class: string | null }>,
  ) => Promise<void>,
) {
  const docs = (kind: ChangeKind, workspace: number) =>
    documents().ofKind(kind).inWorkspace(workspace)

  /** The types a workspace has rows of its own for, or Main's (null), by the key they stand for. */
  async function typesOf(workspaceId: number | null): Promise<Map<string, string>> {
    let query = db.q
      .selectFrom('content_type as t')
      .innerJoin('node as n', 'n.id', 't.node_id')
      .select(['t.alias', 't.origin_key', 'n.unique_id'])
    query =
      workspaceId === null
        ? query.where('t.workspace_id', 'is', null)
        : query.where('t.workspace_id', '=', workspaceId)
    const rows = await query.execute()
    return new Map(
      rows.map((row) => [
        normaliseUuid(String(row.origin_key ?? row.unique_id)),
        String(row.alias),
      ]),
    )
  }

  /** What copying `item` from `from` to `to` brings, and whether it replaces a change there. */
  async function plan(from: Workspace, to: Workspace, item: Copied): Promise<CopyPlan> {
    const store = new WorkspaceFileRepository(db)
    const fromFiles = new Map((await store.changes(from.id)).map((c) => [c.path, c]))
    const toFiles = new Map((await store.changes(to.id)).map((c) => [c.path, c]))
    const [fromTypes, mainTypes, toTypes] = await Promise.all([
      typesOf(from.id),
      typesOf(null),
      typesOf(to.id),
    ])
    const fromAll = new NodeRepository(db, { workspace: from.id })
    const toAll = new NodeRepository(db, { workspace: to.id })
    const fromNodes = { byKey: async (key: string) => seenIn(await fromAll.byKey(key), from.id) }
    const toNodes = { byKey: async (key: string) => seenIn(await toAll.byKey(key), to.id) }
    const along: Copied[] = []
    const seen = new Set<string>()
    const lacks = async (key: string) => ((await store.held(to.id, key))?.text ?? null) === null
    const moves = (await new WorkspaceRepository(db).pending(from.id)).filter(
      (p) => p.kind === 'move',
    )
    /** What an item is in as `from` has it: where its waiting move puts it, or where it is. */
    const parentOf = async (key: string, parentKey: string | null) => {
      const node = await fromNodes.byKey(key)
      const target = moves.find((p) => p.nodeId === node?.id)?.targetParentId
      if (target !== undefined && target !== null) return (await fromAll.byIds([target]))[0]
      return parentKey ? fromNodes.byKey(parentKey) : undefined
    }
    const madeHere = (change: WorkspaceFileChange | undefined) =>
      change !== undefined && !hasSide(change, 'base') && hasSide(change, 'now')

    const addFile = async (key: string, top: boolean) => {
      if (seen.has(`file:${key}`)) return
      seen.add(`file:${key}`)
      const change = fromFiles.get(key)
      const sibling = siblingOf(key)
      for (const needed of [...importsOf(key, change?.now ?? null), ...(sibling ? [sibling] : [])])
        if (madeHere(fromFiles.get(needed)) && (await lacks(needed))) await addFile(needed, false)
      if (!top) along.push({ path: key, name: fileName(change?.now ?? null, key) })
    }

    const typeFile = (key: string, alias: string) =>
      [...fromFiles.values()].find(
        (c) =>
          typeof textIfKept(c, 'now') === 'string' &&
          (c.path.endsWith(`/${alias}.type.ts`) ||
            normaliseUuid(KEY_IN_FILE.exec(c.now ?? '')?.[1] ?? '') === key),
      )

    const addType = async (typeKey: string, page?: { kind: ChangeKind; aliases: string[] }) => {
      const key = normaliseUuid(typeKey)
      const alias = fromTypes.get(key)
      const file = alias ? typeFile(key, alias) : undefined
      if (!file || seen.has(`file:${file.path}`)) return
      const made = !mainTypes.has(key)
      if (made) {
        if (!toTypes.has(key) && (await lacks(file.path))) await addFile(file.path, false)
        return
      }
      // A type both have, changed here: it comes only where the page's values need it.
      if (!page) return
      const lacking = await docs(page.kind, to.id).unknownProperty({ typeKey }, page.aliases)
      if (!lacking) return
      if (toFiles.has(file.path))
        throw new CopyRefused(
          `${fileName(keptText(file), file.path)} is changed in both workspaces, so ${item.name} can't be copied.`,
        )
      await addFile(file.path, false)
    }

    const addPage = async (key: string, kind: ChangeKind, top: boolean) => {
      if (seen.has(`page:${key}`)) return
      seen.add(`page:${key}`)
      const found = await docs(kind, from.id).byKey(key)
      if (found) {
        const parent = await parentOf(key, found.parentKey)
        const parentKind = parent?.objectType ? KIND_OF[parent.objectType] : undefined
        if (
          parent &&
          parentKind &&
          parent.workspaceId === from.id &&
          !(await toNodes.byKey(parent.key))
        )
          await addPage(parent.key, parentKind, false)
        await addType(found.contentTypeKey, { kind, aliases: found.values.map((v) => v.alias) })
        for (const named of keysIn(found.values)) {
          if (named === key) continue
          if (fromTypes.has(named)) {
            await addType(named)
            continue
          }
          const node = await fromNodes.byKey(named)
          const namedKind = node?.objectType ? KIND_OF[node.objectType] : undefined
          if (
            node &&
            (namedKind === 'media' || namedKind === 'element') &&
            node.workspaceId === from.id &&
            !(await toNodes.byKey(named))
          )
            await addPage(named, namedKind, false)
        }
      }
      if (!top) along.push({ page: key, kind, name: found?.variants[0]?.name || key })
    }

    if (isPage(item)) await addPage(item.page, item.kind, true)
    else await addFile(item.path, true)
    const replaces = isPage(item)
      ? (await new WorkspaceRepository(db).changes(to.id)).some((c) => c.key === item.page)
      : toFiles.has(item.path)
    return { item, along, replaces }
  }

  /** What a page copied into `to` is saved as there, and the fields Main changed since `from` began. */
  async function savedAs(from: Workspace, to: Workspace, page: CopiedPage, node: NodeRow) {
    const source = docs(page.kind, from.id)
    const found = await source.byKey(page.page)
    if (!found) return undefined
    const there = seenIn(await new NodeRepository(db, { workspace: to.id }).byKey(page.page), to.id)
    const fields =
      there && there.workspaceId !== to.id && node.workspaceId !== from.id
        ? ((await source.workspaceMergePages([node.id]))[0]?.fields ?? [])
        : []
    return {
      fields,
      input: {
        key: page.page,
        contentTypeKey: found.contentTypeKey,
        parentKey: found.parentKey,
        ...withMains(found, fields),
      },
    }
  }

  /** The values a copy writes, without Main's own that the type there lacks: only what was changed has to fit. */
  async function fitting(
    repo: DocumentRepository,
    input: { contentTypeKey: string; values: DocumentValue[] },
    fields: readonly MergeField[],
  ): Promise<DocumentValue[]> {
    const lacks = await repo.unknownProperties(
      { typeKey: input.contentTypeKey },
      input.values.map((v) => v.alias),
    )
    const mains = new Set(fields.flatMap((f) => (isMains(f) && f.value ? [f.value.alias] : [])))
    return input.values.filter((v) => !(lacks.has(v.alias) && mains.has(v.alias)))
  }

  /** What copying a page into `to` would do there, for whether someone may do it (story 991). */
  async function changing(from: Workspace, to: Workspace, page: CopiedPage): Promise<CopyChanges> {
    const source = docs(page.kind, from.id)
    const node = seenIn(await source.nodes.byKey(page.page), from.id)
    if (!node) return { acts: [], cultures: [] }
    const listed = (await new WorkspaceRepository(db).changes(from.id)).filter(
      (c) => c.key === page.page,
    )
    const pending = (await new WorkspaceRepository(db).pending(from.id)).filter(
      (p) => p.nodeId === node.id,
    )
    const acts = new Set<ChangeAct>(
      pending.flatMap((p) => (p.kind === 'move' ? ['move'] : p.kind === 'sort' ? [] : ['delete'])),
    )
    const into = await placedIn(from, to, page, node)
    if (into !== undefined) acts.add('move')
    const placed = into === undefined ? {} : { into: into && normaliseUuid(into) }
    if (!listed.some((c) => c.kind === 'changed' || c.kind === 'made'))
      return { acts: [...acts], cultures: [], ...placed }
    const saved = await savedAs(from, to, page, node)
    const target = docs(page.kind, to.id)
    const before = await target.byKey(page.page)
    if (saved) {
      const { fields, input } = saved
      input.values = await fitting(target, input, fields)
    }
    const stands = await source.workspaceLiveness(page.page)
    const cultures = (stands?.cultures ?? []).filter((c) => c.was !== c.live && !c.made)
    if (stands?.was && (!stands.live || cultures.some((c) => c.was))) acts.add('unpublish')
    if (!stands?.made && (stands?.live ? !stands.was : false)) acts.add('publish')
    if (cultures.some((c) => c.live)) acts.add('publish')
    const access = await source.workspaceAccess(page.page)
    if (access !== undefined && !(await asCopied(source, page.page, access))) acts.add('access')
    return {
      acts: [...acts],
      cultures: cultures.map((c) => c.culture),
      ...placed,
      ...(saved ? { after: saved.input } : {}),
      ...(before ? { before } : {}),
    }
  }

  /** Whether who may see a page made there is still as it was copied (story 1010). */
  const asCopied = async (source: DocumentRepository, key: string, access: PageAccess | null) =>
    access !== null && sameValue(access, await source.ruleCopied(key))

  /** Where a copy has to move a page: null is the top, undefined where it stays as `to` has it. */
  async function placedIn(
    from: Workspace,
    to: Workspace,
    { page, kind }: CopiedPage,
    node: NodeRow,
  ): Promise<string | null | undefined> {
    const source = docs(kind, from.id)
    const move = (await new WorkspaceRepository(db).pending(from.id)).find(
      (p) => p.nodeId === node.id && p.kind === 'move',
    )
    if (move) {
      const target = move.targetParentId
      if (target === null || target <= 0) return null
      const [into] = await source.nodes.byIds([target])
      if (!into) throw new CopyRefused('Where it was moved to is not there any more.', page)
      return normaliseUuid(into.key)
    }
    // One that both have as their own was copied before: it may have been moved here since.
    const there = seenIn(await new NodeRepository(db, { workspace: to.id }).byKey(page), to.id)
    if (there?.workspaceId !== to.id || node.workspaceId !== from.id) return undefined
    const [mine, theirs] = [await source.byKey(page), await docs(kind, to.id).byKey(page)]
    const trashed = theirs ? (await docs(kind, to.id).placeOf(there)).binned : false
    return mine && (trashed || mine.parentKey !== theirs?.parentKey) ? mine.parentKey : undefined
  }

  /** One page as `from` has it, read before anything is written. */
  async function readPage(from: Workspace, to: Workspace, page: CopiedPage) {
    const workspaces = new WorkspaceRepository(db)
    const source = docs(page.kind, from.id)
    const node = seenIn(await source.nodes.byKey(page.page), from.id)
    if (!node) return undefined
    const listed = (await workspaces.changes(from.id)).filter((c) => c.key === page.page)
    const versioned = listed.some((c) => c.kind === 'changed' || c.kind === 'made')
    const access = versioned ? await source.workspaceAccess(page.page) : undefined
    return {
      page,
      saved: versioned ? await savedAs(from, to, page, node) : undefined,
      stands: versioned ? await source.workspaceLiveness(page.page) : undefined,
      access,
      copied: access !== undefined && (await asCopied(source, page.page, access)),
      into: await placedIn(from, to, page, node),
      going: (await workspaces.pending(from.id)).find(
        (p) => p.nodeId === node.id && (p.kind === 'trash' || p.kind === 'delete'),
      )?.kind,
    }
  }

  type PageRead = NonNullable<Awaited<ReturnType<typeof readPage>>>

  /** Why a page can't be in `into` as `to` has it. */
  const placeRefused = async (
    repo: DocumentRepository,
    to: Workspace,
    { page, name }: CopiedPage,
    into: string | null,
  ) => {
    const target = into ? await repo.nodes.byKey(into) : undefined
    const where = target?.text ? ` in ${target.text}` : ''
    const own = await repo.nodes.byKey(page)
    const why = target && !target.gone ? await repo.whyNotInto(target, own) : undefined
    const says =
      why === 'in-bin'
        ? `${target?.text} is in the recycle bin there`
        : why === 'below-itself'
          ? `${target?.text} is below ${name} there`
          : 'what it goes in is not there'
    return new CopyRefused(`${name} can’t be put${where} in ${to.name}: ${says}.`, page)
  }

  /** One page written into `to` as that workspace's own edit. */
  async function writePage(
    repo: DocumentRepository,
    tx: Db,
    from: Workspace,
    to: Workspace,
    { page: item, saved, stands, access, copied, into, going }: PageRead,
  ) {
    const { page, name } = item
    const must = (done: unknown) => {
      if (!done) throw new CopyRefused(`${name} can’t be copied to ${to.name} as it is.`, page)
    }
    const there = seenIn(await new NodeRepository(tx, { workspace: to.id }).byKey(page), to.id)
    if (there && there.workspaceId !== to.id) {
      const theirs = new WorkspaceRepository(tx)
      await theirs.dropPage(to.id, there.id)
      await theirs.takeOut(to.id, there.id)
      await theirs.dropSchedule(to.id, there.id)
    }
    if (saved) {
      const { fields, input } = saved
      input.values = await fitting(repo, input, fields)
      if (there) {
        must(repo.sees(there))
        await repo.update(input, { answer: false })
      } else
        try {
          await repo.make(input)
        } catch (error) {
          if (!(error instanceof InvalidParentError)) throw error
          throw await placeRefused(repo, to, item, input.parentKey)
        }
      if (!there && item.kind === 'media') await copyMediaPolicies(tx, page, from.id, to.id)
      // Story 793: taken down, brought back or arrived not live there as it is here.
      if (stands) {
        const { cultures } = stands
        const which = (some: (c: (typeof cultures)[number]) => boolean) =>
          cultures.filter(some).map((c) => c.culture)
        const whole = cultures.length === 0
        const arrived = which((c) => !c.was && !c.made)
        if (!there && !stands.made) await repo.arrivesDown(page)
        else if (!there && arrived.length > 0) await repo.arrivesDown(page, arrived)
        const down = which((c) => c.was && !c.live)
        if (there && (whole ? stands.was && !stands.live : down.length > 0))
          must(await repo.unpublish(page, whole ? null : down))
        const back = which((c) => !c.was && !c.made && c.live)
        if (whole ? !stands.was && !stands.made && stands.live : back.length > 0)
          must(await repo.bringBack(page, whole ? null : back, { beneathUnpublished: true }))
      }
      if (access !== undefined)
        must(
          await repo.setWorkspaceAccess(page, access, {
            copied: copied && (!there || there.workspaceId === to.id),
          }),
        )
      await repo.compareWith(
        page,
        fields.filter(
          (f) => f.field !== '@access' && threeWay(f.theirs, f.mine, { value: f.base }) === 'ask',
        ),
      )
    }
    if (into !== undefined && (await repo.move(page, into)) !== 'moved')
      throw await placeRefused(repo, to, item, into)
    if (going === 'trash') must(await repo.binAtMerge(page))
    else if (going === 'delete') must(await repo.delete(page, { accessChecked: true }))
    if (there && there.workspaceId !== to.id) await keepFromBin(tx, { id: there.id })
  }

  /** The pages together, or none of them: what one is refused for leaves none that came with it. */
  async function copyPages(from: Workspace, to: Workspace, pages: readonly CopiedPage[]) {
    const read: PageRead[] = []
    for (const page of pages) {
      const found = await readPage(from, to, page)
      if (found) read.push(found)
    }
    const write = () =>
      docs('document', to.id).atomically(async (repo, tx) => {
        for (const one of read) await writePage(repo.ofKind(one.page.kind), tx, from, to, one)
      })
    await (pages.some((page) => page.kind === 'media')
      ? db.locks.withLock(Locks.MediaTree, write)
      : write())
  }

  /** Writes what the plan copies into `to`: its files first, then its pages, parents first. */
  async function apply(from: Workspace, to: Workspace, planned: CopyPlan): Promise<void> {
    const all = [...planned.along, planned.item]
    const store = new WorkspaceFileRepository(db)
    const files = all.filter((c): c is CopiedFile => !isPage(c))
    const before = await db.q
      .selectFrom('workspace_file')
      .selectAll()
      .where('workspace_id', '=', to.id)
      .where('path', 'in', files.length > 0 ? files.map((f) => f.path) : [''])
      .execute()
    // Read while they are named, to be kept again if the copy is taken back.
    const texts = await textsOf(
      db,
      before.flatMap((row) => [row.base_hash, row.hash]),
    )
    await db.locks.withLock(Locks.Schema, async () => {
      const now = new Map((await store.changes(from.id)).map((c) => [c.path, c]))
      await build(
        to,
        files.map((f) => ({
          ...f,
          text: now.get(f.path)?.now ?? null,
          class: now.get(f.path)?.class ?? null,
        })),
      )
    })
    try {
      const pages = all.filter(isPage)
      if (pages.length > 0) await copyPages(from, to, pages)
    } catch (error) {
      // The pages did not go in, so neither do the files that came for them.
      if (files.length > 0) {
        await namingTexts(db, { texts: texts.values() }, async (tx) => {
          await tx.q
            .deleteFrom('workspace_file')
            .where('workspace_id', '=', to.id)
            .where(
              'path',
              'in',
              files.map((f) => f.path),
            )
            .execute()
          if (before.length > 0) await tx.q.insertInto('workspace_file').values(before).execute()
        })
      }
      throw error
    }
  }

  /**
   * What a page is in a workspace, to compare: another as soon as anything of it there is saved
   * (story 1042). Read with `handle` inside a transaction that is to act on the answer.
   */
  async function pageStands(
    workspace: Workspace,
    { page, kind }: CopiedPage,
    handle: Db = db,
    repo = docs(kind, workspace.id),
  ): Promise<string> {
    const node = seenIn(await repo.nodes.byKey(page), workspace.id)
    const waiting = (await new WorkspaceRepository(handle).pending(workspace.id)).filter(
      (p) => p.nodeId === node?.id,
    )
    return JSON.stringify([
      await repo.byKey(page),
      waiting,
      await repo.workspaceLiveness(page),
      await repo.workspaceAccess(page),
    ])
  }

  /** The same of a file. */
  async function fileStands(workspace: Workspace, path: string, handle: Db = db): Promise<string> {
    const [change] = (await new WorkspaceFileRepository(handle).changes(workspace.id, path)).filter(
      (c) => c.path === path,
    )
    return JSON.stringify([change?.now ?? null, change?.class ?? null])
  }

  /** Whether anything `workspace` changed still names the key in its values, but `except`. */
  async function stillNamed(workspace: Workspace, key: string, except: string): Promise<boolean> {
    for (const change of await new WorkspaceRepository(db).changes(workspace.id)) {
      if (change.key === except || change.key === key) continue
      if (change.kind !== 'changed' && change.kind !== 'made') continue
      for (const kind of ['document', 'media', 'element', 'blueprint'] as const) {
        const found = await docs(kind, workspace.id).byKey(change.key)
        if (found && keysIn(found.values).includes(key)) return true
        if (found) break
      }
    }
    const node = seenIn(
      await new NodeRepository(db, { workspace: workspace.id }).byKey(key),
      workspace.id,
    )
    return node !== undefined && (await directlyBelow(workspace, node.id)).length > 0
  }

  /** What is directly below an item in `workspace`, what it moves there with it. */
  async function directlyBelow(
    workspace: Workspace,
    id: number,
  ): Promise<Array<{ id: number; name: string }>> {
    const { given } = await placesIn(db, workspace.id)
    const moved = [...given].flatMap(([node, { to }]) => (to === id ? [node] : []))
    const rows = await db.q
      .selectFrom('node')
      .select(['id', 'text'])
      .where((eb) =>
        eb.or([eb('parent_id', '=', id), ...(moved.length > 0 ? [eb('id', 'in', moved)] : [])]),
      )
      .orderBy('sort_order')
      .orderBy('id')
      .execute()
    return rows.map((row) => ({ id: Number(row.id), name: String(row.text ?? '') }))
  }

  /** Whether a file `workspace` holds is still imported by another file there. */
  async function stillImported(workspace: Workspace, key: string): Promise<boolean> {
    const sibling = siblingOf(key)
    for (const [path, text] of await new WorkspaceFileRepository(db).files(
      workspace.id,
      'components/',
    ))
      if (path !== key && path !== sibling && importsOf(path, text).includes(key)) return true
    return false
  }

  /** The pages `workspace` made that are of the type a file defines. */
  async function pagesOfType(
    workspace: Workspace,
    key: string,
  ): Promise<Array<{ id: number; name: string }>> {
    const alias = /([^/]+)\.type\.ts$/.exec(key)?.[1]
    if (!alias) return []
    const rows = await db.q
      .selectFrom('content as c')
      .innerJoin('content_type as t', 't.node_id', 'c.content_type_id')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .select(['n.id', 'n.text'])
      .where('t.workspace_id', '=', workspace.id)
      .where('t.alias', '=', alias)
      .execute()
    return rows.map((row) => ({ id: Number(row.id), name: String(row.text ?? '') }))
  }

  /** What is below a page `workspace` made there. */
  async function pagesBelow(
    workspace: Workspace,
    key: string,
  ): Promise<Array<{ id: number; name: string }>> {
    const node = await new NodeRepository(db, { workspace: workspace.id }).byKey(key)
    if (!node || node.workspaceId !== workspace.id) return []
    return directlyBelow(workspace, node.id)
  }

  return {
    plan,
    changing,
    apply,
    pageStands,
    fileStands,
    stillNamed,
    stillImported,
    pagesOfType,
    pagesBelow,
  }
}

export type WorkspaceCopy = ReturnType<typeof createWorkspaceCopy>
