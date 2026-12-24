/**
 * Content already in a site, written out as content files (stories 163, 164,
 * 167), so an existing site can keep its content as files. Pages go to
 * `content/pages/`, Library elements to `content/library/`, and media, files and
 * all, to `content/media/`.
 *
 * Values are written in the shorthand `site apply` reads back — rich text as
 * `{ html }`, pickers and links as paths to what the export carries, blocks as
 * `{ type, key, values }` — and in their editor's stored shape where there is
 * none. A node keeps its key in its file wherever it is not the one its path
 * would derive, so a round trip names the same nodes.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { mediaFileOf, normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  currentSchemaState,
  type Db,
  DocumentRepository,
  NodeRepository,
  type NodeRow,
} from '@crombolo/data'
import {
  builtInDefinitions,
  type ContentFileKind,
  type ContentPlaces,
  printContentFile,
} from '@crombolo/schema'
import type { MediaFileStore } from '../media-files.ts'
import { seedKey } from './keys.ts'
import {
  CONTENT_FILES_DIR,
  KIND_DIRS,
  kindDir,
  LIBRARY_FOLDER_FILE,
  nameFromSegment,
  type SeedKind,
} from './read.ts'
import { schemaLookup, shorthandReader } from './values.ts'

/** A URL segment from a name: `About us` → `about-us`. */
export const segmentOf = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item'

/** A media file or folder name as it can sit on disk: never `.` or `..`. */
const fileName = (name: string) => {
  const safe = name.replace(/[/\\:*?"<>|]+/g, '-').trim()
  return !safe || /^\.+$/.test(safe) ? 'item' : safe
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** What a media item's own properties are, which its file stands for in a seed. */
const FILE_PROPERTIES = new Set([
  'umbracoFile',
  'umbracoWidth',
  'umbracoHeight',
  'umbracoBytes',
  'umbracoExtension',
])

export interface SeedExportOptions {
  /** The pages to export, each with every page below it. */
  pages: readonly NodeRow[]
  /** Every Library element too. */
  library?: boolean
  /** Every media item too, with its file. */
  media?: boolean
  /** Where media files are read from; media is exported without files when absent. */
  files?: MediaFileStore
  /**
   * Where the site keeps each type and form, for the files to import it (story 504);
   * the package's own types only when absent.
   */
  typescript?: ContentPlaces
}

export interface SeedExportResult {
  written: string[]
  /** Those written files whose page or Library item has unpublished edits, left out. */
  leftOut: string[]
}

export async function exportSeed(
  db: Db,
  siteDir: string,
  options: SeedExportOptions,
): Promise<SeedExportResult> {
  const state = await currentSchemaState(db)
  const nodeState = { version: state.version, revision: state.revision }
  const repos = {
    content: new DocumentRepository(db, { nodeState }),
    library: new DocumentRepository(db, { nodeState, kind: 'element' }),
    media: new DocumentRepository(db, { nodeState, kind: 'media' }),
  }
  const nodes = new NodeRepository(db)

  const typeAliases = new Map<string, string>()
  const aliasOf = async (typeKey: string) => {
    const key = normaliseUuid(typeKey)
    if (!typeAliases.has(key)) {
      const rows = await db.q
        .selectFrom('node as n')
        .innerJoin('content_type as ct', 'ct.node_id', 'n.id')
        .select('ct.alias')
        .where('n.unique_id', '=', key)
        .execute()
      typeAliases.set(key, rows[0] ? String(rows[0].alias) : typeKey)
    }
    return typeAliases.get(key) as string
  }
  const lookup = schemaLookup(db)
  const editorsOf = async (typeKey: string, media = false) =>
    new Map(
      [
        ...(await lookup.editorsOf(media ? 'media' : 'document', { key: normaliseUuid(typeKey) })),
      ].map(([alias, p]) => [alias, p.editor]),
    )

  // --------------------------------------------------- every node's place
  type Kind = 'content' | 'library' | 'media'
  type Entry = { kind: Kind; node: NodeRow; path: string; order: number }
  const entries: Entry[] = []
  const pathOf = new Map<string, { kind: Kind; path: string }>()
  const taken = new Set<string>()
  const place = (kind: Kind, node: NodeRow, parent: string | null, order: number, base: string) => {
    const dot = kind === 'media' ? base.lastIndexOf('.') : -1
    let name = base
    for (let n = 2; taken.has(`${kind}/${parent ? `${parent}/` : ''}${name}`); n++)
      name = dot > 0 ? `${base.slice(0, dot)}-${n}${base.slice(dot)}` : `${base}-${n}`
    const path = parent ? `${parent}/${name}` : name
    taken.add(`${kind}/${path}`)
    pathOf.set(normaliseUuid(node.key), { kind, path })
    entries.push({ kind, node, path, order })
    return path
  }
  const walkPages = async (node: NodeRow, parent: string | null, order: number) => {
    const path = place('content', node, parent, order, segmentOf(node.text ?? node.key))
    const children = await nodes.children(node.id, ObjectTypes.Document, 0, Number.MAX_SAFE_INTEGER)
    for (const [index, child] of children.items.entries()) await walkPages(child, path, index)
  }
  for (const [index, root] of options.pages.entries()) await walkPages(root, null, index)

  /** Library folders, which are directories rather than files (story 242). */
  const libraryFolders = new Set<string>()
  if (options.library) {
    const walkLibrary = async (parentId: number, parent: string | null) => {
      const folders = await nodes.children(
        parentId,
        ObjectTypes.ElementContainer,
        0,
        Number.MAX_SAFE_INTEGER,
      )
      for (const [index, folder] of folders.items.entries()) {
        libraryFolders.add(folder.key)
        const path = place('library', folder, parent, index, segmentOf(folder.text ?? folder.key))
        await walkLibrary(folder.id, path)
      }
      const elements = await nodes.children(
        parentId,
        ObjectTypes.Element,
        0,
        Number.MAX_SAFE_INTEGER,
      )
      for (const [index, element] of elements.items.entries())
        place('library', element, parent, index, segmentOf(element.text ?? element.key))
    }
    await walkLibrary(-1, null)
  }

  const mediaFile = new Map<string, string>()
  if (options.media) {
    const walkMedia = async (parentId: number, parent: string | null) => {
      const children = await nodes.children(parentId, ObjectTypes.Media, 0, Number.MAX_SAFE_INTEGER)
      for (const [index, child] of children.items.entries()) {
        const item = await repos.media.byKey(child.key)
        const src = item ? mediaFileOf(item) : null
        if (src) mediaFile.set(child.key, src)
        const base = src
          ? fileName(src.split('/').at(-1) as string)
          : fileName(child.text ?? child.key)
        const path = place('media', child, parent, index, base)
        if (!src) await walkMedia(child.id, path)
      }
    }
    await walkMedia(-1, null)
  }

  const where = (key: string, kind: Kind) => {
    const found = pathOf.get(normaliseUuid(key))
    return found && found.kind === kind ? found.path : undefined
  }

  // -------------------------------------------------- values, as shorthand
  const { shorthand } = shorthandReader(lookup, aliasOf, where)

  // --------------------------------------------------------- the files
  const written: string[] = []
  const leftOut: string[] = []
  const seedRoot = resolve(siteDir, CONTENT_FILES_DIR)
  // `<kind>/<path>` to its file: pages under `content/pages`, and so on.
  const placed = (relative: string) => {
    const [kind, ...rest] = relative.split('/')
    return `${KIND_DIRS[kind as SeedKind] ?? kind}/${rest.join('/')}`
  }
  const under = (relative: string) => {
    const file = resolve(seedRoot, placed(relative))
    if (!file.startsWith(seedRoot + sep))
      throw new Error(`Refusing to write ${relative} outside the content files.`)
    return file
  }
  const write = (relative: string, text: string) => {
    const file = under(relative)
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, text)
    written.push(`${CONTENT_FILES_DIR}/${placed(relative)}`)
  }
  const places = options.typescript ?? { fileOf: () => undefined, builtIns: builtInDefinitions() }
  const writeTs = (relative: string, kind: ContentFileKind, data: Record<string, unknown>) =>
    write(relative, printContentFile(under(relative), kind, data, places))
  /** The values as a TypeScript file holds them: a language's own under its code. */
  const valueData = async (
    values: ReadonlyArray<{
      alias: string
      culture: string | null
      segment: string | null
      value: unknown
    }>,
    editors: ReadonlyMap<string, string>,
  ) => {
    const out: Record<string, unknown> = {}
    for (const v of values) {
      if (v.segment !== null || v.value === null || v.value === undefined) continue
      const value = await shorthand(editors.get(v.alias) ?? '', v.value)
      if (v.culture === null) out[v.alias] = value
      else {
        const own = (out[v.culture] as Record<string, unknown> | undefined) ?? {}
        own[v.alias] = value
        out[v.culture] = own
      }
    }
    return Object.keys(out).length > 0 ? { values: out } : {}
  }

  for (const { kind, node, path, order } of entries) {
    const derived = seedKey(`${kind}/${path}`)
    if (kind === 'library' && libraryFolders.has(node.key)) {
      // A folder is its directory; `.folder.ts` only for what the directory can't say.
      mkdirSync(under(`library/${path}`), { recursive: true })
      const segment = path.split('/').at(-1) as string
      const own = {
        ...(normaliseUuid(node.key) !== derived ? { key: node.key } : {}),
        ...((node.text ?? '') !== nameFromSegment(segment) ? { name: node.text ?? '' } : {}),
      }
      if (Object.keys(own).length > 0)
        writeTs(`library/${path}/${LIBRARY_FOLDER_FILE}`, 'folder', own)
      continue
    }
    const saved = await repos[kind].byKey(node.key)
    // What is live, where any of it is: edits still unpublished stay on the site (story 795).
    const live = kind === 'media' ? undefined : await repos[kind].byKeyLive(node.key)
    const doc = live ?? saved
    if (kind === 'media') {
      const src = mediaFile.get(node.key)
      if (!src) {
        // A folder: its directory says it, unless it has a name or key of its own.
        mkdirSync(under(`media/${path}`), { recursive: true })
        continue
      }
      const stored = options.files ? await options.files.open(src) : undefined
      if (stored) {
        const file = under(`media/${path}`)
        mkdirSync(join(file, '..'), { recursive: true })
        writeFileSync(file, await stored.bytes())
        written.push(`${kindDir('media')}/${path}`)
      }
      // A sidecar only for what the file cannot say.
      const name = doc?.variants[0]?.name
      const file = doc?.values.find((v) => v.alias === 'umbracoFile')?.value
      const own = doc
        ? await valueData(
            doc.values.filter((v) => !FILE_PROPERTIES.has(v.alias)),
            await editorsOf(doc.contentTypeKey, true),
          )
        : {}
      writeTs(`media/${path}.ts`, 'media', {
        ...(normaliseUuid(node.key) !== derived ? { key: node.key } : {}),
        order,
        ...(name && name !== path.split('/').at(-1) ? { name } : {}),
        ...(isRecord(file) && isRecord(file.focalPoint) ? { focalPoint: file.focalPoint } : {}),
        ...own,
      })
      continue
    }

    if (!doc) continue
    const states = saved?.variants ?? []
    const on = states.filter(
      (v) => v.state === 'Published' || v.state === 'PublishedPendingChanges',
    )
    if (states.some((v) => v.state === 'PublishedPendingChanges'))
      leftOut.push(`${CONTENT_FILES_DIR}/${placed(`${kind}/${path}.ts`)}`)
    const invariantName = doc.variants.find((v) => v.culture === null)
    writeTs(`${kind}/${path}.ts`, kind === 'content' ? 'page' : 'element', {
      type: await aliasOf(doc.contentTypeKey),
      ...(normaliseUuid(node.key) !== derived ? { key: node.key } : {}),
      name: invariantName
        ? invariantName.name
        : Object.fromEntries(doc.variants.map((v) => [v.culture as string, v.name])),
      order,
      ...(on.length === 0
        ? { published: false }
        : on.length < states.length
          ? { published: on.map((v) => v.culture as string) }
          : {}),
      ...(await valueData(doc.values, await editorsOf(doc.contentTypeKey))),
    })
  }
  return { written, leftOut }
}
