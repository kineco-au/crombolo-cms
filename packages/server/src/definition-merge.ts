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
import { merge as mergeLines } from 'node-diff3'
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

/** Three ways, by line: the merged text, or undefined where the two overlap. */
export function mergeText(base: string, mine: string, theirs: string): string | undefined {
  const merged = mergeLines(mine.split('\n'), base.split('\n'), theirs.split('\n'), {
    excludeFalseConflicts: true,
  })
  return merged.conflict ? undefined : merged.result.join('\n')
}

/** Every comment in a definition's file, each with how often it is there. */
function commentsOf(def: DefinitionFile | undefined): Map<string, number> {
  const found = new Map<number, string>()
  const walk = (node: unknown, comment: boolean) => {
    if (Array.isArray(node)) for (const one of node) walk(one, comment)
    else if (node && typeof node === 'object') {
      if (comment) {
        const { start, text } = node as { start: number; text: string }
        found.set(start, text)
      } else
        for (const [key, value] of Object.entries(node))
          walk(value, key === 'leading' || key === 'inner' || key === 'trailing')
    }
  }
  walk(def?.syntax, false)
  const out = new Map<string, number>()
  for (const text of found.values()) out.set(text, (out.get(text) ?? 0) + 1)
  return out
}

/** Of the comments the three sides leave, how many `def` lacks, and how many it has that they took out. */
function commentsLost(
  [was, mine, theirs]: readonly [DefinitionFile | undefined, DefinitionFile, DefinitionFile],
  def: DefinitionFile,
  /** Two types joined: Main's comments alone are asked for. */
  stands: boolean,
): { lacks: number; extra: number } {
  const [w, m, t, now] = [was, mine, theirs, def].map(commentsOf) as [
    Map<string, number>,
    Map<string, number>,
    Map<string, number>,
    Map<string, number>,
  ]
  let [lacks, extra] = [0, 0]
  for (const text of new Set([...m.keys(), ...t.keys(), ...now.keys()])) {
    const [a, b, c] = [w, m, t].map((side) => side.get(text) ?? 0) as [number, number, number]
    const wanted = stands || b === c ? c : Math.max(0, b + c - a)
    const has = now.get(text) ?? 0
    lacks += Math.max(0, wanted - has)
    extra += Math.max(0, has - wanted)
  }
  return { lacks, extra }
}

/** The call a definition is made with: `pageType`, `blockType`, `composition`. */
const calledAs = (text: string) => /^export const \w+ = (\w+)\(/m.exec(text)?.[1]

/** What a type's model says, however it was read or made. */
const saying = (model: SchemaContentType) =>
  JSON.stringify({ ...model, groups: model.groups ?? [] }, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  )

/**
 * A type written in TypeScript merged as a type (story 505): the three sides read
 * against `tree`, Main's definitions now, merged as a type's model is (story 474), and
 * the result written so that each side's comments stay: by line where the lines say it, else into
 * Main's file or the workspace's in place (story 998). Undefined where a side does not read here,
 * or one made it another kind (story 906), which is left to the line merge.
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
  const lines = base === null ? undefined : mergeText(base, mine, theirs)
  const byLine = lines === undefined ? undefined : readType(tree, key, lines)
  if (byLine && saying(byLine.model) === saying(merged.model)) return { text: byLine.def.source }

  const joined = m.model.key !== t.model.key
  const stands = joined || (!b && options.otherType)
  const places = definitionPlaces(tree.loaded, tree.dirs)
  let best: { text: string; lacks: number; extra: number } | undefined
  for (const { def } of joined ? [t] : [t, m]) {
    const text = patched(def, merged.model, places)
    const read = text === undefined ? undefined : readType(tree, key, text)
    if (text === undefined || !read) continue
    const { lacks, extra } = commentsLost([b?.def, m.def, t.def], read.def, stands)
    if (!best || lacks < best.lacks || (lacks === best.lacks && extra < best.extra))
      best = { text, lacks, extra }
  }
  if (!best || (best.lacks > 0 && options.prefer !== 'theirs')) return { conflict: 'contradiction' }
  return { text: best.text }
}

/** A definition's file made to say `model`; undefined where it can't. */
function patched(
  def: DefinitionFile,
  model: SchemaContentType,
  places: ReturnType<typeof definitionPlaces>,
): string | undefined {
  try {
    return patchDefinition(def, model, places)
  } catch (error) {
    if (error instanceof DefinitionWriteError) return undefined
    throw error
  }
}
