/** The member types' sensitive fields, asked of before their files are written (story 854). */
import { type Db, keepsSensitiveFields } from '@crombolo/data'
import { syncSchema } from '@crombolo/schema'
import {
  componentDefinitionFiles,
  type DefinitionLayout,
  openDefinitionTree,
  SCHEMA_PREFIX,
} from './definition-tree.ts'
import type { FileWrite } from './scheduled-in-main.ts'
import { schemaFilesIn } from './schema-transfer.ts'

/** Throws where these files change or drop a sensitive field for someone who may not. */
export async function sensitiveFieldsAsked(
  db: Db,
  layout: DefinitionLayout,
  writes: readonly FileWrite[],
): Promise<void> {
  if (!keepsSensitiveFields()) return
  const changing = writes.filter((w) => w.path.startsWith(SCHEMA_PREFIX) && w.before !== w.after)
  if (changing.length === 0) return
  const definitions = componentDefinitionFiles(layout.componentsDir)
  for (const [path, text] of schemaFilesIn(layout.schemaDir))
    definitions.set(`${SCHEMA_PREFIX}${path}`, text)
  for (const { path, after } of changing)
    if (after === null) definitions.delete(path)
    else definitions.set(path, after)
  const tree = openDefinitionTree(definitions, layout)
  try {
    const { sensitive } = await syncSchema(
      db,
      tree.loaded,
      { nodeId: 'asked', version: tree.loaded.set.version, revision: 'asked' },
      {
        mode: 'development',
        groupsManaged: true,
        forceRetireTypes: true,
        takeFiles: true,
        dryRun: true,
      },
    )
    if (sensitive) throw sensitive
  } finally {
    tree.close()
  }
}
