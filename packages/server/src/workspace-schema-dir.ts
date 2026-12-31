/**
 * Story 392: forms in a workspace (workflows are Main's since story 674). Their routes read and
 * write definitions as files, in `schema/` and, since story 527, `components/`, so in a
 * workspace they are given a folder holding the workspace's copy; what a request changes
 * there becomes the workspace's files, for its merge. In Main, what it changes is
 * recorded as the person's. docs/workspaces.md.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { type Db, WorkspaceFileRepository } from '@crombolo/data'
import { recordEdit } from './adapters/change-recording.ts'
import { WORKSPACE_SCHEMA_PREFIX } from './adapters/schema-files.ts'
import { layEmptyFolders } from './definition-folders.ts'
import {
  componentDefinitionFiles,
  isDefinitionKey,
  isMainOnlyKey,
  openDefinitionTree,
  withMainOnly,
} from './definition-tree.ts'
import { currentWorkspace } from './workspaces.ts'

/** Where a route reads and writes definitions, and whether that is a workspace's. */
export interface SchemaPlace {
  schemaDir: string
  /** Where forms, workflows and types are kept (story 527). */
  componentsDir: string
  writable: boolean
  /** The workspace's copy, not Main's: nothing is synced or published from it. */
  inWorkspace: boolean
}

const filesUnder = (dir: string): Map<string, string> => {
  const out = new Map<string, string>()
  if (!existsSync(dir)) return out
  const walk = (at: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name)
      if (entry.isDirectory()) walk(path)
      else out.set(relative(dir, path).split(sep).join('/'), readFileSync(path, 'utf8'))
    }
  }
  walk(dir)
  return out
}

/** The definitions of a place by key: `schema/…` and the definitions under `components/`. */
const definitionsAt = (place: { schemaDir: string; componentsDir: string }) =>
  new Map([
    ...[...filesUnder(place.schemaDir)].map(
      ([path, text]) => [`${WORKSPACE_SCHEMA_PREFIX}${path}`, text] as const,
    ),
    ...componentDefinitionFiles(place.componentsDir),
  ])

/**
 * Runs `run` against the workspace the request is held in (story 375's scope has
 * already been entered), or against Main's definitions where there is none.
 */
export async function inSchemaPlace(
  db: Db,
  shared: Omit<SchemaPlace, 'inWorkspace'> & { siteDir: string },
  request: Request,
  run: (place: SchemaPlace) => Promise<Response>,
  /** Who asks: a change to Main's files is recorded as theirs (story 392). */
  by?: string,
): Promise<Response> {
  const workspace = currentWorkspace()
  if (!workspace) {
    const place = { ...shared, inWorkspace: false }
    if (request.method === 'GET' || !by || !existsSync(shared.schemaDir)) return run(place)
    const before = definitionsAt(shared)
    const response = await run(place)
    if (!response.ok) return response
    const after = definitionsAt(shared)
    for (const key of new Set([...before.keys(), ...after.keys()]))
      if (before.get(key) !== after.get(key))
        await recordEdit(db, by, key, before.get(key) ?? null, after.get(key) ?? null)
    return response
  }
  // Story 505: beside the workspace's types, so a definition in TypeScript finds what it imports.
  const store = new WorkspaceFileRepository(db)
  const own = withMainOnly(
    await store.files(workspace.id, isDefinitionKey),
    shared.schemaDir,
    shared.componentsDir,
  )
  const tree = openDefinitionTree(own, {
    siteDir: shared.siteDir,
    schemaDir: shared.schemaDir,
    componentsDir: shared.componentsDir,
  })
  try {
    const dirs = { schemaDir: tree.dirs.schemaDir, componentsDir: tree.dirs.componentsDir }
    layEmptyFolders(shared, dirs)
    const before = definitionsAt(dirs)
    const response = await run({ ...dirs, writable: true, inWorkspace: true })
    if (request.method === 'GET' || !response.ok) return response
    const after = definitionsAt(dirs)
    // Member types and workflows are Main's alone (stories 540, 674), laid in only to be read.
    for (const [key, text] of after)
      if (before.get(key) !== text && !isMainOnlyKey(key))
        await store.write(workspace.id, key, text, 'additive')
    for (const key of before.keys())
      if (!after.has(key) && !isMainOnlyKey(key))
        await store.write(workspace.id, key, null, 'breaking')
    return response
  } finally {
    tree.close()
  }
}
