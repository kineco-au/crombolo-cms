/**
 * A workflow's or a form's Source tab (story 503): the file it is kept in, and a save
 * that must still read and still define it, or the file is put back as it was.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative } from 'node:path'
import type { Db } from '@crombolo/data'
import type { LoadedSchema, SchemaProblem } from '@crombolo/schema'
import { recordEdit } from './adapters/change-recording.ts'
import { filesInTheWay } from './scheduled-in-main.ts'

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
 * Writes the file, and keeps it only when the set still loads with no new problem, the
 * file still defines `key`, `check` finds nothing, and `apply` takes it.
 */
export async function saveDefinitionSource(options: {
  schemaDir: string
  key: string
  content: unknown
  load: () => LoadedSchema
  check?: (loaded: LoadedSchema) => Promise<string | undefined> | string | undefined
  apply: () => Promise<void>
  db: Db
  by?: string
}): Promise<SourceSave> {
  const { content } = options
  if (typeof content !== 'string')
    return { ok: false, status: 400, message: 'Send the file as text.' }
  const loaded = options.load()
  const file = loaded.files.get(options.key)
  if (!file || !existsSync(file))
    return { ok: false, status: 404, message: 'There is no such file.' }
  const shown = relative(dirname(options.schemaDir), file).replaceAll('\\', '/')
  const before = readFileSync(file, 'utf8')
  if (before === content) return { ok: true }
  const said = (p: SchemaProblem) => `${p.file}|${p.path}|${p.message}`
  const already = new Set(loaded.problems.map(said))
  const refused = (message: string, line?: number): SourceSave => {
    writeFileSync(file, before)
    return { ok: false, status: 400, message, ...(line ? { line } : {}) }
  }
  await filesInTheWay(options.db, [{ path: shown, before, after: content }])
  writeFileSync(file, content)
  const after = options.load()
  const fresh = after.problems.filter((p) => !already.has(said(p)))
  const problem = fresh.find((p) => p.file === shown) ?? fresh[0]
  if (problem) return refused(problem.message, problem.line)
  if (after.files.get(options.key) !== file)
    return refused('This file no longer defines what it did: an alias is changed in the designer.')
  const wrong = await options.check?.(after)
  if (wrong) return refused(wrong)
  await options.apply()
  await recordEdit(options.db, options.by, shown, before, content)
  return { ok: true }
}
