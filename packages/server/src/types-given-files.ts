/** Story 1285: Main's types that an earlier release left with no file, and the files they would have. */
import { existsSync } from 'node:fs'
import { relative, sep } from 'node:path'
import type { Db } from '@crombolo/data'
import {
  type DefinitionFileEdit,
  definitionAliasProblem,
  exportSchemaSet,
  loadSchemaDirectory,
  newDefinitionFile,
} from '@crombolo/schema'
import type { CromboloConfig } from './config.ts'
import { filesInStep } from './revert-files.ts'
import { typesInMain, typesWithNoFile } from './unfiled-types.ts'

export interface TypeWithNoFile {
  alias: string
  name: string
  /** Where its file would be, from the site's folder. */
  file: string
}

export interface TypesGivenFiles {
  types: TypeWithNoFile[]
  /** Their files; none where the site's files have changed since, as one may have been deleted. */
  edits: DefinitionFileEdit[]
}

/** Those of a site that keeps its definitions in files, where the files can all be read. */
export async function typesGivenFiles(
  db: Db,
  config: Pick<CromboloConfig, 'siteDir' | 'schemaDir' | 'componentsDir'>,
): Promise<TypesGivenFiles> {
  if (!existsSync(config.schemaDir)) return { types: [], edits: [] }
  const loaded = loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir })
  const inMain = await typesInMain(db)
  const keys = typesWithNoFile(inMain, [loaded.set])
  if (loaded.problems.length > 0 || keys.size === 0) return { types: [], edits: [] }
  const stored = await exportSchemaSet(db, loaded.set.version)
  const lists = {
    document: stored.contentTypes,
    media: stored.mediaTypes ?? [],
    member: stored.memberTypes ?? [],
  }
  const types: TypeWithNoFile[] = []
  const edits: DefinitionFileEdit[] = []
  for (const key of keys) {
    const one = inMain.get(key)
    if (!one || definitionAliasProblem(one.kind, one.type.alias) !== undefined) continue
    const model = lists[one.kind].find(({ alias }) => alias === one.type.alias)
    if (!model) continue
    const edit = newDefinitionFile(loaded, loaded.dirs, { kind: one.kind, model })
    const file = relative(config.siteDir, edit.file).split(sep).join('/')
    types.push({ alias: one.type.alias, name: one.type.name, file })
    edits.push(edit)
  }
  return { types, edits: (await filesInStep(db, config)) ? edits : [] }
}
