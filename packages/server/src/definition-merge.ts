/** A type's file merged as a type, against a tree of Main's definitions (`definition-tree.ts`). */
import {
  builtInDefinitions,
  type DefinitionFile,
  DefinitionWriteError,
  definitionModel,
  definitionPlaces,
  patchDefinition,
  readDefinition,
  type SchemaContentType,
} from '@crombolo/schema'
import { COMPONENTS_PREFIX, type DefinitionTree, definedKindOfKey } from './definition-tree.ts'
import { mergeTypeModels, type TypeFileMerge } from './type-file-merge.ts'

/** A type's file in TypeScript read as the tree's other definitions resolve it. */
function readType(
  tree: DefinitionTree,
  key: string,
  text: string,
): { def: DefinitionFile; model: SchemaContentType } | undefined {
  const kind = definedKindOfKey(key)
  if (!kind || kind === 'data') return undefined
  const file = tree.fileOf(key)
  const folder = key.startsWith(COMPONENTS_PREFIX) ? key.split('/').slice(2, -1).join('/') : ''
  const read = readDefinition(file, key, text, kind, folder ? { folder } : {})
  if (!read.definition) return undefined
  const built = definitionModel(read.definition, {
    byFile: tree.loaded.definitions,
    unread: new Set(),
    builtIns: builtInDefinitions(),
  })
  return built.value ? { def: read.definition, model: built.value as SchemaContentType } : undefined
}

/** The call a definition is made with: `pageType`, `blockType`, `composition`. */
const calledAs = (text: string) => /^export const \w+ = (\w+)\(/m.exec(text)?.[1]

/**
 * A type written in TypeScript merged as a type (story 505): the three sides read
 * against `tree`, Main's definitions now, merged as a type's model is (story 474), and
 * the result written into Main's file in place, so its comments stay. Undefined
 * where a side does not read here, or one made it another kind (story 906), which is left to
 * the line merge.
 */
export function mergeTypeDefinition(
  tree: DefinitionTree,
  key: string,
  base: string | null,
  mine: string,
  theirs: string,
  options: { otherType: boolean; prefer?: 'theirs' },
): TypeFileMerge | undefined {
  const b = base === null ? undefined : readType(tree, key, base)
  const m = readType(tree, key, mine)
  const t = readType(tree, key, theirs)
  if (!m || !t || (base !== null && !b)) return undefined
  if (calledAs(mine) !== calledAs(theirs)) return undefined
  const merged = mergeTypeModels(b?.model, m.model, t.model, options)
  if (!('model' in merged)) return merged
  try {
    const text = patchDefinition(t.def, merged.model, definitionPlaces(tree.loaded, tree.dirs))
    return readType(tree, key, text) ? { text } : { conflict: 'contradiction' }
  } catch (error) {
    if (error instanceof DefinitionWriteError) return { conflict: 'contradiction' }
    throw error
  }
}
