/**
 * A workflow's or a form's Source tab (story 503): the file it is kept in, and a save
 * that must still read and still define it, or nothing is changed.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative } from 'node:path'
import type { Db } from '@crombolo/data'
import { type LoadedSchema, loadSchemaDirectory, type SchemaProblem } from '@crombolo/schema'
import { recordEdit } from './adapters/change-recording.ts'
import { filesInTheWay } from './scheduled-in-main.ts'
import { type DefinitionDirs, NotTaken } from './synced-save.ts'

export interface DefinitionSource {
  path: string
  language: 'typescript'
  content: string
}

export type SourceSave =
  | { ok: true }
  | { ok: false; status: number; message: string; line?: number }

/** The file a definition is kept in, by its key in the loaded set (`form:contactUs`). */
export function definitionSource(
  schemaDir: string,
  loaded: LoadedSchema,
  key: string,
): DefinitionSource | undefined {
  const file = loaded.files.get(key)
  if (!file || !existsSync(file)) return undefined
  return {
    path: relative(dirname(schemaDir), file).replaceAll('\\', '/'),
    language: 'typescript',
    content: readFileSync(file, 'utf8'),
  }
}

/**
 * The file written in a copy of the site's definitions, for `change` to keep: refused unless the
 * set still loads with no new problem, the file still defines `key`, and `check` finds nothing.
 */
export async function saveDefinitionSource(options: {
  key: string
  content: unknown
  check?: (loaded: LoadedSchema) => Promise<string | undefined> | string | undefined
  change: (
    edit: (copy: DefinitionDirs) => Promise<void>,
    kept: (tx: Db) => Promise<unknown>,
  ) => Promise<unknown>
  db: Db
  by?: string
}): Promise<SourceSave> {
  const { content } = options
  if (typeof content !== 'string')
    return { ok: false, status: 400, message: 'Send the file as text.' }
  const load = (dirs: DefinitionDirs) =>
    loadSchemaDirectory(dirs.schemaDir, { componentsDir: dirs.componentsDir })
  const said = (p: SchemaProblem) => `${p.file}|${p.path}|${p.message}`
  const refused = (message: string, line?: number, status: 400 | 404 = 400) =>
    new NotTaken<SourceSave>({ ok: false, status, message, ...(line ? { line } : {}) })
  let [shown, before] = ['', '']
  const edit = async (copy: DefinitionDirs) => {
    const loaded = load(copy)
    const file = loaded.files.get(options.key)
    if (!file || !existsSync(file)) throw refused('There is no such file.', undefined, 404)
    shown = relative(dirname(copy.schemaDir), file).replaceAll('\\', '/')
    before = readFileSync(file, 'utf8')
    if (before === content) return
    const already = new Set(loaded.problems.map(said))
    await filesInTheWay(options.db, [{ path: shown, before, after: content }])
    writeFileSync(file, content)
    const after = load(copy)
    const fresh = after.problems.filter((p) => !already.has(said(p)))
    const problem = fresh.find((p) => p.file === shown) ?? fresh[0]
    if (problem) throw refused(problem.message, problem.line)
    if (after.files.get(options.key) !== file)
      throw refused('This file no longer defines what it did: an alias is changed in the designer.')
    const wrong = await options.check?.(after)
    if (wrong) throw refused(wrong)
  }
  try {
    await options.change(edit, (tx) => recordEdit(tx, options.by, shown, before, content))
    return { ok: true }
  } catch (error) {
    if (error instanceof NotTaken) return error.refusal as SourceSave
    throw error
  }
}
