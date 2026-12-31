/** Adapters binding the document repository to the API port and the renderer. */
import type {
  DocumentCollectionItem,
  DocumentPort,
  Principal,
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
  CommerceHandleRepository,
  ContentTypeRepository,
  type Db,
  DictionaryRepository,
  DocumentListingRepository,
  DocumentRepository,
  type DocumentRepositoryOptions,
  type DocumentSortField,
  DomainRepository,
  LanguageRepository,
  latestCheckpoint,
  NOTIFIABLE_ACTIONS,
  type NodeRow,
  NotificationRepository,
  RedirectRepository,
  readUrlOptions,
  SITE_REDIRECTS_FILE,
  stateIn,
  WorkspaceFileRepository,
} from '@crombolo/data/store'
import type {
  MediaSource,
  PublishedCache,
  PublishedContentSource,
  PublishedMediaNode,
  PublishedNode,
} from '@crombolo/render'
import { readKeyedLines } from '../keyed-lines.ts'
import { redirectOf } from '../settings-files.ts'
import { createBinTree } from './bin-tree.ts'
import { workspaceDictionary } from './workspace-dictionary-read.ts'
import { workspaceLanguages } from './workspace-languages-read.ts'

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
      parentKey: parent && repo.sees(parent) ? parent.key : null,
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
  /** Whether the site can send the e-mails a subscription asks for (story 045). */
  notificationsAvailable: boolean | (() => boolean) = true,
): DocumentPort {
  const repo = new DocumentRepository(db, options)
  const bin = createBinTree(
    db,
    (...asked) => repo.trashed(...asked),
    (...asked) => repo.siblings(...asked),
  )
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

  return {
    byKey: (key) => repo.byKey(key),
    forEditor: (item) => repo.forEditor(item),
    propertyAliases: (key) => repo.propertyAliases(key),
    byKeyPublished: (key) => repo.byKeyPublished(key),
    validate: (input, cultures) => repo.validate(input, cultures),

    async treeRoot(paging: SkipTake) {
      const page = await repo.children(null, paging.skip, paging.take)
      return { total: page.total, items: await repo.treeItems(page.items) }
    },
    async treeChildren(parentKey: string, paging: SkipTake) {
      const page = await repo.children(parentKey, paging.skip, paging.take)
      return { total: page.total, items: await repo.treeItems(page.items) }
    },
    treeAncestors: async (descendantKey: string) =>
      repo.treeItems((await repo.nodes.ancestors(descendantKey)).filter((row) => repo.sees(row))),
    async documentItems(keys: readonly string[]) {
      // One read for all of them, answered in the order asked.
      const found = new Map((await repo.nodes.byKeys(keys)).map((row) => [row.key, row]))
      const rows = keys.map((key) => found.get(normaliseUuid(key)))
      return repo.treeItems(
        rows.filter((row): row is NodeRow => row !== undefined && repo.sees(row)),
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
    async recycleBin(parentKey: string | null, paging: SkipTake, person?: Principal) {
      const page = await bin.page(parentKey, paging, person)
      return { total: page.total, items: await repo.treeItems(page.items) }
    },
    originalParent: async (key, person) =>
      (await bin.tells(key, person)) ? repo.originalParent(key) : undefined,
    async recycleBinSiblings(target: string, before: number, after: number, person?: Principal) {
      const window = await bin.siblings(target, before, after, person)
      if (!window) return undefined
      return { ...window, items: await repo.treeItems(window.items) }
    },

    atVersion: (versionId) => repo.atVersion(versionId),

    async domains(key) {
      const node = await repo.nodes.byKey(key)
      if (!node || node.objectType !== repo.objectType) return undefined
      return domains.forNode(node.id)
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

    setPreventCleanup: (versionId, prevent) => repo.setPreventCleanup(versionId, prevent),

    // An unpublished document, or culture, has no URL, which the editor renders as such.
    urls: (key: string) => cache.urls(key),

    async systemUserKey() {
      const rows = await db.q
        .selectFrom('user_account')
        .select('key')
        .orderBy('id')
        .limit(1)
        .execute()
      return rows[0] ? normaliseUuid(String(rows[0].key)) : null
    },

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
  options: DocumentRepositoryOptions & {
    drafts?: boolean
    /** Told of each build's own reads first, to move `nodeState` on where that is due (story 1066). */
    follow?: (reader: Db) => Promise<unknown>
  } = {},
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
        await options.follow?.(reader)
        const state = options.nodeState && (await stateIn(reader, options.nodeState))
        return fn(
          createPublishedContentSource(reader, options),
          checkpoint,
          state && `${state.version}+${state.revision}`,
        )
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
        ...(item.languages ? { languages: item.languages } : {}),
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

/**
 * A workspace's site, which holds each page as last saved there, with those it saved and does not
 * publish and any above them: what an app previewing in the workspace reads (story 827).
 */
export function createWorkspaceDraftSource(
  db: Db,
  options: DocumentRepositoryOptions & { workspace: number },
): PublishedContentSource {
  const site = createPublishedContentSource(db, options)
  return {
    ...site,
    withSnapshot: (fn) =>
      db.readSnapshot(async (reader) => {
        const checkpoint = await latestCheckpoint(reader)
        const { withSnapshot: _, ...within } = createWorkspaceDraftSource(reader, options)
        return fn(within, checkpoint)
      }),
    async loadPublished() {
      const nodes = await site.loadPublished()
      const there = new Set(nodes.map(({ id }) => id))
      const saved = await db.q
        .selectFrom('workspace_document as wd')
        .innerJoin('node as n', 'n.id', 'wd.node_id')
        .select('n.path')
        .where('wd.workspace_id', '=', options.workspace)
        .execute()
      // With those above each, which it has no address without.
      const missing = [
        ...new Set(saved.flatMap(({ path }) => String(path).split(',').map(Number))),
      ].filter((id) => id > 0 && !there.has(id))
      if (missing.length === 0) return nodes
      const drafts = await db.q
        .selectFrom('node as n')
        .select('n.unique_id')
        .where('n.id', 'in', missing)
        .where('n.trashed', '=', db.dialect.boolValue(false) as boolean)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('workspace_pending as wp')
                .select('wp.id')
                .whereRef('wp.node_id', '=', 'n.id')
                .where('wp.workspace_id', '=', options.workspace)
                .where('wp.kind', 'in', ['trash', 'delete']),
            ),
          ),
        )
        .execute()
      for (const row of drafts) {
        const draft = await loadDraftNode(db, String(row.unique_id), options)
        if (draft) nodes.push(draft)
      }
      return nodes.sort((a, b) => a.level - b.level || a.sortOrder - b.sortOrder || a.id - b.id)
    },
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
  // Story 721: in a workspace, a page made there too.
  if (!node || !repo.sees(node)) return undefined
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
