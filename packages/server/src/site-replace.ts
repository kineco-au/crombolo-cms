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
import { normaliseUuid } from '@crombolo/core'
import {
  type ChangeItemInput,
  ChangeRepository,
  currentSchemaState,
  type Db,
  DocumentRepository,
  inChunks,
  inTheWay,
  keptBinned,
  NodeRepository,
  type NodeRow,
  ObjectTypes,
  type ServedLanguage,
  TransferRunRepository,
  watchAccessPages,
} from '@crombolo/data'
import { loadSchemaDirectory, syncSchema } from '@crombolo/schema'
import type { BundleManifest, ContentSet, RuleLeft, TakenDown } from '@crombolo/transfer'
import {
  type CarriedSections,
  FOLDER_KEEPER,
  keepSiteWorkflows,
  stagedConfig,
  stageSections,
} from './bundle-sections.ts'
import type { CromboloConfig } from './config.ts'
import { isWorkflowKey } from './definition-tree.ts'
import { syncOptionsFor } from './schema.ts'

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

const PRUNED_KINDS = [
  { objectType: ObjectTypes.Document, kind: 'document' },
  { objectType: ObjectTypes.Media, kind: 'media' },
  { objectType: ObjectTypes.Element, kind: 'element' },
  { objectType: ObjectTypes.DocumentBlueprint, kind: 'blueprint' },
] as const

export interface PrunedNode {
  key: string
  kind: (typeof PRUNED_KINDS)[number]['kind']
  head: number | undefined
  published: number | undefined
  served?: ServedLanguage[]
  /** It as it was, with who might see it (story 931). */
  kept: ChangeItemInput[]
}

/**
 * Takes out what the site has and the file does not: the topmost of each such
 * branch, recycled or deleted, inside the caller's transaction. Answers what
 * was recycled, for the run to record so its revert can bring it back, and the
 * rest of a `replace-all`, for once the file's pages are in: pages that one it
 * keeps signs in on until the file gives it another (story 816).
 */
export async function pruneSite(
  tx: Db,
  set: ContentSet,
  mode: ReplaceMode,
  nodeId: string,
  /** Story 669: pages a workflow covers, kept with every page above them. */
  keep: ReadonlySet<string> = new Set(),
): Promise<{ pruned: PrunedNode[]; finish: () => Promise<void> }> {
  const inFile = new Set(set.nodes.map((node) => node.key.toLowerCase()))
  const state = await currentSchemaState(tx)
  const nodeState = { version: state.version, revision: state.revision }
  const pruned: PrunedNode[] = []
  const nothingLeftWithout = await watchAccessPages(tx)
  const later: Array<() => Promise<unknown>> = []
  for (const { objectType, kind } of PRUNED_KINDS) {
    const rows = await tx.q
      .selectFrom('node')
      .select(['id', 'unique_id', 'parent_id', 'path'])
      .where('node_object_type', '=', objectType)
      .where('trashed', '=', tx.dialect.boolValue(false) as boolean)
      .execute()
    const held = new Set(
      rows
        .filter((row) => keep.has(String(row.unique_id).toLowerCase()))
        .flatMap((row) => String(row.path).split(',')),
    )
    const leaving = rows.filter(
      (row) => !inFile.has(String(row.unique_id).toLowerCase()) && !held.has(String(row.id)),
    )
    const leavingIds = new Set(leaving.map((row) => Number(row.id)))
    // The top of each branch: recycling or deleting it takes its children too.
    const tops = leaving.filter((row) => !leavingIds.has(Number(row.parent_id)))
    const repo = new DocumentRepository(tx, { kind, nodeState, nodeId, inTreeLock: true })
    const used =
      mode === 'replace-all' && kind === 'document'
        ? await pagesInUse(
            tx,
            tops.map((row) => String(row.unique_id)),
          )
        : new Set<string>()
    if (mode === 'replace-all') await repo.dropAccess(tops.map((row) => String(row.unique_id)))
    for (const row of tops) {
      const key = String(row.unique_id)
      if (mode === 'replace-all') {
        if (used.has(normaliseUuid(key))) {
          await repo.moveToRecycleBin(key, { accessChecked: true })
          later.push(() => repo.delete(key))
        } else await repo.delete(key, { accessChecked: true })
        continue
      }
      const markers = await repo.eventMarkers(key)
      const kept = await keptBinned(tx, repo, key)
      await repo.moveToRecycleBin(key, { accessChecked: true })
      pruned.push({
        key,
        kind,
        head: markers?.head,
        published: markers?.published,
        served: markers?.served,
        kept,
      })
    }
  }
  return {
    pruned,
    async finish() {
      await nothingLeftWithout()
      for (const remove of later) await remove()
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
export async function recordPruned(tx: Db, runId: string, pruned: PrunedNode[]): Promise<void> {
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
  await new ChangeRepository(tx).items(
    runId,
    pruned.flatMap(({ kept }) => kept),
  )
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

/** Read-only: the file's schema staged apart and synced as a replace would, then undone. */
export async function replaceSchema(
  db: Db,
  config: CromboloConfig,
  carried: CarriedSections,
): Promise<ReplaceSchema> {
  const from = (await currentSchemaState(db)).version
  // One with no schema is held to the version rules, or it would retire every type.
  const carriesSchema = (carried.carries.schema ?? []).length > 0
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-replace-check-'))
  try {
    const staged = stagedConfig(
      config,
      stageSections(config, keepSiteWorkflows(config, carried), { replace: true }, dir),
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
  /** What the site has that the file does not, by kind: recycled, or deleted. */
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
  for (const { objectType, kind } of PRUNED_KINDS) {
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
      // Story 689: a replace keeps the site's workflows its file lacks.
      if (isWorkflowKey(bundlePath)) continue
      if (!carriedPaths.has(bundlePath)) filesRemoved.push(join(dir, path))
    }
  }
  return { leaving, filesRemoved }
}
