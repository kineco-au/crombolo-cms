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
import type { DocumentValue } from '@crombolo/core'
import { ObjectTypes } from '@crombolo/core'
import {
  type AppliedState,
  appendCacheInstruction,
  appliedValueKey,
  ComponentRepository,
  ContentAppliedRepository,
  type ContentKind,
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  DocumentRepository,
  FolderRepository,
  insideTransaction,
  Locks,
  MediaAccessRepository,
  PublicAccessRepository,
  PublishBlockedError,
  RedirectRepository,
  type TransferAction,
  TransferRunRepository,
} from '@crombolo/data'
import {
  type CheckOptions,
  checkBundle,
  type NodePlan,
  propertyHandle,
  type TransferCheck,
  underOf,
} from './check.ts'
import type { BundleKind, BundleNode, ContentSet } from './model.ts'
import { type AppliedPerson, applyPeople } from './people-apply.ts'

const CONTENT_KIND: Record<BundleKind, ContentKind> = {
  document: 'document',
  media: 'media',
  element: 'element',
  blueprint: 'blueprint',
  'element-folder': 'element',
}

export interface ImportOptions extends CheckOptions {
  /** Publish what the bundle says was live at the source. Without it, everything lands as a draft. */
  publish?: boolean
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
  /** Members, users and groups created or updated. */
  people: AppliedPerson[]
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
function overlay(current: readonly DocumentValue[], node: BundleNode): DocumentValue[] {
  const at = (
    v: { culture: string | null; segment: string | null; environment?: string | null },
    alias: string,
  ) => `${alias}|${v.culture ?? ''}|${v.segment ?? ''}|${v.environment ?? ''}`
  const merged = new Map<string, DocumentValue>()
  for (const value of current) merged.set(at(value, value.alias), value)
  for (const value of node.values)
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

async function applyBundle(tx: Db, set: ContentSet, options: ImportOptions): Promise<ImportResult> {
  {
    // The check runs again inside the lock, over the tree as it is now, so a
    // decision made against a stale read cannot slip through. Same discipline
    // `upgrade` uses before it cuts over.
    const check = await checkBundle(tx, set, options)
    if (check.outstanding.length > 0)
      return {
        runId: undefined,
        check,
        applied: [],
        published: [],
        publishFailures: [],
        people: [],
        rules: { access: 0, schedules: 0, redirects: 0 },
      }

    const state = await currentSchemaState(tx)
    const nodeState = { version: state.version, revision: state.revision }
    const runs = new TransferRunRepository(tx)
    const types = new ContentTypeRepository(tx)
    // A media node's type is a different object type, invisible to a
    // repository reading content types. See the same pairing in `check.ts`.
    const mediaTypes = new ContentTypeRepository(tx, { kind: 'media' })
    const typesFor = (kind: BundleKind): ContentTypeRepository =>
      CONTENT_KIND[kind] === 'media' ? mediaTypes : types
    const templates = new ComponentRepository(tx)

    const repos = new Map<ContentKind, DocumentRepository>()
    const repoFor = (kind: BundleKind): DocumentRepository => {
      const contentKind = CONTENT_KIND[kind]
      const existing = repos.get(contentKind)
      if (existing) return existing
      const repo = new DocumentRepository(tx, {
        kind: contentKind,
        nodeState,
        nodeId: options.nodeId,
        // One lock for the run, taken above.
        inTreeLock: true,
      })
      repos.set(contentKind, repo)
      return repo
    }

    const runId = crypto.randomUUID()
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
    const ordered = inTreeOrder(set.nodes.filter((node) => node.kind !== 'element-folder')).filter(
      (node) => planByKey.get(node.key)?.action !== 'skip',
    )

    // Library folders first, in the source's order within a parent, so an element
    // lands in its folder. One that is here stays as it is (story 283).
    const folders = new FolderRepository(tx, ObjectTypes.ElementContainer, ObjectTypes.Element)
    const foldersHere = new Set<string>()
    const madeFolders: string[] = []
    const folderPlans: NodePlan[] = []
    const carriedFolders = set.nodes
      .filter((node) => node.kind === 'element-folder')
      .sort((a, b) => a.sortOrder - b.sortOrder)
    for (const node of inTreeOrder(carriedFolders)) {
      const plan = planByKey.get(node.key)
      if (!plan || plan.action === 'skip') continue
      foldersHere.add(node.key)
      folderPlans.push(plan)
      if (plan.action !== 'create') continue
      const parentKey =
        node.parent && foldersHere.has(node.parent)
          ? node.parent
          : (options.under?.key ??
            (node.parent && (await repoFor('element').nodes.byKey(node.parent))
              ? node.parent
              : null))
      if (await folders.byKey(node.key)) await folders.restore(node.key, parentKey)
      else
        await folders.create({
          key: node.key,
          name: node.variants[0]?.name ?? '',
          parentKey,
        })
      madeFolders.push(node.key)
    }

    // What each node was before this run, read before anything is written:
    // the two numbers a revert needs to put the site back.
    const before = new Map<string, { head: number | undefined; published: number | undefined }>()
    for (const node of ordered) {
      const markers = await repoFor(node.kind).eventMarkers(node.key)
      if (markers) before.set(node.key, markers)
    }

    // Pass one: every node exists, with its name, and nothing else. A value
    // written in pass two can therefore refer to any node in the bundle.
    const created = new Set<string>()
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
      const parentKey =
        node.parent &&
        !created.has(node.parent) &&
        !before.has(node.parent) &&
        !foldersHere.has(node.parent)
          ? (underOf(options, node.kind)?.key ?? null)
          : (node.parent ?? underOf(options, node.kind)?.key ?? null)
      await repo.create({
        key: node.key,
        contentTypeKey: type.key,
        componentKey: node.template
          ? ((await templates.byAlias(node.template))?.key ?? null)
          : null,
        parentKey,
        values: [],
        variants: node.variants.map((v) => ({
          culture: v.culture,
          segment: v.segment,
          name: v.name,
        })),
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
      const restored = await repo.restore(node.key, parentKey)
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
    const newByParent = new Map<string | null, BundleNode[]>()
    for (const node of ordered) {
      if (!created.has(node.key) || node.kind !== 'document') continue
      const parent = landedUnder.get(node.key) ?? null
      const group = newByParent.get(parent)
      if (group) group.push(node)
      else newByParent.set(parent, [node])
    }
    for (const [parent, group] of newByParent) {
      if (group.length < 2) continue
      const documents = repoFor('document')
      const rows = await documents.nodes.byKeys(group.map((n) => n.key))
      const slots = rows.map((row) => row.sortOrder).sort((a, b) => a - b)
      const wanted = [...group].sort((a, b) => a.sortOrder - b.sortOrder)
      await documents.sort(
        parent,
        wanted.flatMap((node, index) => {
          const sortOrder = slots[index]
          return sortOrder === undefined ? [] : [{ key: node.key, sortOrder }]
        }),
      )
    }

    // Pass two: the values, overlaid onto whatever is here.
    const applied: NodePlan[] = [...folderPlans]
    for (const node of ordered) {
      const plan = planByKey.get(node.key)
      const kept = new Set(plan?.keepLocal ?? [])
      // Nothing of the bundle's to write — every difference kept, or none at
      // all — so no new version either. A replace still clears what the bundle
      // does not carry.
      if (plan?.action === 'unchanged' && !options.replace) {
        applied.push(plan)
        continue
      }
      const repo = repoFor(node.kind)
      const current = await repo.byKey(node.key)
      if (!current) continue
      // The values kept here are left out of the overlay, so they stay as they
      // are; the rest are the bundle's. One update, so one new version.
      const taken =
        kept.size > 0
          ? {
              ...node,
              values: node.values.filter(
                (value) => !kept.has(propertyHandle(value.property, value.culture)),
              ),
            }
          : node
      // A node answered keep-local as a whole keeps its names too, and a name
      // changed only here since the last import stays.
      const keepNames = plan?.resolution === 'keep-local'
      const keptCultures = new Set(plan?.keepNames ?? [])
      await repo.update({
        key: node.key,
        contentTypeKey: current.contentTypeKey,
        componentKey: node.template
          ? ((await templates.byAlias(node.template))?.key ?? current.componentKey)
          : current.componentKey,
        parentKey: current.parentKey,
        values: overlay(options.replace ? [] : current.values, taken),
        variants: keepNames
          ? current.variants.map((v) => ({
              culture: v.culture,
              segment: v.segment,
              name: v.name,
            }))
          : node.variants.map((v) => ({
              culture: v.culture,
              segment: v.segment,
              name: keptCultures.has(v.culture ?? '')
                ? (current.variants.find((c) => (c.culture ?? '') === (v.culture ?? ''))?.name ??
                  v.name)
                : v.name,
            })),
      })
      if (plan) applied.push(plan)
    }

    // A node the bundle moved, and the site did not, follows it.
    for (const node of ordered) {
      const moveTo = planByKey.get(node.key)?.moveTo
      if (moveTo === undefined) continue
      await repoFor(node.kind).move(node.key, moveTo)
    }

    // Nodes the bundle reordered, and the site did not, take the bundle's order
    // among the siblings the bundle carries, in the slots those siblings hold.
    const reorderUnder = new Set<string | null>()
    for (const node of ordered)
      if (planByKey.get(node.key)?.reorder && node.kind === 'document')
        reorderUnder.add(node.parent)
    for (const parent of reorderUnder) {
      const documents = repoFor('document')
      const carried = ordered.filter(
        (node) =>
          node.kind === 'document' && node.parent === parent && !planByKey.get(node.key)?.keepOrder,
      )
      const rows = await documents.nodes.byKeys(carried.map((n) => n.key))
      const slots = rows.map((row) => row.sortOrder).sort((a, b) => a - b)
      const wanted = [...carried].sort((a, b) => a.sortOrder - b.sortOrder)
      await documents.sort(
        parent,
        wanted.flatMap((node, index) => {
          const sortOrder = slots[index]
          return sortOrder === undefined ? [] : [{ key: node.key, sortOrder }]
        }),
      )
    }

    // People before the rules that name them, and after the content their
    // values may refer to.
    const people =
      set.people && check.people
        ? await applyPeople(tx, set.people, check.people.plan, {
            id: runId,
            runs,
            nodeState,
            nodeId: options.nodeId,
          })
        : []

    // The rules a node carries, once every node they name exists.
    const rules = { access: 0, schedules: 0, redirects: 0 }
    const access = new PublicAccessRepository(tx)
    const mediaAccess = new MediaAccessRepository(tx)
    const redirects = new RedirectRepository(tx)
    const nodesHere = repoFor('document').nodes
    for (const node of ordered) {
      if (node.access) {
        const saved = await access.save({
          nodeKey: node.key,
          loginNodeKey: node.access.loginNode,
          errorNodeKey: node.access.errorNode,
          memberGroupNames: node.access.memberGroups,
          memberUserNames: node.access.memberUserNames ?? [],
        })
        if (saved) rules.access += 1
      }
      // A media node's permissions as they were there; its creator is kept as a
      // member key, and is that member wherever one has it.
      if (node.kind === 'media' && node.mediaAccess) {
        const carried = node.mediaAccess
        if (carried.rule) {
          if (await mediaAccess.save({ nodeKey: node.key, ...carried.rule })) rules.access += 1
        } else await mediaAccess.remove(node.key)
        await mediaAccess.setItemAccess(node.key, {
          readPolicy: carried.readPolicy ?? 'inherit',
          writePolicy: carried.writePolicy ?? 'inherit',
        })
        await mediaAccess.setCreator(node.key, carried.creator ?? null)
      }
      if (node.schedule && node.schedule.length > 0 && node.kind === 'document') {
        const byCulture = new Map<
          string | null,
          { publishTime: Date | null; unpublishTime: Date | null }
        >()
        for (const entry of node.schedule) {
          const at = byCulture.get(entry.culture) ?? { publishTime: null, unpublishTime: null }
          if (entry.action === 'publish') at.publishTime = new Date(entry.date)
          else at.unpublishTime = new Date(entry.date)
          byCulture.set(entry.culture, at)
        }
        await repoFor('document').setSchedule(
          node.key,
          [...byCulture].map(([culture, times]) => ({ culture, ...times })),
        )
        rules.schedules += node.schedule.length
      }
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

    // Publishing is last, and parents first: an unpublished ancestor makes a
    // published descendant unreachable, so the repository refuses it.
    const published: string[] = []
    const publishFailures: Array<{ key: string; reason: string }> = []
    if (options.publish) {
      for (const node of ordered) {
        const live = node.variants.filter((v) => v.published)
        if (live.length === 0 || node.kind === 'media') continue
        const cultures = live.map((v) => v.culture).filter((c): c is string => c !== null)
        try {
          await repoFor(node.kind).publish(node.key, cultures.length > 0 ? cultures : null)
          published.push(node.key)
        } catch (error) {
          if (!(error instanceof PublishBlockedError)) throw error
          publishFailures.push({ key: node.key, reason: error.message })
        }
      }
    }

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
        eventId: markers?.head ?? null,
      })
    }
    for (const key of madeFolders)
      await runs.record({
        runId,
        nodeKey: key,
        kind: 'element-folder',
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
    for (const node of ordered) {
      const row = rowsNow.get(node.key)
      if (!row) continue
      const state: AppliedState = {
        values: Object.fromEntries(
          node.values.map((v) => [appliedValueKey(v.property, v.culture, v.segment), v.value]),
        ),
        names: Object.fromEntries(node.variants.map((v) => [v.culture ?? '', v.name])),
        parent: node.parent,
        bundleSortOrder: node.sortOrder,
        sortOrder: planByKey.get(node.key)?.keepOrder
          ? (earlier.get(node.key)?.sortOrder ?? row.sortOrder)
          : row.sortOrder,
      }
      await appliedRecords.record(node.key, runId, state)
    }

    await runs.finish(runId, ordered.length + madeFolders.length + people.length)

    // Other nodes drop their published cache; this one already has.
    await appendCacheInstruction(tx, {
      kind: 'content',
      payload: { bundle: set.manifest.id },
      by: options.nodeId,
    })

    return { runId, check, applied, published, publishFailures, people, rules }
  }
}
