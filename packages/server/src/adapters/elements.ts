/**
 * The Library section: Umbraco 18's Elements.
 *
 * An element is a node facet exactly as a document is — `node` + `content` +
 * `content_version` — so versioning, publishing and the recycle bin are machinery
 * that already exists and the document repository takes `element` as a fifth
 * `kind`. What an element does not have is a URL or a template: it is content
 * something else points at, so there is no route to resolve and no view to pick.
 *
 * Its folders are plain `node` rows with the ElementContainer object type, carried
 * by the generic folder repository, which is why they worked before elements
 * themselves did.
 */

import type { ElementAuthor, ElementPort } from '@crombolo/api-management/domain'
import { branchKeys, type ElementStore, type LibraryStood, publishesNow } from '@crombolo/content'
import {
  type ElementTreeItem,
  IdInUse,
  MENU_ALIAS_PROPERTY,
  normaliseUuid,
  ObjectTypes,
  SYSTEM_CONTENT_TYPE_KEYS,
  SystemNodes,
  safeAlias,
} from '@crombolo/core'
import {
  appendCacheInstruction,
  assertNodeMayWrite,
  BASELINE_NODE_STATE,
  ContentTypeRepository,
  type Db,
  DocumentRepository,
  FolderRepository,
  HOLDS_NONE,
  InvalidParentError,
  NodeRepository,
  type NodeRow,
  type NodeSchemaState,
  PublishBlockedError,
  type RollbackScope,
  type ValueIntake,
  WorkspaceRefusedError,
  WriteRejectedError,
} from '@crombolo/data'
import { TemporaryFileMissingError } from '../file-intake.ts'
import { createFolderPort, createSettingsTree } from './content.ts'

const LIBRARY = [ObjectTypes.ElementContainer, ObjectTypes.Element]

/** The menus, not in the bin, that answer to `alias`, by key. */
async function menuKeysByAlias(db: Db, alias: string): Promise<string[]> {
  const rows = await db.q
    .selectFrom('property_value as pv')
    .innerJoin('property_type as p', 'p.id', 'pv.property_type_id')
    .innerJoin('node as n', 'n.id', 'pv.node_id')
    .innerJoin('content as c', 'c.node_id', 'n.id')
    .innerJoin('node as ct', 'ct.id', 'c.content_type_id')
    .select('n.unique_id')
    .where('p.alias', '=', MENU_ALIAS_PROPERTY)
    .where('pv.is_current', '=', db.dialect.boolValue(true) as boolean)
    .where('n.trashed', '=', db.dialect.boolValue(false) as boolean)
    .where('ct.unique_id', '=', SYSTEM_CONTENT_TYPE_KEYS.Menu)
    .where(
      (eb) => eb.fn('lower', [eb.fn.coalesce('pv.varchar_value', 'pv.text_value')]),
      '=',
      alias.toLowerCase(),
    )
    .execute()
  return [...new Set(rows.map((row) => normaliseUuid(String(row.unique_id))))]
}

/** Every menu's key, a workspace's own among them. */
export async function menuKeys(db: Db): Promise<string[]> {
  const rows = await db.q
    .selectFrom('content as c')
    .innerJoin('node as n', 'n.id', 'c.node_id')
    .innerJoin('node as ct', 'ct.id', 'c.content_type_id')
    .select('n.unique_id')
    .where('ct.unique_id', '=', SYSTEM_CONTENT_TYPE_KEYS.Menu)
    .orderBy('n.id')
    .execute()
  return [...new Set(rows.map((row) => normaliseUuid(String(row.unique_id))))]
}

/**
 * The menu a template's `menu(alias)` names, by the draft's key (story 361);
 * undefined when no menu outside the bin has that alias.
 */
export async function menuByAlias(db: Db, alias: string): Promise<string | undefined> {
  return (await menuKeysByAlias(db, alias))[0]
}

export function createElementPort(
  db: Db,
  options: {
    nodeState?: NodeSchemaState
    nodeId?: string
    /** Who its cache instructions say they are from; the node, unless said otherwise. */
    instructedBy?: string
    valueIntake?: ValueIntake
    /** Told after every change, so pages that resolved an element refresh. */
    onChange?: () => void | Promise<void>
    /** Run first in the transaction of a publish or unpublish (story 962): what it throws undoes it. */
    first?: (tx: Db) => Promise<void>
    /** A workspace's Library (story 390): its changes are announced nowhere else. */
    workspace?: number
  } = {},
): ElementPort &
  Pick<
    ElementStore,
    | 'bringBack'
    | 'madeHere'
    | 'cultureLacking'
    | 'languagesOf'
    | 'valuesAsKept'
    | 'valuesCompared'
    | 'folderHoldsItems'
    | 'mayWrite'
    | 'restoreFolder'
    | 'markers'
    | 'standing'
  > {
  const repo = new DocumentRepository(db, { ...options, kind: 'element' })
  // Story 436: a key the workspace holds its own of answers its own.
  const nodes = new NodeRepository(db, { workspace: options.workspace })
  const types = new ContentTypeRepository(db)
  // One of Main's deleted in a workspace is shown until the publish, as a page is.
  const inWorkspace =
    options.workspace === undefined ? undefined : { id: options.workspace, hidden: [] }
  const folders = new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element)

  const changed = async () => {
    if (options.workspace !== undefined) return
    await appendCacheInstruction(db, {
      kind: 'content',
      payload: { elements: true },
      by: options.instructedBy ?? options.nodeId,
    })
    await options.onChange?.()
  }
  const tree = createSettingsTree(nodes, ObjectTypes.ElementContainer, ObjectTypes.Element, changed)

  const userIdOf = async (author: ElementAuthor): Promise<number | undefined> => {
    if (!author) return undefined
    const rows = await db.q
      .selectFrom('user_account')
      .select('id')
      .where('key', '=', author.id)
      .execute()
    return rows[0] ? Number(rows[0].id) : undefined
  }
  const notFound = (reason = 'The element could not be found.') => ({
    ok: false as const,
    reason,
    status: 404,
  })
  /** Story 1041: what is in the bin with a type that was removed stays there, saying so. */
  const orTypeGone = async <T extends string>(restoring: () => Promise<T>) => {
    try {
      return await restoring()
    } catch (error) {
      if (!(error instanceof WorkspaceRefusedError)) throw error
      return { ok: false as const, reason: error.message, status: 409 }
    }
  }
  const restoreRefused = {
    ok: false as const,
    reason: 'The restore target does not exist or is in the recycle bin.',
    status: 400,
  }
  /** What is in the recycle bin, or in a folder there: folders first, as in the Library. */
  const binned = async (
    parentKey: string | null,
    { skip, take }: { skip: number; take: number },
  ) => {
    const parentId = parentKey ? (await nodes.byKey(parentKey))?.id : SystemNodes.ElementRecycleBin
    return parentId === undefined
      ? { total: 0, items: [] }
      : nodes.childrenOf(parentId, LIBRARY, skip, take, inWorkspace, true)
  }
  const failure = (error: unknown) => {
    if (error instanceof WriteRejectedError)
      return { ok: false as const, reason: error.message, status: 409, passing: true as const }
    if (error instanceof InvalidParentError || error instanceof IdInUse)
      return { ok: false as const, reason: error.message, status: 400 }
    if (error instanceof PublishBlockedError) return { ok: false as const, reason: error.message }
    if (error instanceof TemporaryFileMissingError)
      return { ok: false as const, reason: error.message, status: 400 }
    throw error
  }
  /** An element has no template, whatever a save sends. */
  const saved = <T extends object>(input: T) => ({ ...input, componentKey: null })

  /** Whether another menu, not in the bin, already answers to `alias`. */
  const menuAliasTaken = async (alias: string, key: string | undefined): Promise<boolean> =>
    (await menuKeysByAlias(db, alias)).some((found) => found !== key?.toLowerCase())

  /**
   * A menu's alias, filled from its name when left empty, as Umbraco makes a type's
   * (story 141); refused when another menu has it, since a template could then get
   * either. Anything that is not a menu is saved as sent.
   */
  const withMenuAlias = async <
    T extends {
      contentTypeKey?: string
      values: Array<{
        alias: string
        culture: string | null
        segment: string | null
        value: unknown
      }>
      variants: Array<{ name: string }>
    },
  >(
    input: T,
    key?: string,
  ): Promise<T | { ok: false; reason: string; status: number }> => {
    const typeKey =
      input.contentTypeKey ?? (key ? (await repo.byKey(key))?.contentTypeKey : undefined)
    if (typeKey?.toLowerCase() !== SYSTEM_CONTENT_TYPE_KEYS.Menu) return input
    const given = input.values.find((v) => v.alias === MENU_ALIAS_PROPERTY && v.culture === null)
    const alias =
      (typeof given?.value === 'string' ? given.value.trim() : '') ||
      safeAlias(input.variants[0]?.name ?? '')
    if (!alias) return input
    if (await menuAliasTaken(alias, key))
      return {
        ok: false,
        reason: `Another menu already uses the alias "${alias}". Choose another one.`,
        status: 400,
      }
    return {
      ...input,
      values: [
        ...input.values.filter((v) => !(v.alias === MENU_ALIAS_PROPERTY && v.culture === null)),
        { alias: MENU_ALIAS_PROPERTY, culture: null, segment: null, value: alias },
      ],
    }
  }
  const refused = (value: object): value is { ok: false; reason: string; status: number } =>
    'ok' in value && value.ok === false

  /** Story 456: a draft may hold no blocks Umbraco refuses. */
  const blockRefusal = async (input: Parameters<typeof repo.validate>[0]) => {
    const errors = await repo.validate(input, null, 'blocks')
    return errors.length > 0
      ? {
          ok: false as const,
          reason: 'One or more properties did not pass validation',
          status: 400,
          errors,
        }
      : undefined
  }

  /** Story 903: a person makes nothing new of a deleted type. */
  const deletedType = async (typeKey: string, author: ElementAuthor) => {
    const reason = author ? await types.deletedRefusal(typeKey, options.workspace) : undefined
    return reason ? { ok: false as const, reason, status: 400 } : undefined
  }

  return {
    folders: createFolderPort(folders, tree, changed),

    // The Library tree mixes folders and elements, so these read `node` rows for
    // both object types and shape each accordingly, rather than using the generic
    // settings tree: an element has to carry its type and its variants' publish
    // state, which a folder has none of.
    treeRoot: (paging) => treePage(null, paging),
    treeChildren: (parentKey, paging) => treePage(parentKey, paging),
    async ancestors(descendantKey) {
      const node = await nodes.byKey(descendantKey)
      // One a workspace made is only there.
      if (!node || !(repo.sees(node) || node.objectType === ObjectTypes.ElementContainer)) return []
      const rows = (await nodes.ancestors(descendantKey)).filter(
        (row) => repo.sees(row) || row.objectType === ObjectTypes.ElementContainer,
      )
      return shape(rows)
    },
    async items(keys) {
      const rows = await Promise.all(keys.map((key) => nodes.byKey(key)))
      return shape(
        rows.filter(
          (row): row is NodeRow =>
            (row !== undefined && repo.sees(row)) ||
            row?.objectType === ObjectTypes.ElementContainer,
        ),
      )
    },
    async treeSiblings(target, before, after) {
      const window = await nodes.siblings(
        target,
        [ObjectTypes.ElementContainer, ObjectTypes.Element],
        before,
        after,
      )
      if (!window) return undefined
      return { ...window, items: await shape(window.items) }
    },

    cultureLacking: (cultures) => repo.cultureLacking(cultures),
    languagesOf: (key) => repo.languagesOf(key),
    valuesAsKept: (of, values, cultures) => repo.valuesAsKept(of, values, cultures),
    valuesCompared: (of, values) => repo.valuesCompared(of, values),
    byKey: (key) => repo.byKey(key),
    forEditor: (item) => repo.forEditor(item),
    byKeyPublished: (key) => repo.byKeyPublished(key),
    validate: (input, cultures) => repo.validate(input, cultures),

    async create(sent, author) {
      const deleted = await deletedType(sent.contentTypeKey, author)
      if (deleted) return deleted
      const input = await withMenuAlias(sent)
      if (refused(input)) return input
      const blocked = await blockRefusal(input)
      if (blocked) return blocked
      try {
        const created = await repo.create(saved({ ...input, userId: await userIdOf(author) }))
        await changed()
        return { ok: true as const, key: created.key }
      } catch (error) {
        return failure(error)
      }
    },

    async update(key, sent, author) {
      const input = await withMenuAlias(sent, key)
      if (refused(input)) return input
      const blocked = await blockRefusal({ ...input, key })
      if (blocked) return blocked
      try {
        const updated = await repo.update(saved({ ...input, key, userId: await userIdOf(author) }))
        if (!updated) return notFound()
        await changed()
        return { ok: true as const }
      } catch (error) {
        return failure(error)
      }
    },

    async createAndPublish(sent, cultures, author) {
      const deleted = await deletedType(sent.contentTypeKey, author)
      if (deleted) return deleted
      const input = await withMenuAlias(sent)
      if (refused(input)) return input
      try {
        const result = await repo.createAndPublish(
          saved({ ...input, userId: await userIdOf(author) }),
          cultures,
        )
        if (!result.ok)
          return {
            ok: false as const,
            reason: 'One or more properties did not pass validation',
            status: 400,
            errors: result.errors,
          }
        await changed()
        return { ok: true as const, key: result.document.key }
      } catch (error) {
        return failure(error)
      }
    },

    async updateAndPublish(key, sent, cultures, author) {
      const input = await withMenuAlias(sent, key)
      if (refused(input)) return input
      try {
        const result = await repo.updateAndPublish(
          saved({ ...input, key, userId: await userIdOf(author) }),
          cultures,
        )
        if (!result) return notFound()
        if (!result.ok)
          return {
            ok: false as const,
            reason: 'One or more properties did not pass validation',
            status: 400,
            errors: result.errors,
          }
        await changed()
        return { ok: true as const }
      } catch (error) {
        return failure(error)
      }
    },

    async publish(key, cultures, schedules = []) {
      const now = Date.now()
      const later = (s: { publishTime: Date | null }) =>
        s.publishTime !== null && s.publishTime.getTime() > now
      const immediate = schedules.filter((s) => publishesNow(s, now))
      // Story 793: in a workspace only its times are set: it goes live with it, or by them.
      const scheduledOnly =
        options.workspace !== undefined || (schedules.length > 0 && immediate.length === 0)
      const publishing = immediate.some((s) => s.culture !== null)
        ? immediate.flatMap((s) => (s.culture === null ? [] : [s.culture]))
        : cultures
      try {
        // The schedule and the publish are one change: neither lands without the other.
        const published = await repo.atomically(async (tx, txDb) => {
          await options.first?.(txDb)
          if (schedules.length > 0)
            await tx.setSchedule(
              key,
              schedules.map((s) => ({ ...s, publishTime: later(s) ? s.publishTime : null })),
            )
          if (scheduledOnly) return true
          return tx.publish(key, publishing)
        })
        if (!published) return notFound()
        await changed()
        return { ok: true as const, scheduledOnly }
      } catch (error) {
        return failure(error)
      }
    },

    async bringBack(key, cultures) {
      try {
        const result = await repo.bringBack(key, cultures)
        if (!result) return notFound()
        await changed()
        return { ok: true as const }
      } catch (error) {
        return failure(error)
      }
    },

    async mayWrite() {
      await assertNodeMayWrite(db, options.nodeState ?? BASELINE_NODE_STATE)
    },

    async madeHere(key) {
      return (await repo.workspaceLiveness(key))?.made === true
    },

    async unpublish(key, cultures) {
      try {
        const result = await repo.atomically(async (tx, txDb) => {
          await options.first?.(txDb)
          return tx.unpublish(key, cultures)
        })
        if (!result) return notFound()
        await changed()
        return { ok: true as const }
      } catch (error) {
        return failure(error)
      }
    },

    async copy(key, targetKey, copyOptions, author) {
      try {
        const copied = await repo.copy(key, targetKey, {
          includeDescendants: copyOptions.includeDescendants,
          userId: await userIdOf(author),
          ...(copyOptions.key === undefined ? {} : { key: copyOptions.key }),
        })
        // The repository answers the new key, or undefined when either end is missing.
        if (!copied) return notFound('The element or target could not be found.')
        await changed()
        return { ok: true as const, key: copied }
      } catch (error) {
        return failure(error)
      }
    },

    async move(key, targetKey) {
      const fromBin = (await nodes.byKey(key))?.trashed === true
      const parentKey = await nodes.parentKeyOf(key)
      const result = await orTypeGone(() => repo.move(key, targetKey))
      if (typeof result === 'object') return result
      if (result === 'moved') {
        await changed()
        return { ok: true as const, fromBin, parentKey }
      }
      if (result === 'notFound') return notFound('The element or target could not be found.')
      const target = targetKey ? await nodes.byKey(targetKey) : undefined
      const holdsNone = target && (await repo.whyNotInto(target)) === 'holds-none'
      return {
        ok: false as const,
        reason: holdsNone
          ? (HOLDS_NONE.element as string)
          : 'An element cannot be moved into the recycle bin.',
        status: 400,
      }
    },

    async moveToRecycleBin(key) {
      const moved = await repo.moveToRecycleBin(key)
      if (moved) await changed()
      return moved
    },

    async remove(key) {
      const removed = await repo.delete(key)
      if (removed) await changed()
      return removed
    },

    async restore(key, targetKey) {
      const from = await repo.binnedFrom(key)
      const result = await orTypeGone(() => repo.restore(key, targetKey))
      if (typeof result === 'object') return result
      if (result === 'restored') {
        await changed()
        return { ok: true as const, binnedFrom: from }
      }
      return result === 'notFound'
        ? notFound('The element is not in the recycle bin.')
        : restoreRefused
    },

    async restoreFolder(key, targetKey) {
      const from = await repo.binnedFrom(key)
      const result = await orTypeGone(() => folders.restore(key, targetKey))
      if (typeof result === 'object') return result
      if (result === 'not-found') return notFound('The folder is not in the recycle bin.')
      if (result === 'invalid') return restoreRefused
      await changed()
      return { ok: true as const, binnedFrom: from }
    },

    /** Story 440: answers every item it deleted, read before they went; folders too (story 930). */
    async emptyRecycleBin(only) {
      const some = only && new Set(only.map(normaliseUuid))
      const roots = (await binned(null, { skip: 0, take: Number.MAX_SAFE_INTEGER })).items.filter(
        (node) => !some || some.has(normaliseUuid(node.key)),
      )
      const keys = await branchKeys(db, roots)
      let deleted = false
      for (const node of roots) {
        if (await repo.delete(node.key)) {
          deleted = true
          await changed()
        }
      }
      return deleted ? keys : []
    },

    originalParent: (key, folder) => (folder ? folders : repo).originalParent(key),

    async recycleBin(parentKey, paging) {
      const page = await binned(parentKey, paging)
      return { total: page.total, items: await shape(page.items) }
    },

    async recycleBinSiblings(target, before, after) {
      const window = await nodes.siblings(target, LIBRARY, before, after)
      if (!window) return undefined
      return { ...window, items: await shape(window.items) }
    },

    async search(query, searchOptions) {
      const page = await repo.search(query, searchOptions)
      return { total: page.total, items: await shape(page.items) }
    },

    versions: (key) => repo.versions(key),
    atVersion: (versionId) => repo.atVersion(versionId),
    async rollback(versionId) {
      const result = await repo.rollback(versionId)
      if (result) await changed()
      return result !== undefined
    },
    /** Story 440: the element brought back, by key, for its event. */
    rollbackPlan: (versionId, scope) => repo.rollbackPlan(versionId, scope),
    async rollbackElement(versionId: string, scope?: RollbackScope) {
      const result = await repo.rollback(versionId, scope ? { scope } : {})
      if (result) await changed()
      return result?.key
    },
    setPreventCleanup: (versionId, prevent) => repo.setPreventCleanup(versionId, prevent),

    // The document repository's move refuses anything that is not an element, so a
    // folder moves through its own.
    async moveFolder(key, targetKey) {
      const fromBin = (await nodes.byKey(key))?.trashed === true
      const parentKey = await nodes.parentKeyOf(key)
      const result = await folders.move(key, targetKey)
      if (result === 'not-found') return notFound('The folder could not be found.')
      if (result === 'target-not-found') return notFound('The target folder could not be found.')
      if (result === 'target-in-bin') return restoreRefused
      if (result === 'below-itself')
        return {
          ok: false as const,
          reason: 'A folder cannot be moved below itself.',
          status: 400,
        }
      await changed()
      return { ok: true as const, fromBin, parentKey }
    },

    markers: (key) => repo.eventMarkers(key),

    folderHoldsItems: (key) => folders.holdsItems(key),

    async standing(key) {
      const inMain = (at: NodeRow) =>
        at.objectType === ObjectTypes.ElementContainer || repo.sees(at)
      const node = await nodes.byKey(key)
      if (!node || node.trashed || !inMain(node)) return undefined
      const row = async (at: NodeRow) => {
        const folder = await folders.byKey(at.key)
        if (folder) return { folder }
        const [was, stood] = [await repo.asRemoved(at.key), await repo.eventMarkers(at.key)]
        return was && stood ? { was, stood } : undefined
      }
      const branch = [node, ...(await nodes.below(node, LIBRARY))]
      const out: LibraryStood[] = []
      for (const at of branch) {
        const one = at.trashed || !inMain(at) ? undefined : await row(at)
        if (one) out.push(one)
      }
      return out
    },

    async folderToRecycleBin(key) {
      const node = await nodes.byKey(key)
      if (!node || node.objectType !== ObjectTypes.ElementContainer) return false
      await folders.toRecycleBin(key, SystemNodes.ElementRecycleBin)
      await changed()
      return true
    },

    async folderItems(keys) {
      const rows = await Promise.all(keys.map((key) => nodes.byKey(key)))
      return shape(
        rows.filter((row): row is NodeRow => row?.objectType === ObjectTypes.ElementContainer),
      )
    },
    async systemUserKey() {
      const rows = await db.q
        .selectFrom('user_account')
        .select('key')
        .orderBy('id')
        .limit(1)
        .execute()
      return rows[0] ? normaliseUuid(String(rows[0].key)) : null
    },
  }

  /** The folders and elements above a row, root first: where it sits for a Library folder (story 635). */
  async function libraryAncestors(row: NodeRow): Promise<string[]> {
    const ids = row.path
      .split(',')
      .map(Number)
      .filter((id) => id > 0 && id !== row.id)
    const byId = new Map((await nodes.byIds(ids)).map((above) => [above.id, above]))
    return ids.flatMap((id) => {
      const above = byId.get(id)
      return above && (above.objectType === ObjectTypes.ElementContainer || repo.sees(above))
        ? [above.key]
        : []
    })
  }

  /** Elements and folders as tree rows; a folder reports no type and no content. */
  async function shape(rows: readonly NodeRow[]): Promise<ElementTreeItem[]> {
    const items: ElementTreeItem[] = []
    for (const row of rows) {
      const ancestorKeys = await libraryAncestors(row)
      const isFolder = row.objectType === ObjectTypes.ElementContainer
      const parent = row.parentId > 0 ? await nodes.byId(row.parentId) : undefined
      const parentKey =
        parent && parent.objectType !== ObjectTypes.ElementRecycleBin ? parent.key : null
      if (isFolder) {
        const inside = await nodes.childrenOf(
          row.id,
          [ObjectTypes.ElementContainer, ObjectTypes.Element],
          0,
          1,
          inWorkspace,
          row.trashed,
        )
        items.push({
          key: row.key,
          name: row.text ?? '',
          hasChildren: inside.total > 0,
          parentKey,
          contentTypeKey: '',
          icon: 'icon-folder',
          isTrashed: row.trashed,
          createDate: row.createDate ?? new Date(),
          ancestorKeys,
          variants: [{ culture: null, name: row.text ?? '', state: 'NotCreated' }],
          isFolder: true,
        })
        continue
      }
      const [item] = await repo.treeItems([row])
      if (item) items.push({ ...item, parentKey, ancestorKeys, isFolder: false })
    }
    return items
  }

  async function treePage(
    parentKey: string | null,
    paging: { skip: number; take: number; foldersOnly?: boolean },
  ) {
    const parentId = parentKey ? (await nodes.byKey(parentKey))?.id : SystemNodes.Root
    if (parentId === undefined) return { total: 0, items: [] }
    const types = paging.foldersOnly
      ? [ObjectTypes.ElementContainer]
      : [ObjectTypes.ElementContainer, ObjectTypes.Element]
    const result = await nodes.childrenOf(parentId, types, paging.skip, paging.take, inWorkspace)
    return { total: result.total, items: await shape(result.items) }
  }
}
