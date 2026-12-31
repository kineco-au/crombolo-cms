/**
 * Replacing a site with a whole-site file (story 105): what has to be true
 * before it starts, and what the site has that the file does not.
 *
 * `--replace` recycles content and media the file does not carry, so a revert
 * brings them back; `--replace-all` deletes them. Neither touches the site's
 * members or users (story 478).
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, sep } from 'node:path'
import { discoverBundles } from '@crombolo/backoffice-host/registry'
import { normaliseUuid, SystemNodes } from '@crombolo/core'
import {
  type ChangeItemInput,
  ChangeRepository,
  currentSchemaState,
  type Db,
  DocumentRepository,
  FolderRepository,
  inChunks,
  inTheWay,
  keptBinned,
  keptFolder,
  NodeRepository,
  type NodeRow,
  ObjectTypes,
  type PagePlace,
  PLACE_PREFIX,
  type ServedLanguage,
  TransferRunRepository,
  watchAccessPages,
} from '@crombolo/data'
import { loadSchemaDirectory, syncSchema } from '@crombolo/schema'
import {
  type BundleFolderKind,
  type BundleManifest,
  type ContentSet,
  placesOf,
  type RuleLeft,
  type TakenDown,
} from '@crombolo/transfer'
import {
  type CarriedSections,
  FOLDER_KEEPER,
  keepSiteWorkflows,
  neededByKept,
  stagedConfig,
  stageSections,
  withSitesOwn,
} from './bundle-sections.ts'
import type { CromboloConfig } from './config.ts'
import { syncOptionsFor } from './schema.ts'
import { type LeftHere, type NeededHere, sitesOwnKind } from './sites-own.ts'

export type ReplaceMode = 'replace' | 'replace-all'

/**
 * The server bundles a file needs and this site lacks, or has older, each
 * named with the version wanted.
 */
export function requiresProblems(manifest: BundleManifest, siteDir: string): string[] {
  const required = Object.entries(manifest.requires ?? {})
  if (required.length === 0) return []
  const installed = new Map(
    discoverBundles(siteDir).bundles.map((found) => [found.packageName, found.version]),
  )
  const problems: string[] = []
  for (const [name, version] of required) {
    const here = installed.get(name)
    if (!here) problems.push(`the file needs ${name}@${version}, which this site does not have`)
    else if (Bun.semver.order(here, version) < 0)
      problems.push(`the file needs ${name}@${version}, and this site has ${here}`)
  }
  return problems
}

interface PrunedKind {
  objectType: string
  kind: 'document' | 'media' | 'element' | 'blueprint'
  folders?: { objectType: string; kind: BundleFolderKind }
}

const PRUNED_KINDS: readonly PrunedKind[] = [
  { objectType: ObjectTypes.Document, kind: 'document' },
  { objectType: ObjectTypes.Media, kind: 'media' },
  {
    objectType: ObjectTypes.Element,
    kind: 'element',
    folders: { objectType: ObjectTypes.ElementContainer, kind: 'element-folder' },
  },
  {
    objectType: ObjectTypes.DocumentBlueprint,
    kind: 'blueprint',
    folders: { objectType: ObjectTypes.DocumentBlueprintContainer, kind: 'blueprint-folder' },
  },
]

export interface PrunedNode {
  key: string
  kind: PrunedKind['kind'] | BundleFolderKind
  head: number | undefined
  published: number | undefined
  served?: ServedLanguage[]
  /** It as it was, with who might see it (story 931). */
  kept: ChangeItemInput[]
}

/** What a replace takes out, and what it moved out of that first, as the file has it. */
export interface Pruned {
  pruned: PrunedNode[]
  /** Where each page, file or item it moved stood. */
  stood: ReadonlyMap<string, PagePlace>
  /** The same of folders, which the import has no record of. */
  folders: Array<{ key: string; name: string; before: PagePlace }>
  finish: () => Promise<ChangeItemInput[]>
}

/**
 * Takes out what the site has and the file does not: the topmost of each such branch, recycled or
 * deleted, inside the caller's transaction. What the file keeps below one is moved to where the
 * file has it first, so it is never recycled or deleted with it (story 985). Answers what was
 * recycled, for the run to record so its revert can bring it back, and the rest, for once the
 * file's pages are in: of a `replace-all`, pages that one it keeps signs in on until the file
 * gives it another (story 816), and folders whose place the file made.
 */
export async function pruneSite(
  tx: Db,
  set: ContentSet,
  mode: ReplaceMode,
  nodeId: string,
  /** Story 669: pages a workflow covers, kept with every page above them. */
  keep: ReadonlySet<string> = new Set(),
): Promise<Pruned> {
  const inFile = new Map(set.nodes.map((node) => [normaliseUuid(node.key), node]))
  const state = await currentSchemaState(tx)
  const nodeState = { version: state.version, revision: state.revision }
  const nodes = new NodeRepository(tx)
  const pruned: PrunedNode[] = []
  const stood = new Map<string, PagePlace>()
  const folderMoves: Pruned['folders'] = []
  const nothingLeftWithout = await watchAccessPages(tx)
  const later: Array<() => Promise<unknown>> = []
  for (const { objectType, kind, folders: inFolders } of PRUNED_KINDS) {
    const rows = await tx.q
      .selectFrom('node')
      .select(['id', 'unique_id', 'parent_id', 'path', 'node_object_type'])
      .where('node_object_type', 'in', [objectType, ...(inFolders ? [inFolders.objectType] : [])])
      .where('trashed', '=', tx.dialect.boolValue(false) as boolean)
      .orderBy('level')
      .orderBy('id')
      .execute()
    const keyOf = (row: (typeof rows)[number]) => normaliseUuid(String(row.unique_id))
    const isFolder = (row: (typeof rows)[number]) =>
      normaliseUuid(String(row.node_object_type)) !== normaliseUuid(objectType)
    const held = new Set(
      rows.filter((row) => keep.has(keyOf(row))).flatMap((row) => String(row.path).split(',')),
    )
    const leaving = rows.filter((row) => !inFile.has(keyOf(row)) && !held.has(String(row.id)))
    const leavingIds = new Set(leaving.map((row) => Number(row.id)))
    const repo = new DocumentRepository(tx, { kind, nodeState, nodeId, inTreeLock: true })
    const folders = inFolders && new FolderRepository(tx, inFolders.objectType, objectType)

    const freed = rows.filter(
      (row) => !leavingIds.has(Number(row.id)) && leavingIds.has(Number(row.parent_id)),
    )
    const places = await placesOf(tx, freed.map(keyOf))
    /** Where the file has it, where that is here and stays: the import moves the rest on. */
    const goesTo = async (row: (typeof rows)[number]): Promise<string | null> => {
      const wanted = inFile.get(keyOf(row))?.parent
      const parent = wanted ? await nodes.byKey(wanted) : undefined
      const stays =
        parent !== undefined &&
        !parent.trashed &&
        !parent.path.split(',').some((id) => id === String(row.id) || leavingIds.has(Number(id)))
      return stays ? (parent as NodeRow).key : null
    }
    for (const row of freed) {
      const key = keyOf(row)
      const to = await goesTo(row)
      if (folders && isFolder(row)) {
        const was = await folders.byKey(key)
        if (!was) continue
        folderMoves.push({
          key,
          name: was.name,
          before: { parentKey: was.parentKey, published: false },
        })
        await folders.move(key, to)
        continue
      }
      stood.set(key, places.get(key) as PagePlace)
      await repo.move(key, to, { keepNames: true, accessChecked: true })
    }

    // The top of each branch: recycling or deleting it takes its children too.
    const tops = leaving.filter((row) => !leavingIds.has(Number(row.parent_id)))
    const used =
      mode === 'replace-all' && kind === 'document'
        ? await pagesInUse(tx, tops.map(keyOf))
        : new Set<string>()
    if (mode === 'replace-all') await repo.dropAccess(tops.map((row) => String(row.unique_id)))

    const record = async (key: string, isFolderRow: boolean) => {
      if (isFolderRow) {
        const was = await folders?.byKey(key)
        if (was && inFolders)
          pruned.push({
            key,
            kind: inFolders.kind,
            head: undefined,
            published: undefined,
            kept: [keptFolder(was)],
          })
        return
      }
      const markers = await repo.eventMarkers(key)
      pruned.push({
        key,
        kind,
        head: markers?.head,
        published: markers?.published,
        served: markers?.served,
        kept: await keptBinned(tx, repo, key),
      })
    }
    const removeItem = async (key: string) => {
      if (mode === 'replace-all') {
        if (used.has(key)) {
          await repo.moveToRecycleBin(key, { accessChecked: true })
          later.push(() => repo.delete(key))
        } else await repo.delete(key, { accessChecked: true })
        return
      }
      await record(key, false)
      // A blueprint has no recycle bin: its change keeps it.
      if (kind === 'blueprint') await repo.delete(key, { accessChecked: true })
      else await repo.moveToRecycleBin(key, { accessChecked: true })
    }

    for (const row of tops) {
      if (!folders || !isFolder(row)) {
        await removeItem(keyOf(row))
        continue
      }
      const branch = leaving.filter((each) =>
        `${String(each.path)},`.startsWith(`${String(row.path)},`),
      )
      const items = branch.filter((each) => !isFolder(each))
      // Deepest first, as a run records the folders it takes.
      const inside = branch.filter(isFolder).reverse()
      if (kind === 'element' && mode === 'replace') {
        for (const each of items) await record(keyOf(each), false)
        for (const each of inside) await record(keyOf(each), true)
        await folders.toRecycleBin(keyOf(row), SystemNodes.ElementRecycleBin)
        continue
      }
      for (const each of items) await removeItem(keyOf(each))
      for (const each of inside) {
        if (mode === 'replace') await record(keyOf(each), true)
        await folders.delete(keyOf(each))
      }
    }
  }
  return {
    pruned,
    stood,
    folders: folderMoves,
    async finish() {
      await nothingLeftWithout()
      for (const remove of later) await remove()
      const items: ChangeItemInput[] = []
      for (const { key, before } of folderMoves) {
        const kind = inFile.get(key)?.kind
        const at = PRUNED_KINDS.find((each) => each.folders?.kind === kind)
        if (!at?.folders) continue
        const folders = new FolderRepository(tx, at.folders.objectType, at.objectType)
        const wanted = inFile.get(key)?.parent ?? null
        const now = await folders.byKey(key)
        if (now && wanted && now.parentKey !== wanted) await folders.move(key, wanted)
        items.push({
          path: `${PLACE_PREFIX}${key}`,
          kind: 'page',
          class: 'none',
          before: JSON.stringify(before),
          after: JSON.stringify({
            parentKey: (await folders.byKey(key))?.parentKey ?? null,
            published: false,
          }),
        })
      }
      return items
    },
  }
}

/** Those of `keys` a page that stays has as its sign-in or no-access page. */
async function pagesInUse(tx: Db, keys: readonly string[]): Promise<Set<string>> {
  const nodes: NodeRow[] = []
  for (const some of inChunks(keys)) nodes.push(...(await new NodeRepository(tx).byKeys(some)))
  return new Set((await inTheWay(tx, 'delete', nodes)).map((page) => page.of))
}

/** Records what a replace recycled on its run, so `site revert` brings it back. */
export async function recordPruned(
  tx: Db,
  runId: string,
  pruned: PrunedNode[],
  moves: readonly ChangeItemInput[] = [],
): Promise<void> {
  const runs = new TransferRunRepository(tx)
  for (const node of pruned)
    await runs.record({
      runId,
      nodeKey: node.key,
      kind: node.kind,
      action: 'recycle',
      beforeEventId: node.head ?? null,
      beforePublishedEventId: node.published ?? null,
      servedBefore: node.served,
      eventId: null,
    })
  await new ChangeRepository(tx).items(runId, [...pruned.flatMap(({ kept }) => kept), ...moves])
}

/** Why a replace from a file with no schema is refused (story 424). */
export const NO_SCHEMA =
  'this file carries no schema, and this site has one: replacing the site with it would retire every type it has; export it from a site that has its schema files'

/** Story 424: what a replace would do to the site's schema, which it takes whatever its version. */
export interface ReplaceSchema {
  /** The site's schema version, and the file's, which the site would be at. */
  from: string
  to: string
  /** Types the site has that the file does not: retired, though pages of them existed. */
  retiredTypes: string[]
  /** Why the file's schema would not be applied. */
  refused?: string
}

/** Whether anybody has used the site: it has a member, or a page that isn't of its first content. */
export async function siteUsed(db: Db, firstContent = false): Promise<boolean> {
  const members = await db.q.selectFrom('member').select('node_id').limit(1).execute()
  return members.length > 0 || (!firstContent && (await new ChangeRepository(db).holdsPages()))
}

/**
 * What a replace takes of the file: not the member types, user groups or workflows, where the site
 * is in use (story 1222). A new site still has its first ones from the file, until 1258.
 */
export async function replacingWith(
  db: Db,
  config: CromboloConfig,
  carried: CarriedSections,
  firstContent = false,
): Promise<{ carried: CarriedSections; left: LeftHere[]; needed: NeededHere[] }> {
  const taken = (await siteUsed(db, firstContent))
    ? withSitesOwn(config, carried)
    : { carried: keepSiteWorkflows(config, carried), left: [] }
  return { ...taken, needed: neededByKept(config, carried, taken.carried) }
}

/**
 * Read-only: the file's schema staged apart and synced as a replace would, then undone. None where
 * something kept here uses what the file lacks, which the check says.
 */
export async function replaceSchema(
  db: Db,
  config: CromboloConfig,
  carried: CarriedSections,
): Promise<ReplaceSchema | undefined> {
  const replacing = await replacingWith(db, config, carried)
  if (replacing.needed.length > 0) return undefined
  const from = (await currentSchemaState(db)).version
  // One with no schema is held to the version rules, or it would retire every type.
  const carriesSchema = (carried.carries.schema ?? []).length > 0
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-replace-check-'))
  try {
    const staged = stagedConfig(
      config,
      stageSections(config, replacing.carried, { replace: true }, dir),
    )
    const loaded = loadSchemaDirectory(staged.schemaDir, {
      componentsDir: staged.componentsDir,
    })
    const report = await syncSchema(
      db,
      loaded,
      { nodeId: config.nodeId, version: loaded.set.version, revision: config.schemaRevision },
      {
        ...syncOptionsFor(staged),
        forceRetireTypes: true,
        takeFiles: carriesSchema,
        dryRun: true,
      },
    )
    const refused = report.action === 'refused' || report.action === 'skipped-older'
    return {
      from,
      to: carriesSchema ? loaded.set.version : from,
      retiredTypes: report.retiredTypes,
      ...(refused
        ? { refused: carriesSchema ? (report.reason ?? 'the schema has problems') : NO_SCHEMA }
        : {}),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export interface ReplaceSummary {
  /** What the site has that the file does not, by kind, its folders too: recycled, or deleted. */
  leaving: Record<string, number>
  /** Files in the site's folders that the file does not carry. */
  filesRemoved: string[]
  /** What the file carries that is in the recycle bin here, by kind: taken back out (story 476). */
  restoring?: Record<string, number>
  /** Story 836: what is live here and unpublished in the file, by name: taken down. */
  takesDown: TakenDown[]
  /** Story 836: live here and left so, as the file doesn't say what was live. */
  staysLive?: TakenDown[]
  /** Story 978: what stays for the people it is for here, as the file doesn't say who may see it. */
  rulesLeft: RuleLeft[]
  /** Story 424: the schema version the site would go from and to, and the types retired. */
  schema?: ReplaceSchema
}

/** Read-only: what replacing this site with the file would take out. */
export async function replaceSummary(
  db: Db,
  set: ContentSet,
  carriedPaths: ReadonlySet<string>,
  folders: ReadonlyArray<{ section: string; dir: string }>,
): Promise<Pick<ReplaceSummary, 'leaving' | 'filesRemoved'>> {
  const inFile = new Set(set.nodes.map((node) => node.key.toLowerCase()))
  const leaving: Record<string, number> = {}
  const counted = PRUNED_KINDS.flatMap(({ objectType, kind, folders }) => [
    { objectType, kind },
    ...(folders ? [folders] : []),
  ])
  for (const { objectType, kind } of counted) {
    const rows = await db.q
      .selectFrom('node')
      .select('unique_id')
      .where('node_object_type', '=', objectType)
      .where('trashed', '=', db.dialect.boolValue(false) as boolean)
      .execute()
    const count = rows.filter((row) => !inFile.has(String(row.unique_id).toLowerCase())).length
    if (count > 0) leaving[kind] = count
  }
  const filesRemoved: string[] = []
  for (const { section, dir } of folders) {
    if (!existsSync(dir)) continue
    for (const path of new Bun.Glob('**/*').scanSync({ cwd: dir, onlyFiles: true, dot: true })) {
      if (basename(path) === FOLDER_KEEPER) continue
      const bundlePath = `${section}/${path.split(sep).join('/')}`
      if (sitesOwnKind(bundlePath)) continue
      if (!carriedPaths.has(bundlePath)) filesRemoved.push(join(dir, path))
    }
  }
  return { leaving, filesRemoved }
}
