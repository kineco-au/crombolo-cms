/**
 * What a workspace holds, item by item, for the back office's trees to mark: each page,
 * media item, Library item, type, template, file and dictionary item it made, changed,
 * moved or deleted, by the name a tree knows it by, and the items and folders above them. Everything
 * else is as Main has it. docs/workspaces.md.
 */
import { normaliseUuid, typeTemplateKey } from '@crombolo/core'
import {
  ContentTypeRepository,
  type Db,
  keptText,
  textIfKept,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { CONTENT_TYPES_DIR } from '@crombolo/schema'
import { WORKSPACE_SCHEMA_PREFIX } from './adapters/schema-files.ts'
import { readDictionaryLines, WORKSPACE_DICTIONARY } from './adapters/workspace-dictionary.ts'
import { isWorkflowKey } from './definition-tree.ts'

/** A file's path as the workspace's routes show it: a definition by its place in the schema folder. */
export const shownPath = (key: string) =>
  key.startsWith(WORKSPACE_SCHEMA_PREFIX) ? key.slice(WORKSPACE_SCHEMA_PREFIX.length) : key

export type WorkspaceMark = 'changed' | 'new' | 'moved' | 'deleted'

export interface WorkspaceMarks {
  /** By an item's key, or a file's path as its tree names it (`/site.css`) and as the workspace keeps it. */
  items: Record<string, WorkspaceMark>
  /** The keys of items that hold a marked one below them, and are not marked themselves. */
  below: string[]
  /**
   * Story 677: what "Undo change" puts back for a marked item, by the same name: a page by
   * its key, a file by its path as the workspace shows it, with the name it is asked by.
   */
  undo: Record<string, { page: string; name: string } | { path: string; name: string }>
  /**
   * Story 679: the marked items Main has changed since the workspace's copy of them began,
   * by the same names, "Changed in Main".
   */
  main: string[]
  /** Story 679: whether the workspace is read only, so *Update from Main* is not offered. */
  readOnly: boolean
}

/** What says most of an item that is marked twice: gone, then new, then moved. */
const WEIGHT: Record<WorkspaceMark, number> = { changed: 0, moved: 1, new: 2, deleted: 3 }

const OF_CHANGE: Record<string, WorkspaceMark | undefined> = {
  changed: 'changed',
  made: 'new',
  move: 'moved',
  sort: 'moved',
  trash: 'deleted',
  delete: 'deleted',
}

const KEY_IN_FILE = /^key\s*=\s*"([0-9a-fA-F-]{36})"/m
const ALIAS_IN_FILE = /^alias\s*=\s*"([^"]+)"/m

/** Forms are also known by their alias, where their file holds no key. */
const BY_ALIAS: Record<string, string> = {
  'components/forms/': 'form',
}

/** The areas of files a tree lists by path: each file is named from its area's folder. */
const FILE_TREES = ['components/', 'stylesheets/', 'scripts/']

/**
 * Story 720: whether an item is marked, by the name its tree knows it by: its key, or a file's
 * path as a tree names it (`%2Fsite%dot%css` is `/site.css`). Pure.
 */
export function markedIn(items: Readonly<Record<string, WorkspaceMark>>, unique: string): boolean {
  if (!unique) return false
  let id = unique.replaceAll('%dot%', '.')
  try {
    id = decodeURIComponent(id)
  } catch {}
  return items[id] !== undefined || items[id.toLowerCase()] !== undefined
}

/** A file as a person knows it: the name its text gives, else its own name. Pure. */
export function fileName(text: string | null, key: string): string {
  const named = /^\s*name\s*[:=]\s*['"]([^'"\n]+)['"]/m.exec(text ?? '')?.[1]
  return named ?? key.split('/').at(-1) ?? key
}

export async function workspaceMarks(
  db: Db,
  workspaceId: number,
  /** Story 679: the files Main changed since, by key, and whether it is read only. */
  also: { behindFiles?: ReadonlySet<string>; readOnly?: boolean } = {},
): Promise<WorkspaceMarks> {
  const items = new Map<string, WorkspaceMark>()
  const undo = new Map<string, WorkspaceMarks['undo'][string]>()
  const main = new Set<string>()
  const behindPages = await new WorkspaceRepository(db).pagesBehindMain(workspaceId)
  const mark = (id: string, as: WorkspaceMark) => {
    const had = items.get(id)
    if (!had || WEIGHT[as] > WEIGHT[had]) items.set(id, as)
  }

  // Pages, media and Library items: what it saved of them, and what waits for its merge.
  for (const change of await new WorkspaceRepository(db).changes(workspaceId)) {
    const as = OF_CHANGE[change.kind]
    if (as && !change.key.startsWith('gone:')) {
      mark(change.key, as)
      undo.set(change.key, { page: change.key, name: change.name })
      if (behindPages.has(change.key)) main.add(change.key)
    }
  }
  const made = await db.q
    .selectFrom('node')
    .select('unique_id')
    .where('workspace_id', '=', workspaceId)
    .execute()
  for (const row of made) mark(normaliseUuid(String(row.unique_id)), 'new')

  // The items above them, so a change is found without opening every branch.
  const nodes = [...items.keys()]
  const below = new Set<string>()
  if (nodes.length > 0) {
    const paths = await db.q
      .selectFrom('node')
      .select('path')
      .where('unique_id', 'in', nodes)
      .execute()
    const above = [
      ...new Set(
        paths.flatMap((row) =>
          String(row.path)
            .split(',')
            .slice(0, -1)
            .map(Number)
            .filter((id) => id > 0),
        ),
      ),
    ]
    if (above.length > 0)
      for (const row of await db.q
        .selectFrom('node')
        .select('unique_id')
        .where('id', 'in', above)
        .execute()) {
        const key = normaliseUuid(String(row.unique_id))
        if (!items.has(key)) below.add(key)
      }
  }

  // Types, templates and files: its copy of each against the one it began from.
  // Story 498: a page type's template is the file of its name, marked by its type's template key.
  const folders = new Set<string>()
  const typeKeys = new Map(
    [...(await new ContentTypeRepository(db).aliasesByKey())].map(([key, alias]) => [alias, key]),
  )
  for (const file of await new WorkspaceFileRepository(db).changes(workspaceId)) {
    // Story 674: workflows are set in Main; a copy from before is not marked.
    if (isWorkflowKey(file.path)) continue
    if (file.path === WORKSPACE_DICTIONARY && !file.lost) {
      const before = new Map(readDictionaryLines(file.base ?? '').map((i) => [i.key, i]))
      const after = new Map(readDictionaryLines(file.now ?? '').map((i) => [i.key, i]))
      for (const [key, item] of after)
        if (!before.has(key)) mark(normaliseUuid(key), 'new')
        else if (JSON.stringify(before.get(key)) !== JSON.stringify(item))
          mark(normaliseUuid(key), 'changed')
      for (const key of before.keys()) if (!after.has(key)) mark(normaliseUuid(key), 'deleted')
      continue
    }
    const as: WorkspaceMark =
      textIfKept(file, 'base') === null
        ? 'new'
        : textIfKept(file, 'now') === null
          ? 'deleted'
          : 'changed'
    const text = keptText(file)
    const target = { path: shownPath(file.path), name: fileName(text, file.path) }
    const behind = also.behindFiles?.has(file.path) === true
    const marked = (id: string) => {
      mark(id, as)
      undo.set(id, target)
      if (behind) main.add(id)
    }
    marked(file.path)
    const key = KEY_IN_FILE.exec(text ?? '')?.[1]
    if (key) marked(normaliseUuid(key))
    const named = Object.entries(BY_ALIAS).find(([prefix]) => file.path.startsWith(prefix))
    const alias = named ? ALIAS_IN_FILE.exec(text ?? '')?.[1] : undefined
    if (named && alias) marked(`${named[1]}:${alias}`)
    const area = FILE_TREES.find((prefix) => file.path.startsWith(prefix))
    if (!area) continue
    const within = file.path.slice(area.length)
    marked(`/${within}`)
    const parts = within.split('/').slice(0, -1)
    for (let i = 1; i <= parts.length; i++)
      folders.add(`/${parts.slice(0, i).join('/')}`.toLowerCase())
    if (area === 'components/') {
      const type = within.startsWith(`${CONTENT_TYPES_DIR}/`)
        ? typeKeys.get(
            within
              .replace(/\.tsx$/, '')
              .split('/')
              .at(-1) ?? '',
          )
        : undefined
      if (type) marked(typeTemplateKey(type))
    }
  }

  // Story 722: a file tree's folders that hold a marked file, by their path as the tree names them.
  for (const folder of folders) if (!items.has(folder)) below.add(folder)

  return {
    items: Object.fromEntries(items),
    below: [...below],
    undo: Object.fromEntries(undo),
    main: [...main],
    readOnly: also.readOnly === true,
  }
}
