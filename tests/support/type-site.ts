/** A site whose types are made, moved and deleted, and what it keeps of them (stories 1005, 1008). */
import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type ContentTypeKind, ContentTypeRepository } from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './harness.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []

/** Closes the sites a test opened, and deletes their folders. */
export async function closeTypeSites() {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}

export interface TypeSiteKind {
  what: string
  path: string
  store: ContentTypeKind
  dir: string
  more?: Record<string, unknown>
}
export const PAGE: TypeSiteKind = {
  what: 'page',
  path: 'document-type',
  store: 'document',
  dir: 'components/content-types',
}
export const KINDS: readonly TypeSiteKind[] = [
  PAGE,
  { ...PAGE, what: 'element', more: { isElement: true } },
  { what: 'media', path: 'media-type', store: 'media', dir: 'components/media-types' },
  { what: 'member', path: 'member-type', store: 'member', dir: 'schema/member-types' },
]

/** A site whose types are kept in files, with a file called `blocked` where each kind’s folder of that name would go. */
export async function typeSite(
  config: Partial<CromboloConfig> | ((root: string) => Partial<CromboloConfig>) = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'type-refused-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    // A file where a folder would go, so nothing can be written in it.
    'components/content-types/blocked': '',
    'components/media-types/blocked': '',
    'components/data-types/blocked': '',
    'schema/member-types/blocked': '',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable: true,
      workspaces: true,
      ...(typeof config === 'function' ? config(root) : config),
    },
  })
  open.push(h)
  const db = h.server.db
  // An error the handler throws is answered 500, as the served site answers it.
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h
      .call(path.startsWith('/') ? path : `${V1}/${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      .catch((error: unknown) => new Response(String(error), { status: 500 }))
  const make = (
    kind: TypeSiteKind,
    alias: string,
    more: Record<string, unknown> = {},
    space?: string,
  ) => send('POST', kind.path, { alias, name: `A ${kind.what}`, ...kind.more, ...more }, space)
  const files = () => {
    const found: Record<string, string> = {}
    for (const dir of ['schema', 'components'])
      for (const entry of readdirSync(join(root, dir), { recursive: true, withFileTypes: true }))
        if (entry.isFile()) {
          const file = join(entry.parentPath, entry.name)
          found[file.slice(root.length + 1)] = readFileSync(file, 'utf8')
        }
    return found
  }
  const rows = async () =>
    (
      await db.query<Record<string, unknown>>(
        `SELECT 'type' AS kind, ct.alias AS name, ct.workspace_id AS space FROM content_type ct
         UNION ALL SELECT 'data', n.text, NULL FROM data_type d JOIN node n ON n.id = d.node_id
         UNION ALL SELECT 'place', text, parent_id FROM node
         UNION ALL SELECT 'file', path, workspace_id FROM workspace_file
         UNION ALL SELECT 'folder', text, NULL FROM node
           WHERE id NOT IN (SELECT node_id FROM content_type) AND id NOT IN (SELECT node_id FROM data_type)`,
      )
    )
      .map((row) => JSON.stringify(row))
      .sort()
  const kept = async () => ({ files: files(), rows: await rows() })
  const workspace = async () => {
    const response = await send('POST', `${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Draft' })
    expect(response.status, await response.clone().text()).toBe(201)
    const { key } = (await response.json()) as { key: string }
    // Its types are built on its first write, which is not the refused one's doing.
    const first = await make(PAGE, 'earlier', {}, key)
    expect(first.status, await first.clone().text()).toBe(201)
    return key
  }
  const problems = () =>
    loadSchemaDirectory(join(root, 'schema'), { componentsDir: join(root, 'components') }).problems
  /** A type as an earlier release left it: its row, and no file. */
  const left = async (kind: TypeSiteKind, alias: string) => {
    const good = await make(kind, 'pattern')
    expect(good.status, await good.clone().text()).toBe(201)
    const types = new ContentTypeRepository(db, { kind: kind.store })
    const pattern = await types.byAlias('pattern')
    if (!pattern) throw new Error('the type was not made')
    const key = crypto.randomUUID()
    await types.save({ ...pattern, key, alias, name: 'Left' })
    return { key, pattern: pattern.key, types }
  }
  return { h, db, root, send, make, files, kept, workspace, problems, left }
}

export const madeKey = (response: Response) =>
  response.headers.get('umb-generated-resource') as string
