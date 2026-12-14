/** Adapters binding the document repository to the API port and the renderer. */
import { basename } from 'node:path'
import type {
  DocumentCollectionItem,
  DocumentPort,
  PortFailure,
  Principal,
  SaveDocument,
  SkipTake,
} from '@crombolo/api-management/domain'
import {
  fileIconFor,
  forEnvironment,
  isFileType,
  normaliseUuid,
  ObjectTypes,
  type Page,
  type TreeItem,
  toPublishedValue,
} from '@crombolo/core'
import {
  appendCacheInstruction,
  CommerceHandleRepository,
  ContentTypeRepository,
  type Db,
  DictionaryRepository,
  DocumentListingRepository,
  DocumentRepository,
  type DocumentRepositoryOptions,
  type DocumentSortField,
  DomainRepository,
  InvalidParentError,
  LanguageRepository,
  latestCheckpoint,
  NOTIFIABLE_ACTIONS,
  type NodeRow,
  NotificationRepository,
  PublishBlockedError,
  RedirectRepository,
  readUrlOptions,
  SITE_REDIRECTS_FILE,
  WorkspaceFileRepository,
  WriteRejectedError,
} from '@crombolo/data'
import type {
  MediaSource,
  PublishedCache,
  PublishedContentSource,
  PublishedMediaNode,
  PublishedNode,
} from '@crombolo/render'
import {
  nodeReferenceFor,
  readDomainsFile,
  replaceNodeDeclarations,
  writeDomains,
} from '../domains.ts'
import { TemporaryFileMissingError } from '../file-intake.ts'
import { readKeyedLines } from '../keyed-lines.ts'
import { NO_REDIRECT_TRACKING, type RedirectTracker } from '../redirects.ts'
import { redirectOf } from '../settings-files.ts'
import { workspaceDictionary } from './workspace-dictionary.ts'
import { workspaceLanguages } from './workspace-languages.ts'

async function toTreeItems(
  repo: DocumentRepository,
  rows: readonly NodeRow[],
): Promise<TreeItem[]> {
  const counts = await repo.nodes.childCounts(
    rows.map((row) => row.id),
    ObjectTypes.Document,
  )
  const items: TreeItem[] = []
  for (const row of rows) {
    const parent = row.parentId > 0 ? await repo.nodes.byId(row.parentId) : undefined
    const aggregate = await repo.load(row)
    items.push({
      key: row.key,
      name: row.text ?? '',
      hasChildren: (counts.get(row.id) ?? 0) > 0,
      parentKey: parent && parent.objectType === ObjectTypes.Document ? parent.key : null,
      icon:
        aggregate && isFileType(aggregate.contentTypeKey)
          ? fileIconFor(row.text ?? '')
          : (aggregate?.contentTypeIcon ?? 'icon-document'),
      isFolder: false,
    })
  }
  return items
}

/** The list view's built-in columns, by the alias the client sends; any other is a property. */
const COLLECTION_SORTS: Record<string, DocumentSortField> = {
  name: 'name',
  createDate: 'createDate',
  updateDate: 'updateDate',
  sortOrder: 'sortOrder',
  creator: 'creator',
  owner: 'creator',
  updater: 'updater',
}

export function createDocumentPort(
  db: Db,
  cache: PublishedCache,
  options: DocumentRepositoryOptions = {},
  /** Without one, a rename or a move records no redirect. */
  tracker: RedirectTracker = NO_REDIRECT_TRACKING,
  /** The site's own directory: where `domains.ts` is, when the site keeps one. */
  siteDir?: string,
  /** Whether the site can send the e-mails a subscription asks for (story 045). */
  notificationsAvailable: boolean | (() => boolean) = true,
): DocumentPort {
  const repo = new DocumentRepository(db, options)
  const domains = new DomainRepository(db)
  const notifications = new NotificationRepository(db)

  /** The signed-in user's row id, which versions record as their author. */
  const userIdOf = async (principal: Principal | undefined): Promise<number | undefined> => {
    if (!principal) return undefined
    const rows = await db.q
      .selectFrom('user_account')
      .select('id')
      .where('key', '=', principal.id)
      .execute()
    return rows[0] ? Number(rows[0].id) : undefined
  }

  /** A node behind the database's schema state may read but not write: 409. */
  const failure = (error: unknown) => {
    if (error instanceof WriteRejectedError)
      return { ok: false as const, reason: error.message, status: 409 }
    if (error instanceof InvalidParentError)
      return { ok: false as const, reason: error.message, status: 400 }
    if (error instanceof PublishBlockedError) return { ok: false as const, reason: error.message }
    if (error instanceof TemporaryFileMissingError)
      return { ok: false as const, reason: error.message, status: 400 }
    throw error
  }

  /** Publishing changes what is reachable, so the cache must be dropped. */
  const invalidate = () => cache.invalidate()

  const validationFailure = (errors: NonNullable<PortFailure['errors']>): PortFailure => ({
    ok: false,
    reason: 'One or more properties did not pass validation',
    status: 400,
    errors,
  })

  return {
    byKey: (key) => repo.byKey(key),
    propertyAliases: (key) => repo.propertyAliases(key),
    propertyTypes: (key) => repo.propertyTypeKeys(key),
    byKeyPublished: (key) => repo.byKeyPublished(key),
    validate: (input, cultures) => repo.validate(input, cultures),

    async createAndPublish(input: SaveDocument, cultures: string[] | null, principal: Principal) {
      try {
        const userId = await userIdOf(principal)
        const result = await repo.createAndPublish({ ...input, userId }, cultures)
        if (!result.ok) return validationFailure(result.errors)
        invalidate()
        return { ok: true as const, key: result.document.key }
      } catch (error) {
        return failure(error)
      }
    },

    async updateAndPublish(
      key: string,
      input: SaveDocument,
      cultures: string[] | null,
      principal: Principal,
    ) {
      try {
        const userId = await userIdOf(principal)
        const before = await tracker.capture(key)
        const result = await repo.updateAndPublish({ ...input, key, userId }, cultures)
        if (!result) return { ok: false as const, reason: 'The document could not be found.' }
        if (!result.ok) return validationFailure(result.errors)
        invalidate()
        await tracker.commit(before)
        return { ok: true as const }
      } catch (error) {
        return failure(error)
      }
    },

    async treeRoot(paging: SkipTake) {
      const page = await repo.children(null, paging.skip, paging.take)
      return { total: page.total, items: await repo.treeItems(page.items) }
    },
    async treeChildren(parentKey: string, paging: SkipTake) {
      const page = await repo.children(parentKey, paging.skip, paging.take)
      return { total: page.total, items: await repo.treeItems(page.items) }
    },
    treeAncestors: async (descendantKey: string) =>
      repo.treeItems(
        (await repo.nodes.ancestors(descendantKey)).filter(
          (row) => row.objectType === ObjectTypes.Document,
        ),
      ),
    async documentItems(keys: readonly string[]) {
      // One read for all of them, answered in the order asked.
      const found = new Map((await repo.nodes.byKeys(keys)).map((row) => [row.key, row]))
      const rows = keys.map((key) => found.get(normaliseUuid(key)))
      return repo.treeItems(
        rows.filter((row): row is NodeRow => row?.objectType === ObjectTypes.Document),
      )
    },
    async treeSiblings(target: string, before: number, after: number) {
      const window = await repo.siblings(target, before, after)
      if (!window) return undefined
      return { ...window, items: await repo.treeItems(window.items) }
    },
    async search(query, options) {
      const page = await repo.search(query, options)
      return { total: page.total, items: await repo.treeItems(page.items) }
    },
    async recycleBin(parentKey: string | null, paging: SkipTake) {
      const page = await repo.trashed(parentKey, paging.skip, paging.take)
      return { total: page.total, items: await repo.treeItems(page.items) }
    },
    originalParent: (key) => repo.originalParent(key),
    async recycleBinSiblings(target: string, before: number, after: number) {
      const window = await repo.siblings(target, before, after)
      if (!window) return undefined
      return { ...window, items: await repo.treeItems(window.items) }
    },

    async create(input: SaveDocument, principal: Principal) {
      try {
        const created = await repo.create({ ...input, userId: await userIdOf(principal) })
        return { ok: true as const, key: created.key }
      } catch (error) {
        return failure(error)
      }
    },

    async update(key: string, input: SaveDocument, principal: Principal) {
      try {
        const updated = await repo.update({ ...input, key, userId: await userIdOf(principal) })
        if (!updated) return { ok: false as const, reason: 'The document could not be found.' }
        invalidate()
        return { ok: true as const }
      } catch (error) {
        return failure(error)
      }
    },

    async publish(key: string, cultures: string[] | null) {
      try {
        const before = await tracker.capture(key)
        const published = await repo.publish(key, cultures)
        if (!published) return { ok: false as const, reason: 'The document could not be found.' }
        invalidate()
        await tracker.commit(before)
        return { ok: true as const }
      } catch (error) {
        return failure(error)
      }
    },

    async unpublish(key: string, cultures: string[] | null) {
      try {
        const result = await repo.unpublish(key, cultures)
        if (!result) return { ok: false as const, reason: 'The document could not be found.' }
        invalidate()
        return { ok: true as const }
      } catch (error) {
        return failure(error)
      }
    },

    async moveToRecycleBin(key: string) {
      const moved = await repo.moveToRecycleBin(key)
      if (moved) invalidate()
      return moved
    },

    async remove(key: string) {
      const removed = await repo.delete(key)
      if (removed) invalidate()
      return removed
    },

    async move(key, targetKey) {
      try {
        const before = await tracker.capture(key)
        const result = await repo.move(key, targetKey)
        if (result === 'notFound')
          return {
            ok: false as const,
            reason: 'The document or target could not be found.',
            status: 404,
          }
        if (result === 'invalid')
          return {
            ok: false as const,
            reason: 'A document cannot be moved below itself or into the recycle bin.',
            status: 400,
          }
        invalidate()
        await tracker.commit(before)
        return { ok: true as const }
      } catch (error) {
        return failure(error)
      }
    },

    async copy(key, targetKey, options, principal) {
      try {
        const copied = await repo.copy(key, targetKey, {
          includeDescendants: options.includeDescendants,
          userId: await userIdOf(principal),
        })
        if (!copied)
          return {
            ok: false as const,
            reason: 'The document or target could not be found.',
            status: 404,
          }
        return { ok: true as const, key: copied }
      } catch (error) {
        return failure(error)
      }
    },

    async sort(parentKey, sorting) {
      try {
        const before = await tracker.captureChildren(parentKey)
        const result = await repo.sort(parentKey, sorting)
        if (result === 'notFound')
          return {
            ok: false as const,
            reason: 'The parent, or one of the items, could not be found under it.',
            status: 404,
          }
        invalidate()
        await tracker.commit(before)
        return { ok: true as const }
      } catch (error) {
        return failure(error)
      }
    },

    async sortChildrenBy(parentKey, field, direction) {
      try {
        const before = await tracker.captureChildren(parentKey)
        const result = await repo.sortChildrenBy(parentKey, field, direction)
        if (result === 'notFound')
          return { ok: false as const, reason: 'The document could not be found.', status: 404 }
        invalidate()
        await tracker.commit(before)
        return { ok: true as const }
      } catch (error) {
        return failure(error)
      }
    },

    async restore(key, targetKey) {
      try {
        const result = await repo.restore(key, targetKey)
        if (result === 'notFound')
          return {
            ok: false as const,
            reason: 'The document is not in the recycle bin.',
            status: 404,
          }
        if (result === 'invalid')
          return {
            ok: false as const,
            reason: 'The restore target does not exist or is in the recycle bin.',
            status: 400,
          }
        invalidate()
        return { ok: true as const }
      } catch (error) {
        return failure(error)
      }
    },

    async emptyRecycleBin() {
      for (const node of await repo.trashedRoots()) await repo.delete(node.key)
      invalidate()
    },

    async publishBranch(key, cultures, includeUnpublished) {
      try {
        const before = await tracker.capture(key)
        const result = await repo.publishBranch(key, cultures, includeUnpublished)
        if (!result)
          return { ok: false as const, reason: 'The document could not be found.', status: 404 }
        invalidate()
        await tracker.commit(before)
        return { ok: true as const, ...result }
      } catch (error) {
        return failure(error)
      }
    },

    atVersion: (versionId) => repo.atVersion(versionId),
    schedule: (key, entries) => repo.setSchedule(key, entries),

    async domains(key) {
      const node = await repo.nodes.byKey(key)
      if (!node || node.objectType !== repo.objectType) return undefined
      return domains.forNode(node.id)
    },
    async setDomains(key, assignment) {
      const node = await repo.nodes.byKey(key)
      if (!node || node.objectType !== repo.objectType) return { status: 'notFound' as const }
      const result = await domains.setForNode(node.id, assignment)
      if (result.status !== 'ok') return result
      await appendCacheInstruction(db, {
        kind: 'content',
        payload: { key: node.key },
        by: options.nodeId,
      })
      invalidate()

      // A site that keeps `domains.ts` keeps it in the file: the next boot
      // converges onto it, so a change saved only here would be undone. Only
      // this page's entries are rewritten, so `${VAR}` in the others survives.
      const declarations = siteDir ? readDomainsFile(siteDir) : undefined
      if (!declarations) return result
      const written = await writeDomains(
        siteDir as string,
        replaceNodeDeclarations(
          declarations.declarations,
          await nodeReferenceFor(db, declarations.declarations, node),
          assignment.domains.map((domain) => ({
            host: domain.domainName,
            culture: domain.isoCode || undefined,
          })),
          assignment.defaultIsoCode ?? undefined,
        ),
      )
      return { status: 'ok' as const, file: basename(written.file) }
    },

    async notifications(key, principal) {
      const node = await repo.nodes.byKey(key)
      const userId = await userIdOf(principal)
      if (!node || node.objectType !== repo.objectType || userId === undefined) return undefined
      const subscribed = new Set(await notifications.subscribed(userId, node.id))
      return NOTIFIABLE_ACTIONS.map((action) => ({
        ...action,
        subscribed: subscribed.has(action.actionId),
      }))
    },
    async setNotifications(key, principal, actionIds) {
      const node = await repo.nodes.byKey(key)
      const userId = await userIdOf(principal)
      if (!node || node.objectType !== repo.objectType || userId === undefined) return 'notFound'
      // Clearing is always allowed; asking for something the site cannot send is not.
      if (
        !(typeof notificationsAvailable === 'function'
          ? notificationsAvailable()
          : notificationsAvailable)
      ) {
        const had = new Set(await notifications.subscribed(userId, node.id))
        if (actionIds.some((id) => !had.has(id))) return 'unavailable'
      }
      await notifications.set(userId, node.id, actionIds)
      return 'saved'
    },

    versions: (key) => repo.versions(key),
    async systemUserKey() {
      const rows = await db.q
        .selectFrom('user_account')
        .select('key')
        .orderBy('id')
        .limit(1)
        .execute()
      return rows[0] ? normaliseUuid(String(rows[0].key)) : null
    },

    async rollback(versionId: string) {
      const result = await repo.rollback(versionId)
      if (result) invalidate()
      return result !== undefined
    },

    setPreventCleanup: (versionId, prevent) => repo.setPreventCleanup(versionId, prevent),

    // An unpublished document, or culture, has no URL, which the editor renders as such.
    urls: (key: string) => cache.urls(key),

    async root(paging: SkipTake): Promise<Page<TreeItem>> {
      const page = await repo.children(null, paging.skip, paging.take)
      return { total: page.total, items: await toTreeItems(repo, page.items) }
    },

    async children(parentKey: string, paging: SkipTake): Promise<Page<TreeItem>> {
      const page = await repo.children(parentKey, paging.skip, paging.take)
      return { total: page.total, items: await toTreeItems(repo, page.items) }
    },

    async ancestors(descendantKey: string): Promise<TreeItem[]> {
      return toTreeItems(repo, await repo.nodes.ancestors(descendantKey))
    },

    async items(keys: readonly string[]): Promise<TreeItem[]> {
      return toTreeItems(repo, await repo.nodes.byKeys(keys))
    },

    /**
     * The list view (story 269): searched, sorted and paged in the database, so
     * a large folder costs a page; then only the page's items are loaded.
     */
    async collection(parentKey, query, excludeKeys = []) {
      const parent = parentKey ? await repo.nodes.byKey(parentKey) : undefined
      if (parentKey && !parent) return { total: 0, items: [] }
      const listing = new DocumentListingRepository(db)
      const filter = query.filter?.trim()
      const page = await listing.children({
        parentId: parent?.id ?? -1,
        names: filter ? [filter] : [],
        // Anything but a built-in column is a property the list view shows (story 276).
        sort: {
          ...(COLLECTION_SORTS[query.orderBy ?? '']
            ? { field: COLLECTION_SORTS[query.orderBy ?? ''] as DocumentSortField }
            : query.orderBy
              ? { property: query.orderBy }
              : { field: 'sortOrder' as const }),
          ascending: query.orderDirection !== 'Descending',
        },
        culture: query.orderCulture ?? null,
        excludeKeys,
        skip: query.skip,
        take: query.take,
      })
      const found = new Map((await repo.nodes.byKeys(page.keys)).map((row) => [row.key, row]))
      const rows = page.keys.flatMap((key) => found.get(key) ?? [])
      const [guarded, people, counts] = await Promise.all([
        repo.protectedKeys(rows),
        listing.people(page.keys),
        repo.nodes.childCounts(
          rows.map((row) => row.id),
          ObjectTypes.Document,
        ),
      ])
      const items: DocumentCollectionItem[] = []
      for (const row of rows) {
        const aggregate = await repo.load(row)
        if (!aggregate) continue
        items.push({
          ...aggregate,
          isProtected: guarded.has(row.key),
          hasChildren: (counts.get(row.id) ?? 0) > 0,
          creator: people.get(row.key)?.creator ?? null,
          updater: people.get(row.key)?.updater ?? null,
        })
      }
      return { total: page.total, items }
    },
  }
}

/**
 * What the published cache is built from. With `drafts`, every page as last
 * saved instead of as published, for previewing in an app (story 053); the
 * rest — media, languages, domains, elements — is the same either way.
 */
export function createPublishedContentSource(
  db: Db,
  options: DocumentRepositoryOptions & { drafts?: boolean } = {},
): PublishedContentSource {
  const repo = new DocumentRepository(db, options)
  return {
    async loadPublished(): Promise<PublishedNode[]> {
      const rows = options.drafts ? await repo.loadDrafts() : await repo.loadPublished()
      return rows.map((row) => ({
        key: row.key,
        id: row.id,
        parentId: row.parentId,
        level: row.level,
        path: row.path,
        sortOrder: row.sortOrder,
        name: row.name,
        contentTypeAlias: row.contentTypeAlias,
        createDate: row.createDate,
        updateDate: row.updateDate,
        cultures: row.cultures,
        names: row.names,
        properties: forEnvironment(row.values, options.environment).map((value) => ({
          alias: value.alias,
          editorAlias: value.editorAlias ?? '',
          culture: value.culture,
          segment: value.segment,
          value: toPublishedValue(value.editorAlias, value.value),
          config: value.config,
        })),
      }))
    },
    async loadLanguages() {
      // Story 392: a workspace's site has the languages it holds.
      const own =
        options.workspace !== undefined
          ? await workspaceLanguages(db, options.workspace)
          : undefined
      if (own)
        return own.map((l) => ({
          isoCode: l.isoCode,
          isDefault: l.isDefault,
          fallbackIsoCode: l.fallbackIsoCode,
        }))
      return (await new LanguageRepository(db).all()).map((l) => ({
        isoCode: l.isoCode,
        isDefault: l.isDefault,
        fallbackIsoCode: l.fallbackIsoCode,
      }))
    },
    // Story 392: a workspace's site reads the dictionary it holds.
    loadDictionary: async () =>
      (options.workspace !== undefined
        ? (await workspaceDictionary(db, options.workspace))?.translations
        : undefined) ?? new DictionaryRepository(db).translations(),
    loadDictionaryOutline: async () =>
      (options.workspace !== undefined
        ? (await workspaceDictionary(db, options.workspace))?.outline
        : undefined) ?? new DictionaryRepository(db).outline(),
    // Story 570: the handles a page beneath a catalogue takes its address from.
    loadProductHandles: () => new CommerceHandleRepository(db).handlesById('product'),
    async loadDomains() {
      return (await new DomainRepository(db).all()).map((row) => ({
        nodeId: row.nodeId,
        domainName: row.domainName,
        isoCode: row.isoCode,
        isWildcard: row.isWildcard,
      }))
    },
    /**
     * Published library elements. `loadPublished` is keyed on the repository's own
     * object type, so the same query that builds the content cache builds this one
     * with `kind: 'element'`.
     */
    async loadElements() {
      const elements = new DocumentRepository(db, { ...options, kind: 'element' })
      const types = new ContentTypeRepository(db)
      const keyOfType = new Map<string, string>()
      const rows = await elements.loadPublished()
      const out = []
      for (const row of rows) {
        if (!keyOfType.has(row.contentTypeAlias))
          keyOfType.set(
            row.contentTypeAlias,
            (await types.byAlias(row.contentTypeAlias))?.key ?? '',
          )
        out.push({
          key: row.key,
          contentTypeKey: keyOfType.get(row.contentTypeAlias) as string,
          contentTypeAlias: row.contentTypeAlias,
          cultures: row.cultures,
          name: row.name,
          names: row.names,
          properties: forEnvironment(row.values, options.environment).map((value) => ({
            alias: value.alias,
            editorAlias: value.editorAlias ?? '',
            culture: value.culture,
            segment: value.segment,
            value: toPublishedValue(value.editorAlias, value.value),
            config: value.config,
          })),
        })
      }
      return out
    },
    loadContentTypeAliases: () => new ContentTypeRepository(db).aliasesByKey(),
    loadSiteSettingsTypes: () => new ContentTypeRepository(db).siteSettingsAliases(),
    loadUrlOptions: () => readUrlOptions(db),

    async loadRedirects() {
      const shared = await new RedirectRepository(db).all()
      // Story 544: a workspace's site has the hand-made redirects it holds.
      const own =
        options.workspace !== undefined
          ? await new WorkspaceFileRepository(db).held(options.workspace, SITE_REDIRECTS_FILE)
          : undefined
      const rows = own
        ? [
            ...shared.filter((row) => row.source !== 'manual'),
            ...[...readKeyedLines(own.text).values()].map((item) => ({
              ...redirectOf(item),
              key: normaliseUuid(item.key),
            })),
          ].sort((a, b) => a.source.localeCompare(b.source) || a.sortOrder - b.sortOrder)
        : shared
      return rows.map((row) => ({
        key: row.key,
        matchKind: row.matchKind,
        pattern: row.pattern,
        rootKey: row.rootKey,
        culture: row.culture,
        targetKind: row.targetKind,
        target: row.target,
        statusCode: row.statusCode,
        sortOrder: row.sortOrder,
        source: row.source,
      }))
    },

    /**
     * Every load in one read snapshot, the checkpoint read first inside it
     * (story 174), so the snapshot holds exactly the changes up to that number.
     */
    withSnapshot: (fn) =>
      db.readSnapshot(async (reader) => {
        const checkpoint = await latestCheckpoint(reader)
        return fn(createPublishedContentSource(reader, options), checkpoint)
      }),
  }
}

/**
 * Where the media cache fills from (story 197): items by key, and by the file
 * address `file_url` indexes, with the values an editor sees now — media has
 * no publish — and its own access settings.
 */
export function createMediaSource(
  db: Db,
  options: Omit<DocumentRepositoryOptions, 'kind'> = {},
): MediaSource {
  const media = new DocumentRepository(db, { ...options, kind: 'media' })
  const shaped = (items: Awaited<ReturnType<DocumentRepository['loadCurrent']>>) =>
    items.map(
      (item): PublishedMediaNode => ({
        key: item.key,
        id: item.id,
        name: item.name,
        mediaTypeAlias: item.contentTypeAlias,
        parentId: item.parentId,
        path: item.path,
        access: item.access,
        sortOrder: item.sortOrder,
        createDate: item.createDate,
        updateDate: item.updateDate,
        properties: item.values.map((value) => ({
          alias: value.alias,
          editorAlias: value.editorAlias ?? '',
          culture: value.culture,
          segment: value.segment,
          value: toPublishedValue(value.editorAlias, value.value),
          config: value.config,
        })),
      }),
    )
  return {
    loadMediaByKeys: async (keys) =>
      keys.length === 0 ? [] : shaped(await media.loadCurrent({ keys })),
    loadMediaByUrls: async (urls) =>
      urls.length === 0 ? [] : shaped(await media.loadCurrent({ urls })),
  }
}

/** A document's current draft in the shape the renderer takes, for preview. */
export async function loadDraftNode(
  db: Db,
  key: string,
  options: DocumentRepositoryOptions = {},
): Promise<PublishedNode | undefined> {
  const repo = new DocumentRepository(db, options)
  const node = await repo.nodes.byKey(key)
  if (!node || node.objectType !== repo.objectType) return undefined
  const draft = await repo.load(node)
  if (!draft) return undefined
  const invariant = draft.variants.find((v) => v.culture === null) ?? draft.variants[0]
  return {
    key: node.key,
    id: node.id,
    parentId: node.parentId,
    level: node.level,
    path: node.path,
    sortOrder: node.sortOrder,
    name: invariant?.name ?? node.text ?? '',
    contentTypeAlias: draft.contentTypeAlias,
    createDate: node.createDate ?? new Date(),
    updateDate: invariant?.updateDate ?? new Date(),
    cultures: draft.variants.flatMap((v) => (v.culture ? [v.culture] : [])),
    names: Object.fromEntries(
      draft.variants.flatMap((v) => (v.culture ? [[v.culture, v.name]] : [])),
    ),
    properties: forEnvironment(draft.values, options.environment).map((value) => ({
      alias: value.alias,
      editorAlias: value.editorAlias ?? '',
      culture: value.culture,
      segment: value.segment,
      value: toPublishedValue(value.editorAlias, value.value),
    })),
  }
}
