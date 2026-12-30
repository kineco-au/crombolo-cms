/**
 * Bundle → database.
 *
 * Four properties the implementation is shaped around, in order of how badly
 * getting them wrong would hurt:
 *
 * 1. **Everything goes through `DocumentRepository`.** `is_current` is
 *    maintained on insert by the repository's own write path; a writer reaching
 *    into `property_value` would corrupt the flag that every hot-path read
 *    depends on.
 * 2. **Values are an overlay, never a replacement.** `#appendValues` treats what
 *    it is given as the complete set and *clears* anything current that is
 *    absent from it. So the values handed to `update` are this node's current
 *    values with the bundle's laid over them — otherwise an import silently
 *    empties every property the bundle does not carry.
 * 3. **One lock and one transaction for the whole run**, so a failure anywhere
 *    leaves nothing behind. `inTreeLock` on the repositories is what makes that
 *    possible without deadlocking on re-entry.
 * 4. **Two passes.** Every node is created before any value is written, so a
 *    page that links to a page that links back needs no ordering cleverness.
 *
 * Sibling order needs no handling of its own: nodes are created in the bundle's
 * own order within a parent, and `nodes.create` appends, so new siblings land
 * in bundle order after whatever was already there. The bundle's `sortOrder` is
 * therefore not replayed — appending is the only sane answer when the
 * destination already has children, and it is what this gives.
 *
 * Idempotence falls out of (2): the repository appends only what differs, so
 * importing the same bundle twice writes no values the second time.
 *
 * What a run applied to each node is recorded (`content_applied`, story 163),
 * so the next import compares three ways: a field only the bundle changed is
 * taken, one only the site changed is kept, and a node's name, place and order
 * follow the bundle under the same rule.
 */
import type { DocumentAggregate, DocumentValue, MediaPolicy } from '@crombolo/core'
import { normaliseUuid, SystemNodes } from '@crombolo/core'
import {
  ACCESS_PREFIX,
  type AppliedState,
  appendCacheInstruction,
  appliedValueKey,
  binnedFrom,
  type ChangeItemInput,
  ChangeRepository,
  ContentAppliedRepository,
  type ContentKind,
  ContentTypeRepository,
  type Db,
  DocumentRepository,
  FolderRepository,
  fromDbBool,
  heldSchemaState,
  insideTransaction,
  isOrdered,
  LEFT_OUT_PREFIX,
  Locks,
  MEDIA_ACCESS_PREFIX,
  MediaAccessRepository,
  nameIn,
  type OrderedKind,
  orderedUnder,
  orderPath,
  ownMediaLimits,
  type PageMarkers,
  type PagePlace,
  PLACE_PREFIX,
  PublicAccessRepository,
  PublishBlockedError,
  RedirectRepository,
  SCHEDULE_PREFIX,
  settleTwins,
  systemContentTypeAggregate,
  type TransferAction,
  TransferRunRepository,
} from '@crombolo/data'
import { propertyHandle, readAnswers } from './answers.ts'
import {
  type CheckOptions,
  checkBundle,
  type NodePlan,
  shopTypesNamed,
  type TransferCheck,
  underOf,
} from './check.ts'
import { isLive } from './go-live.ts'
import { fitSetMedia } from './media-fit.ts'
import {
  BUNDLE_FOLDERS,
  type BundleFolderKind,
  type BundleKind,
  type BundleLive,
  type BundleNode,
  type BundleValue,
  type ContentSet,
  isBundleFolder,
} from './model.ts'
import { asShown, inBundleOrder, inTheirPlaces, placedIn } from './order.ts'

/** A page's earlier addresses, as what a change leaves out is named. */
export const earlierAddressesOf = (node: BundleNode): string =>
  `earlier addresses of ${JSON.stringify(node.variants[0]?.name ?? node.key)}`

/** Where each page stands and whether it is published, by key. */
export async function placesOf(tx: Db, keys: readonly string[]): Promise<Map<string, PagePlace>> {
  const out = new Map<string, PagePlace>()
  for (let at = 0; at < keys.length; at += 500) {
    const rows = await tx.q
      .selectFrom('node as n')
      .innerJoin('document as d', 'd.node_id', 'n.id')
      .leftJoin('node as p', 'p.id', 'n.parent_id')
      .select([
        'n.unique_id',
        'n.trashed',
        'n.sort_order',
        'd.published',
        'n.parent_id',
        'p.unique_id as parent',
      ])
      .where('n.workspace_id', 'is', null)
      .where('n.unique_id', 'in', keys.slice(at, at + 500).map(normaliseUuid))
      .execute()
    for (const row of rows) {
      const trashed = fromDbBool(row.trashed)
      out.set(normaliseUuid(String(row.unique_id)), {
        parentKey:
          trashed || Number(row.parent_id) === SystemNodes.Root || !row.parent
            ? null
            : normaliseUuid(String(row.parent)),
        published: fromDbBool(row.published),
        ...(trashed
          ? { trashed: true, binnedFrom: await binnedFrom(tx, String(row.unique_id)) }
          : { sortOrder: Number(row.sort_order) }),
      })
    }
  }
  return out
}

const CONTENT_KIND: Record<BundleKind, ContentKind> = {
  document: 'document',
  media: 'media',
  element: 'element',
  blueprint: 'blueprint',
  'element-folder': 'element',
  'blueprint-folder': 'blueprint',
}

export interface ImportOptions extends CheckOptions {
  /** Where the pages a replace moved out of what goes stood before it (story 985). */
  stood?: ReadonlyMap<string, PagePlace>
  /** Recorded as who applied the run. */
  nodeId?: string
  /** A human label for the run listing. */
  label?: string | undefined
  /** The npm package the bundle arrived in, recorded on the run. */
  package?: { name: string; version: string } | undefined
  /** Who signed it, a key's fingerprint or a CI source's repository, recorded on the run (story 316). */
  signedBy?: string | undefined
}

export interface ImportResult {
  /** Undefined when the run was refused: nothing was written. */
  runId: string | undefined
  check: TransferCheck
  applied: NodePlan[]
  /** Nodes published, by key. */
  published: string[]
  /** Set when `--publish` was asked for and a business rule refused one. */
  publishFailures: Array<{ key: string; reason: string }>
  /** Protected pages, schedules and redirects written. */
  rules: { access: number; schedules: number; redirects: number }
}

/** Parents before children, for whatever the bundle carries. */
function inTreeOrder(nodes: readonly BundleNode[]): BundleNode[] {
  const byKey = new Map(nodes.map((n) => [n.key, n]))
  const done = new Set<string>()
  const ordered: BundleNode[] = []
  const visit = (node: BundleNode, seen: Set<string>): void => {
    if (done.has(node.key) || seen.has(node.key)) return
    seen.add(node.key)
    const parent = node.parent ? byKey.get(node.parent) : undefined
    if (parent) visit(parent, seen)
    if (done.has(node.key)) return
    done.add(node.key)
    ordered.push(node)
  }
  for (const node of nodes) visit(node, new Set())
  return ordered
}

/** The bundle's values laid over what is here, keyed as the database keys them. */
function overlay(current: readonly DocumentValue[], said: readonly BundleValue[]): DocumentValue[] {
  const at = (
    v: { culture: string | null; segment: string | null; environment?: string | null },
    alias: string,
  ) => `${alias}|${v.culture ?? ''}|${v.segment ?? ''}|${v.environment ?? ''}`
  const merged = new Map<string, DocumentValue>()
  for (const value of current) merged.set(at(value, value.alias), value)
  for (const value of said)
    merged.set(at(value, value.property), {
      alias: value.property,
      culture: value.culture,
      segment: value.segment,
      ...(value.environment ? { environment: value.environment } : {}),
      value: value.value,
    })
  return [...merged.values()]
}

export async function importBundle(
  db: Db,
  set: ContentSet,
  options: ImportOptions = {},
): Promise<ImportResult> {
  return db.locks.withLock(Locks.ContentTree, async () =>
    db.transaction((tx) => applyBundle(tx, set, options)),
  )
}

/** Thrown to roll a rehearsal back, carrying what the run would have done. */
class Rehearsed extends Error {
  constructor(readonly result: ImportResult) {
    super('A rehearsal is always rolled back.')
  }
}

/**
 * Which pages `--publish` would refuse, and why, found by doing the import and
 * rolling it back: the rules and their wording are the import's own. Media
 * files are not placed, since that happens outside the database. Undefined
 * while the check has something outstanding, because the import would stop
 * there and publish nothing.
 */
export async function rehearsePublish(
  db: Db,
  set: ContentSet,
  options: ImportOptions = {},
): Promise<Array<{ key: string; reason: string }> | undefined> {
  // Inside an enclosing transaction this one would join it, and catching the
  // throw would leave every write in place. A rehearsal must be its own.
  if (insideTransaction()) throw new Error('A rehearsal cannot run inside another transaction.')
  try {
    await db.locks.withLock(Locks.ContentTree, () =>
      db.transaction(async (tx) => {
        throw new Rehearsed(await applyBundle(tx, set, { ...options, publish: true }))
      }),
    )
  } catch (error) {
    if (!(error instanceof Rehearsed)) throw error
    return error.result.runId ? error.result.publishFailures : undefined
  }
  return undefined
}

async function applyBundle(
  tx: Db,
  given: ContentSet,
  options: ImportOptions,
): Promise<ImportResult> {
  {
    const state = await heldSchemaState(tx)
    const { set } = await fitSetMedia(tx, given, options.mediaTypesAfter)
    // The check runs again inside the lock, over the tree as it is now, so a
    // decision made against a stale read cannot slip through. Same discipline
    // `upgrade` uses before it cuts over.
    const check = await checkBundle(tx, given, options)
    if (check.outstanding.length > 0)
      return {
        runId: undefined,
        check,
        applied: [],
        published: [],
        publishFailures: [],
        rules: { access: 0, schedules: 0, redirects: 0 },
      }

    const nodeState = { version: state.version, revision: state.revision }
    const runs = new TransferRunRepository(tx)
    const types = new ContentTypeRepository(tx)
    // The shop's types the check stood in for, made now it has passed (story 576).
    for (const def of shopTypesNamed(set))
      if (!(await types.byKey(def.key))) await types.save(systemContentTypeAggregate(def))
    // A media node's type is a different object type, invisible to a
    // repository reading content types. See the same pairing in `check.ts`.
    const mediaTypes = new ContentTypeRepository(tx, { kind: 'media' })
    const typesFor = (kind: BundleKind): ContentTypeRepository =>
      CONTENT_KIND[kind] === 'media' ? mediaTypes : types

    const repos = new Map<ContentKind, DocumentRepository>()
    const repoFor = (kind: BundleKind): DocumentRepository => {
      const contentKind = CONTENT_KIND[kind]
      const existing = repos.get(contentKind)
      if (existing) return existing
      const repo = new DocumentRepository(tx, {
        kind: contentKind,
        nodeState,
        mainOnly: true,
        nodeId: options.nodeId,
        // One lock for the run, taken above.
        inTreeLock: true,
      })
      repos.set(contentKind, repo)
      return repo
    }

    // Story 690: a run declared for this bundle before the restart is filled, not started.
    const runId = (await runs.expectedFor(set.manifest.id)) ?? crypto.randomUUID()
    await runs.start({
      id: runId,
      bundleId: set.manifest.id,
      bundleLabel: options.label ?? null,
      packageName: options.package?.name ?? null,
      packageVersion: options.package?.version ?? null,
      bundleType: set.manifest.bundleType ?? null,
      signedBy: options.signedBy ?? null,
      direction: 'import',
      revertsRunId: null,
      schemaStateId: state.id,
      startedAt: new Date(),
      appliedBy: options.nodeId ?? null,
      nodeCount: 0,
    })

    const planByKey = new Map(check.plan.map((p) => [p.key, p]))
    const ordered = inTreeOrder(set.nodes.filter((node) => !isBundleFolder(node.kind))).filter(
      (node) => planByKey.get(node.key)?.action !== 'skip',
    )

    /** A node's names, or the free ones the check found for it (story 739), under `variants`. */
    const namedAs = (node: BundleNode, variants = node.variants) => {
      const given = planByKey.get(node.key)?.names
      return variants.map(({ culture, segment, name }) => {
        const free = given && nameIn(given, culture)
        return {
          culture,
          segment,
          name: free && free !== nameIn(node.variants, culture) ? free : name,
        }
      })
    }

    // Folders first, in the source's order within a parent, so what a folder holds
    // lands in it. One that is here stays as it is (stories 283, 616).
    const foldersHere = new Set<string>()
    const madeFolders: Array<{ key: string; kind: BundleFolderKind }> = []
    const folderPlans: NodePlan[] = []
    const carriedFolders = set.nodes
      .filter((node) => isBundleFolder(node.kind))
      .sort((a, b) => a.sortOrder - b.sortOrder)
    for (const node of inTreeOrder(carriedFolders)) {
      const plan = planByKey.get(node.key)
      if (!plan || plan.action === 'skip') continue
      if (!isBundleFolder(node.kind)) continue
      const { objectType, itemType } = BUNDLE_FOLDERS[node.kind]
      const folders = new FolderRepository(tx, objectType, itemType)
      foldersHere.add(node.key)
      folderPlans.push(plan)
      if (plan.action !== 'create') continue
      const parentKey =
        node.parent && foldersHere.has(node.parent)
          ? node.parent
          : (underOf(options, node.kind)?.key ??
            (node.parent && (await repoFor(node.kind).nodes.byKey(node.parent))?.trashed === false
              ? node.parent
              : null))
      if (await folders.byKey(node.key)) {
        if ((await folders.restore(node.key, parentKey)) === 'invalid')
          throw new Error(
            `"${node.key}" could not be taken out of the recycle bin: its parent is in it.`,
          )
      } else
        await folders.create({
          key: node.key,
          name: node.variants[0]?.name ?? '',
          parentKey,
        })
      madeFolders.push({ key: node.key, kind: node.kind })
    }

    // What each node was before this run, read before anything is written:
    // the two numbers a revert needs to put the site back.
    const before = new Map<string, PageMarkers>()
    for (const node of ordered) {
      const markers = await repoFor(node.kind).eventMarkers(node.key)
      if (markers) before.set(node.key, markers)
    }
    const placesBefore = await placesOf(tx, [...before.keys()])

    // Pass one: every node exists, with its name, and nothing else. A value
    // written in pass two can therefore refer to any node in the bundle.
    const created = new Set<string>()
    /** Those at the top level only because what they belong under is nowhere (story 984). */
    const parentless = new Set<string>()
    /** Where each created node actually landed, which the sort below groups by. */
    const landedUnder = new Map<string, string | null>()
    for (const node of ordered) {
      if (before.has(node.key)) continue
      const repo = repoFor(node.kind)
      const forKind = typesFor(node.kind)
      const type =
        (node.contentType.key ? await forKind.byKey(node.contentType.key) : undefined) ??
        (await forKind.byAlias(node.contentType.alias))
      // The check raises `missing-content-type` for this and refuses the run,
      // so reaching here means the two disagree. Throwing rolls the whole
      // transaction back; skipping the node would import part of the bundle
      // and report success.
      if (!type)
        throw new Error(
          `No content type "${node.contentType.alias}" for "${node.key}", which the check should have refused.`,
        )
      const under = underOf(options, node.kind)?.key ?? null
      const placed =
        node.parent !== null &&
        (created.has(node.parent) ||
          before.has(node.parent) ||
          foldersHere.has(node.parent) ||
          (!under && (await repo.nodes.byKey(node.parent))?.trashed === false))
      const parentKey = placed ? node.parent : under
      if (node.parent && !placed && !under) parentless.add(node.key)
      await repo.create({
        key: node.key,
        contentTypeKey: type.key,
        parentKey,
        values: [],
        variants: namedAs(node),
        keepNames: true,
      })
      created.add(node.key)
      landedUnder.set(node.key, parentKey)
    }

    // A replace takes back what the bundle carries out of the recycle bin, parents first,
    // to where the bundle has it. One whose parent's restore brought it back stays there.
    for (const node of ordered) {
      if (!planByKey.get(node.key)?.restore) continue
      const repo = repoFor(node.kind)
      const parentKey =
        node.parent && (await repo.nodes.byKey(node.parent))
          ? node.parent
          : (underOf(options, node.kind)?.key ?? null)
      const restored = await repo.restore(node.key, parentKey, { keepNames: true })
      if (restored === 'invalid')
        throw new Error(
          `"${node.key}" could not be taken out of the recycle bin: its parent is in it.`,
        )
    }

    // The order a bundle's nodes sit in among their siblings travels with it.
    // Without this they keep the order the run happened to create them in,
    // which is a hash order, not an editor's — a site's navigation arrives
    // shuffled. Only the nodes this run created are placed, and only into the
    // slots they already occupy, so siblings that were here keep theirs.
    const childKeys = async (kind: OrderedKind, parentKey: string | null) =>
      (await repoFor(kind).children(parentKey, 0, 1_000_000)).items.map((row) =>
        normaliseUuid(row.key),
      )
    /** Each parent whose children were put in another order, with the order they stood in. */
    const ordersWere: Array<{ kind: OrderedKind; parentKey: string | null; before: string[] }> = []
    /** Puts `nodes` in the bundle's order beneath each parent, in the places they hold. */
    const putInOrder = async (
      nodes: readonly BundleNode[],
      parentOf: (node: BundleNode) => string | null,
      wants?: (group: readonly BundleNode[]) => boolean,
    ) => {
      const groups = [
        ...Map.groupBy(nodes, (node) => orderedUnder(node.kind, parentOf(node))).values(),
      ].filter((group) => group.length > 1 && (wants?.(group) ?? true))
      const keys = groups.flatMap((group) => {
        const parent = parentOf(group[0] as BundleNode)
        return [...(parent ? [parent] : []), ...group.map((node) => node.key)]
      })
      const rows = new Map(
        (await repoFor('document').nodes.byKeys(keys)).map((row) => [normaliseUuid(row.key), row]),
      )
      for (const group of groups) {
        const [{ kind }] = group as [BundleNode]
        if (!isOrdered(kind)) continue
        const parentKey = parentOf(group[0] as BundleNode)
        const parentId = parentKey ? rows.get(normaliseUuid(parentKey))?.id : SystemNodes.Root
        const here = group.flatMap((node) => {
          const row = rows.get(normaliseUuid(node.key))
          return row && !row.trashed && row.parentId === parentId ? [row] : []
        })
        const now = asShown(here)
        const wanted = inBundleOrder(here, group)
        if (wanted.every((row, index) => row === now[index])) continue
        if (wants && !ordersWere.some((o) => o.kind === kind && o.parentKey === parentKey))
          ordersWere.push({ kind, parentKey, before: await childKeys(kind, parentKey) })
        await repoFor(kind).sort(parentKey, inTheirPlaces(here, wanted))
      }
    }
    await putInOrder(
      ordered.filter((node) => created.has(node.key) && isOrdered(node.kind)),
      (node) => landedUnder.get(node.key) ?? null,
    )

    // Pass two: the values, overlaid onto whatever is here.
    const answersTo = readAnswers(options)
    const applied: NodePlan[] = [...folderPlans]
    /** Story 981: the bundle's drafts, written once what it has live beneath them is published. */
    const draftsOver: Array<() => Promise<unknown>> = []
    for (const node of ordered) {
      const plan = planByKey.get(node.key)
      const kept = new Set(plan?.keepLocal ?? [])
      // Nothing of the bundle's to write — every difference kept, or none at
      // all — so no new version either. A replace still clears what the bundle
      // does not carry.
      if (plan?.action === 'unchanged' && (!options.replace || plan.keepsRest)) {
        applied.push(plan)
        continue
      }
      const repo = repoFor(node.kind)
      const current = await repo.byKey(node.key)
      if (!current) continue
      // A value for a property the type has no longer is dropped, as the check's
      // `missing-property` says. The values kept here are left out of the overlay,
      // so they stay as they are; the rest are the bundle's. One update, so one new version.
      const has = new Set(await repo.propertyAliases(node.key))
      // What an answer keeps stays, and a name changed only here since the last import.
      const answers = answersTo(node.key, created.has(node.key) ? 'nowhere' : 'here')
      const keepsField = (alias: string, culture: string | null, environment?: string | null) =>
        !created.has(node.key) &&
        (kept.has(propertyHandle(alias, culture, environment)) ||
          answers.field(alias, culture, environment) === 'keep-local')
      const keepsName = (culture: string | null) =>
        !created.has(node.key) && answers.name(culture) === 'keep-local'
      const keptCultures = new Set(plan?.keepNames ?? [])
      /** Writes what the bundle has of the node over what is `here`. */
      const write = (said: BundleLive, here: Pick<DocumentAggregate, 'values' | 'variants'>) =>
        repo.update({
          key: node.key,
          contentTypeKey: current.contentTypeKey,
          parentKey: current.parentKey,
          values: overlay(
            options.replace
              ? // One for an environment stays unless it is sent empty (story 387).
                here.values.flatMap((value) =>
                  keepsField(value.alias, value.culture, value.environment)
                    ? [value]
                    : value.environment
                      ? [{ ...value, value: null }]
                      : [],
                )
              : here.values,
            said.values.filter(
              (value) =>
                has.has(value.property) &&
                !keepsField(value.property, value.culture, value.environment),
            ),
          ),
          variants: [
            // A language kept as it is here, and not here, isn't added.
            ...namedAs(node, said.variants).flatMap((v) => {
              const mine = nameIn(here.variants, v.culture)
              if (keptCultures.has(v.culture ?? ''))
                return mine === undefined ? [] : [{ ...v, name: mine }]
              return [{ ...v, name: keepsName(v.culture) && mine !== undefined ? mine : v.name }]
            }),
            // Media is in a language by its name there: a replace takes away what it lacks,
            // and the version written otherwise names each it keeps.
            ...(node.kind === 'media'
              ? here.variants
                  .filter((c) => c.culture && !node.variants.some((v) => v.culture === c.culture))
                  .map((c) => ({
                    culture: c.culture,
                    segment: c.segment,
                    name: options.replace && !keepsName(c.culture) ? '' : c.name,
                  }))
              : []),
          ],
          keepNames: true,
        })
      if (node.live && plan?.liveFirst) {
        const live = await repo.byKeyLive(node.key)
        await write(node.live, { values: live?.values ?? [], variants: (live ?? current).variants })
        draftsOver.push(() => write(node, current))
      } else await write(node, current)
      if (plan) applied.push(plan)
    }

    // A node the bundle moved, and the site did not, follows it.
    for (const node of ordered) {
      const moveTo = planByKey.get(node.key)?.moveTo
      if (moveTo === undefined) continue
      const placed = await repoFor(node.kind).move(node.key, moveTo, { keepNames: true })
      if (placed === 'invalid')
        throw new Error(`"${node.key}" could not be moved: its parent is in the recycle bin.`)
    }

    // Story 984: each it made or moved stands among its siblings as the bundle has it, the others
    // in the order they were in.
    const arrived = ordered.filter(
      (node) =>
        isOrdered(node.kind) &&
        (created.has(node.key) || planByKey.get(node.key)?.moveTo !== undefined),
    )
    const landed = (node: BundleNode) =>
      landedUnder.has(node.key) ? (landedUnder.get(node.key) ?? null) : node.parent
    const besideIt = Map.groupBy(
      ordered.filter((node) => isOrdered(node.kind)),
      (node) => orderedUnder(node.kind, landed(node)),
    )
    for (const [under, group] of Map.groupBy(arrived, (node) =>
      orderedUnder(node.kind, landed(node)),
    )) {
      const [first] = group as [BundleNode]
      if (!isOrdered(first.kind)) continue
      const parentKey = landed(first)
      const now = await childKeys(first.kind, parentKey)
      const wanted = [...(besideIt.get(under) ?? [])]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((node) => normaliseUuid(node.key))
      let next = now
      for (const key of wanted)
        if (group.some((node) => normaliseUuid(node.key) === key) && next.includes(key))
          next = placedIn(next, key, wanted) ?? next
      if (next.join() === now.join()) continue
      ordersWere.push({ kind: first.kind, parentKey, before: now })
      await repoFor(first.kind).sort(
        parentKey,
        next.map((key, sortOrder) => ({ key, sortOrder })),
      )
    }

    // Nodes the bundle reordered, and the site did not, take the bundle's order
    // among the siblings the bundle carries, in the slots those siblings hold. A
    // replace takes it everywhere (story 947).
    const carried = ordered.filter((node) => {
      const entry = planByKey.get(node.key)
      return isOrdered(node.kind) && !entry?.keepOrder && entry?.action !== 'skip'
    })
    await putInOrder(
      carried,
      (node) => node.parent,
      (group) => options.replace === true || group.some((node) => planByKey.get(node.key)?.reorder),
    )

    // The rules a node carries, once every node they name exists.
    const rules = { access: 0, schedules: 0, redirects: 0 }
    const access = new PublicAccessRepository(tx)
    const mediaAccess = new MediaAccessRepository(tx)
    const redirects = new RedirectRepository(tx)
    const nodesHere = repoFor('document').nodes
    const changes = new ChangeRepository(tx)
    const keep = (path: string, was: unknown, now: unknown) =>
      changes.item(runId, {
        path,
        kind: 'page',
        class: 'none',
        before: JSON.stringify(was),
        after: JSON.stringify(now),
      })
    /**
     * The times a node is to be published and unpublished at, as the bundle has them. A replace
     * leaves none it lacks (story 836). Answers how many it carried.
     */
    const takeTimes = async (node: BundleNode, kind: 'document' | 'element'): Promise<number> => {
      const pages = repoFor(kind)
      const was = await pages.scheduleEntries(node.key)
      const byCulture = new Map<
        string | null,
        { publishTime: Date | null; unpublishTime: Date | null }
      >()
      const says =
        kind === 'document' ||
        set.manifest.saysLibraryTimes ||
        planByKey.get(node.key)?.takeDown !== undefined
      if (options.replace && says)
        for (const { culture } of was)
          byCulture.set(culture, { publishTime: null, unpublishTime: null })
      for (const entry of node.schedule ?? []) {
        const at = byCulture.get(entry.culture) ?? { publishTime: null, unpublishTime: null }
        if (entry.action === 'publish') at.publishTime = new Date(entry.date)
        else at.unpublishTime = new Date(entry.date)
        byCulture.set(entry.culture, at)
      }
      if (byCulture.size === 0) return 0
      await pages.setSchedule(
        node.key,
        [...byCulture].map(([culture, times]) => ({ culture, ...times })),
      )
      const now = await pages.scheduleEntries(node.key)
      const cleared = [...byCulture.keys()].filter((c) => !now.some((e) => e.culture === c))
      await keep(`${SCHEDULE_PREFIX}${normaliseUuid(node.key)}`, was, [
        ...now,
        ...cleared.map((culture) => ({ culture, publishTime: null, unpublishTime: null })),
      ])
      return node.schedule?.length ?? 0
    }
    for (const { kind, parentKey, before } of ordersWere)
      await keep(orderPath(orderedUnder(kind, parentKey)), before, await childKeys(kind, parentKey))
    for (const each of ordered) {
      // Story 979: of one kept, who may see it, its times and its earlier addresses stay as they are.
      const node: BundleNode = planByKey.get(each.key)?.keepsRest
        ? {
            ...each,
            access: undefined,
            mediaAccess: undefined,
            schedule: undefined,
            redirects: undefined,
          }
        : each
      const ruled = node.kind === 'document' || node.kind === 'blueprint'
      const ruleBefore = ruled ? await access.ruleOf(node.key) : null
      if (node.access) {
        const saved = await access.save({
          nodeKey: node.key,
          loginNodeKey: node.access.loginNode,
          errorNodeKey: node.access.errorNode,
          memberGroupNames: node.access.memberGroups,
          // Story 1019: left out of the file, they stay as they are here.
          memberUserNames: node.access.memberUserNames ?? ruleBefore?.memberUserNames ?? [],
        })
        if (saved) rules.access += 1
      }
      // Story 604: who may see it, as its change carries it, changed by the import or not.
      if (ruled) {
        const rule = await access.ruleOf(node.key)
        if (ruleBefore || rule)
          await keep(`${ACCESS_PREFIX}${normaliseUuid(node.key)}`, ruleBefore, rule)
      }
      // A media node's permissions as they were there; its creator is kept as a
      // member key, and is that member wherever one has it. What it doesn't say stays,
      // but for what opens it to everyone here (story 978).
      if (node.kind === 'media' && node.mediaAccess) {
        const carried = node.mediaAccess
        const was = await ownMediaLimits(tx, node.key)
        if (carried.rule) {
          if (await mediaAccess.save({ nodeKey: node.key, ...carried.rule })) rules.access += 1
        } else if ((await mediaAccess.byNodeKey(node.key))?.publicRead)
          await mediaAccess.remove(node.key)
        const own = await mediaAccess.itemAccess(node.key)
        const kept = (policy: MediaPolicy = 'inherit') => (policy === 'public' ? 'inherit' : policy)
        await mediaAccess.setItemAccess(node.key, {
          readPolicy: carried.readPolicy ?? kept(own?.readPolicy),
          writePolicy: carried.writePolicy ?? kept(own?.writePolicy),
        })
        if (carried.creator) await mediaAccess.setCreator(node.key, carried.creator)
        const now = await ownMediaLimits(tx, node.key)
        if (JSON.stringify(was) !== JSON.stringify(now))
          await keep(`${MEDIA_ACCESS_PREFIX}${normaliseUuid(node.key)}`, was, now)
      }
      if ((node.kind === 'document' || node.kind === 'element') && node === each)
        rules.schedules += await takeTimes(node, node.kind)
      const answered = new Set(
        node.redirects?.length
          ? (await redirects.byDocument(node.key, { take: 1000 })).items.map((r) => r.pattern)
          : [],
      )
      // Story 604: no change carries the addresses a page had, so its change says so.
      if (node.redirects?.some((r) => !answered.has(r.path)))
        await changes.item(runId, {
          path: `${LEFT_OUT_PREFIX}${earlierAddressesOf(node)}`,
          kind: 'page',
          class: 'none',
          before: null,
          after: 'added',
        })
      for (const redirect of node.redirects ?? []) {
        const root = redirect.root && (await nodesHere.byKey(redirect.root)) ? redirect.root : null
        await redirects.save({
          source: 'tracked',
          matchKind: 'exact',
          pattern: redirect.path,
          rootKey: root,
          culture: redirect.culture,
          targetKind: 'document',
          target: node.key,
          statusCode: 301,
          sortOrder: 0,
        })
        rules.redirects += 1
      }
    }

    // Story 836: what the bundle has unpublished comes down, and only what the check named.
    for (const node of ordered) {
      const down = planByKey.get(node.key)?.takeDown
      if (down) await repoFor(node.kind).unpublish(node.key, down.cultures)
    }

    // Publishing is last, and parents first: an unpublished ancestor makes a
    // published descendant unreachable, so the repository refuses it. A replace that takes
    // pages down has those beneath them as the bundle has them: published, and not reached.
    const published: string[] = []
    const publishFailures: Array<{ key: string; reason: string }> = []
    if (options.publish) {
      for (const node of ordered) {
        let live = node.variants.filter((v) => v.published)
        if (live.length === 0 || node.kind === 'media') continue
        const plan = planByKey.get(node.key)
        if (plan?.keepsRest) {
          const here =
            plan.action === 'update' ? await repoFor(node.kind).byKey(node.key) : undefined
          live = live.filter((v) =>
            isLive(here?.variants.find((h) => h.culture === v.culture)?.state),
          )
          if (live.length === 0) continue
        }
        if (plan?.draftStays || (node.live && !plan?.liveFirst)) continue
        const cultures = live.map((v) => v.culture).filter((c): c is string => c !== null)
        try {
          await repoFor(node.kind).publish(node.key, cultures.length > 0 ? cultures : null, {
            beneathUnpublished: options.takeDown === true,
          })
          published.push(node.key)
        } catch (error) {
          if (!(error instanceof PublishBlockedError)) throw error
          publishFailures.push({ key: node.key, reason: error.message })
        }
      }
    }
    for (const write of draftsOver) await write()
    await settleTwins(
      tx,
      repoFor('document'),
      ordered.map((node) => node.key),
    )

    for (const node of ordered) {
      const markers = await repoFor(node.kind).eventMarkers(node.key)
      const was = before.get(node.key)
      const plan = planByKey.get(node.key)
      const action: TransferAction = !was
        ? 'create'
        : plan?.restore
          ? 'unrecycle'
          : (plan?.action ?? 'unchanged')
      await runs.record({
        runId,
        nodeKey: node.key,
        kind: node.kind,
        action,
        beforeEventId: was?.head ?? null,
        beforePublishedEventId: was?.published ?? null,
        servedBefore: was?.served,
        eventId: markers?.head ?? null,
      })
    }
    for (const { key, kind } of madeFolders)
      await runs.record({
        runId,
        nodeKey: key,
        kind,
        action: 'create',
        beforeEventId: null,
        beforePublishedEventId: null,
        eventId: null,
      })
    // What this run applied, for the next import to compare against. A node
    // that kept its own order keeps the order recorded before.
    const appliedRecords = new ContentAppliedRepository(tx)
    const earlier = await appliedRecords.byKeys(ordered.map((node) => node.key))
    const rowsNow = new Map(
      (await repoFor('document').nodes.byKeys(ordered.map((node) => node.key))).map((row) => [
        row.key,
        row,
      ]),
    )
    const wroteOver: ChangeItemInput[] = []
    for (const node of ordered) {
      const row = rowsNow.get(node.key)
      if (!row) continue
      const state: AppliedState = {
        values: Object.fromEntries(
          node.values.map((v) => [
            appliedValueKey(v.property, v.culture, v.segment, v.environment),
            v.value,
          ]),
        ),
        byEnvironment: true,
        names: Object.fromEntries(node.variants.map((v) => [v.culture ?? '', v.name])),
        parent: parentless.has(node.key) ? null : node.parent,
        bundleSortOrder: node.sortOrder,
        sortOrder: planByKey.get(node.key)?.keepOrder
          ? (earlier.get(node.key)?.sortOrder ?? row.sortOrder)
          : row.sortOrder,
      }
      wroteOver.push(...(await appliedRecords.record(node.key, runId, state)))
    }
    await new ChangeRepository(tx).items(runId, wroteOver)

    // Story 604: where each page it moved, restored or published stood, and stands.
    for (const [key, now] of await placesOf(tx, [...placesBefore.keys()])) {
      const was = options.stood?.get(key) ?? placesBefore.get(key)
      if (
        was &&
        (was.parentKey !== now.parentKey ||
          was.published !== now.published ||
          was.trashed !== now.trashed)
      )
        await keep(`${PLACE_PREFIX}${normaliseUuid(key)}`, was, now)
    }

    await runs.finish(runId, ordered.length + madeFolders.length)

    // Other nodes drop their published cache; this one already has.
    await appendCacheInstruction(tx, {
      kind: 'content',
      payload: { bundle: set.manifest.id },
      by: options.nodeId,
    })

    return { runId, check, applied, published, publishFailures, rules }
  }
}
