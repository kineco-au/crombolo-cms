import type { NodeSchemaState, SchemaStateRow } from '@crombolo/data'
import { hashSchemaSet, type LoadedSchema, storedByEarlier } from './load.ts'

/**
 * Whether files are newer than the database by their version alone, so that they bring other
 * servers nothing new. A save in Main raises its file's version and keeps the hash of the files as
 * they then are beside the state from before (story 1229); one edited by hand differs by its line.
 */
export function newerByVersionAlone(
  loaded: LoadedSchema,
  revision: NodeSchemaState['revision'],
  current: Pick<SchemaStateRow, 'version' | 'revision' | 'hash'>,
): boolean {
  const { set } = loaded
  if (set.version === current.version || revision !== current.revision) return false
  const hash = hashSchemaSet(set)
  return (
    current.hash === hash ||
    storedByEarlier(current.hash, loaded, hash) ||
    current.hash === hashSchemaSet({ ...set, version: current.version })
  )
}
