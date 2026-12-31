/**
 * The Media section: items stored as documents of the media object type (the
 * repository takes a kind), never published. An item's file is the path its
 * `umbracoFile` holds, served from the media root.
 */
import type { MediaPort } from '@crombolo/api-management/domain'
import {
  type ContentTypeAggregate,
  DEFAULT_UPLOAD_SETTINGS,
  IMAGE_CROPPER_EDITOR_ALIAS,
  isNamed,
  mediaCultures,
  mediaFileOf,
  mediaInCulture,
  normaliseUuid,
  ObjectTypes,
  planMediaSave,
  valuesAfter,
} from '@crombolo/core'
import {
  ContentTypeRepository,
  DataTypeRepository,
  type Db,
  DocumentRepository,
  MediaListingRepository,
  type MediaSortField,
  type NodeRow,
  type NodeSchemaState,
  type ValueIntake,
} from '@crombolo/data'
import { createBinTree } from './bin-tree.ts'

/** The folder view's `orderBy`, as the listing sorts; anything else is sort order. */
const COLLECTION_SORTS: Record<string, MediaSortField> = {
  name: 'name',
  createDate: 'createDate',
  updateDate: 'updateDate',
  sortOrder: 'sortOrder',
}

/** The Media section's reads; its writes go through the media operations (story 165). */
export function createMediaPort(
  db: Db,
  options: {
    nodeState?: NodeSchemaState
    nodeId?: string
    valueIntake?: ValueIntake
    /** A workspace's media (story 390). */
    workspace?: number
  } = {},
): MediaPort {
  const { workspace } = options
  const repo = new DocumentRepository(db, { ...options, kind: 'media' })
  const bin = createBinTree(
    db,
    (...asked) => repo.trashed(...asked),
    (...asked) => repo.siblings(...asked),
  )
  const tree = async (rows: readonly NodeRow[]) => repo.treeItems(rows)
  const mediaTypes = new ContentTypeRepository(db, { kind: 'media' })
  const dataTypes = new DataTypeRepository(db)

  /** Every media type with the data type of its `umbracoFile`, compositions included. */
  const mediaTypesWithFile = async () => {
    const all = await mediaTypes.all()
    const byKey = new Map(all.map((t) => [t.key, t]))
    const fileOf = (type: ContentTypeAggregate, seen = new Set<string>()): string | undefined => {
      if (seen.has(type.key)) return undefined
      seen.add(type.key)
      const own = type.properties.find((p) => p.alias === 'umbracoFile')?.dataTypeKey
      if (own) return own
      for (const c of type.compositions) {
        const composed = byKey.get(c.contentTypeKey)
        const found = composed ? fileOf(composed, seen) : undefined
        if (found) return found
      }
      return undefined
    }
    const result = []
    for (const type of all) {
      const dataTypeKey = fileOf(type)
      result.push({ type, file: dataTypeKey ? await dataTypes.byKey(dataTypeKey) : undefined })
    }
    return result
  }
  const allowedExtensions = (values: ReadonlyArray<{ alias: string; value: unknown }>) => {
    const raw = values.find((v) => v.alias === 'fileExtensions')?.value
    if (!Array.isArray(raw)) return []
    return raw
      .map((e) => (typeof e === 'string' ? e : (e as { value?: unknown })?.value))
      .filter((e): e is string => typeof e === 'string')
      .map((e) => e.replace(/^\./, '').toLowerCase())
  }

  return {
    byKey: (key) => repo.byKey(key),
    forEditor: (item) => repo.forEditor(item),
    async validate(input) {
      const before = await repo.byKey(input.key)
      const type = await repo.mediaTypeLanguages(
        before ? { key: input.key } : { typeKey: input.contentTypeKey },
      )
      if (!type) return repo.validate(input, null)
      const saved = planMediaSave(type, input, before)
      // Refused by the save itself, which says why.
      if ('refused' in saved) return []
      const named = new Set(saved.variants.flatMap((v) => (isNamed(v.name) ? [v.culture] : [])))
      return repo.validate(
        { ...input, values: valuesAfter(saved, before) },
        saved.touched.filter((iso) => named.has(iso)),
      )
    },

    originalParent: (key) => repo.originalParent(key),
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

    async treeRoot(paging) {
      const page = await repo.children(null, paging.skip, paging.take)
      return { total: page.total, items: await tree(page.items) }
    },
    async treeChildren(parentKey, paging) {
      const page = await repo.children(parentKey, paging.skip, paging.take)
      return { total: page.total, items: await tree(page.items) }
    },
    treeAncestors: async (key) =>
      tree((await repo.nodes.ancestors(key)).filter((row) => repo.sees(row))),
    async treeSiblings(target, before, after) {
      const window = await repo.siblings(target, before, after)
      if (!window) return undefined
      return { ...window, items: await tree(window.items) }
    },
    async recycleBin(parentKey, paging, person) {
      const page = await bin.page(parentKey, paging, person)
      return { total: page.total, items: await tree(page.items) }
    },
    async recycleBinSiblings(target, before, after, person) {
      const window = await bin.siblings(target, before, after, person)
      if (!window) return undefined
      return { ...window, items: await tree(window.items) }
    },
    async items(keys) {
      const rows = await Promise.all(keys.map((key) => repo.nodes.byKey(key)))
      return tree(rows.filter((row): row is NodeRow => row !== undefined && repo.sees(row)))
    },
    async search(query, options) {
      const page = await repo.search(query, options)
      return { total: page.total, items: await tree(page.items) }
    },

    /**
     * The folder view (story 246): counted, filtered, sorted and paged in the
     * database, so a folder of a million files costs a page, not the folder.
     * Only the page's items are loaded, and their creators in one query.
     */
    async collection(parentKey, options) {
      const listing = new MediaListingRepository(db)
      const parent = parentKey ? await listing.byKey(parentKey, workspace) : { id: -1, path: '-1' }
      if (!parent) return { total: 0, items: [] }
      const filter = options.filter?.trim()
      const page = await listing.children({
        parentId: parent.id,
        parentPath: parent.path,
        names: filter ? [filter] : [],
        language: { culture: options.culture ?? null, missing: 'list' },
        sort: {
          field: COLLECTION_SORTS[options.orderBy ?? ''] ?? 'sortOrder',
          ascending: options.orderDirection !== 'Descending',
        },
        skip: options.skip,
        take: options.take,
        ...(workspace === undefined ? {} : { workspace }),
      })
      const [loaded, creators, rows] = await Promise.all([
        Promise.all(page.keys.map((key) => repo.byKey(key))),
        listing.creators(page.keys),
        repo.nodes.byKeys(page.keys),
      ])
      const counts = await repo.nodes.childCounts(
        rows.map((row) => row.id),
        ObjectTypes.Media,
      )
      const parents = new Set(rows.filter((row) => counts.get(row.id)).map((row) => row.key))
      const items = loaded.flatMap((media) =>
        media
          ? [
              {
                ...media,
                creator: creators.get(media.key) ?? null,
                hasChildren: parents.has(media.key),
              },
            ]
          : [],
      )
      return { total: page.total, items }
    },

    async typesForExtension(raw) {
      const extension = raw.replace(/^\./, '').toLowerCase()
      const results: Array<{ key: string; name: string; icon: string; matched: boolean }> = []
      const catchAll: typeof results = []
      for (const { type, file } of await mediaTypesWithFile()) {
        if (!file) continue
        const allowed = allowedExtensions(file.values)
        const entry = { key: type.key, name: type.name, icon: type.icon }
        if (file.editorAlias === IMAGE_CROPPER_EDITOR_ALIAS) {
          if (DEFAULT_UPLOAD_SETTINGS.imageFileTypes.includes(extension))
            results.push({ ...entry, matched: true })
        } else if (allowed.includes(extension)) results.push({ ...entry, matched: true })
        else if (allowed.length === 0) catchAll.push({ ...entry, matched: false })
      }
      const seen = new Set(results.map((r) => r.key))
      return [...results, ...catchAll.filter((c) => !seen.has(c.key))]
    },

    async folderTypes() {
      const all = await mediaTypesWithFile()
      const folders = all
        .filter(({ type, file }) => !file && type.allowedContentTypes.length > 0)
        .map(({ type }) => type)
      if (!folders.some((t) => t.alias === 'Folder')) {
        const folder = all.find(({ type }) => type.alias === 'Folder')?.type
        if (folder) folders.push(folder)
      }
      return folders.map((t) => ({ key: t.key, name: t.name, icon: t.icon }))
    },

    async urls(keys) {
      const result = []
      for (const key of keys) {
        const media = await repo.byKey(key)
        if (!media) continue
        const { languages } = media
        result.push({
          key: media.key,
          url: mediaFileOf(media),
          ...(languages
            ? {
                byCulture: mediaCultures(languages).flatMap((culture) => {
                  const shown = mediaInCulture({ ...media, name: '' }, culture)
                  const url = shown && mediaFileOf(shown)
                  return url ? [{ culture, url }] : []
                }),
              }
            : {}),
        })
      }
      return result
    },
  }
}
