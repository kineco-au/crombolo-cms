/**
 * Story 1285: definitions taken in beside those that were broken before. Such a type is taken as
 * the database has it, so that what is composed of it holds together, and its file is named.
 */
import {
  DEFINITION_EXTENSION,
  type LoadedSchema,
  type SchemaProblem,
  type SchemaSet,
  typeFileKey,
  validateSchemaSet,
} from '@crombolo/schema'
import { brokenBefore } from './broken-before.ts'
import type { DefinitionTree } from './definition-tree.ts'

/** A problem by the key of the file it is in. */
export type KeyedProblem = SchemaProblem

const KIND_OF_DIR: Record<string, 'document' | 'media' | 'member'> = {
  'content-types': 'document',
  'media-types': 'media',
  'member-types': 'member',
}

/** Where a checked definition is said to be by its alias, the key it was read from. */
function keyIn({ loaded, keyOf }: Pick<DefinitionTree, 'loaded' | 'keyOf'>, said: string): string {
  const [, dir = '', alias = ''] = /^(?:schema|components)\/([^/]+)\/(.+)$/.exec(said) ?? []
  const kind = KIND_OF_DIR[dir]
  const file =
    dir === 'data-types'
      ? loaded.files.get(`data-type:${alias}`)
      : kind && loaded.files.get(typeFileKey(kind, alias))
  return (file && keyOf(file)) || said
}

/** What is wrong with the definitions of a tree, each by its file's key. */
export const keyedProblems = (
  tree: Pick<DefinitionTree, 'loaded' | 'keyOf'>,
  set: SchemaSet = tree.loaded.set,
): KeyedProblem[] =>
  [...tree.loaded.problems, ...validateSchemaSet(set)].map((p) => ({
    ...p,
    file: keyIn(tree, p.file),
  }))

const LISTS = ['contentTypes', 'mediaTypes', 'memberTypes', 'dataTypes'] as const

/** `set` with the definition of this alias as `stored` has it, or without it where it has none. */
function asStored(set: SchemaSet, stored: SchemaSet, alias: string, data: boolean): SchemaSet {
  const out = { ...set }
  for (const list of LISTS) {
    if ((list === 'dataTypes') !== data) continue
    const kept = ((set[list] ?? []) as Array<{ alias: string }>).filter((d) => d.alias !== alias)
    const was = ((stored[list] ?? []) as Array<{ alias: string }>).filter((d) => d.alias === alias)
    Object.assign(out, { [list]: [...kept, ...was] })
  }
  return out
}

export interface Beside {
  /** The definitions to take in, sound where nothing stops them. */
  loaded: LoadedSchema
  /** What the change breaks, or leaves broken in a file it writes. */
  stops: KeyedProblem[]
  /** What was broken before, in the files left out. */
  left: KeyedProblem[]
}

/** `tree` beside what was broken before `written` were; `stored` is what the database has of Main. */
export function besideBroken(
  tree: Pick<DefinitionTree, 'loaded' | 'keyOf'>,
  was: readonly KeyedProblem[],
  written: ReadonlySet<string>,
  stored: SchemaSet,
): Beside {
  const { loaded } = tree
  const split = brokenBefore(keyedProblems(tree), was, written)
  const notATypes = split.before.filter(({ file }) => !file.endsWith(DEFINITION_EXTENSION))
  const stops = [...split.stops, ...notATypes] as KeyedProblem[]
  const left = split.before as KeyedProblem[]
  // No type taken as the database has it mends a file that can't be read, or one made worse.
  const settled = new Set([
    ...loaded.problems.map(({ file }) => keyIn(tree, file)),
    ...left.map(({ file }) => file),
  ])
  if (left.length === 0 || notATypes.length > 0 || stops.some(({ file }) => settled.has(file)))
    return { loaded, stops, left: [] }
  const stopped = new Set(stops.map(({ file }) => file))
  const aliases = new Map(
    [...loaded.files].map(([name, file]) => [tree.keyOf(file), name.slice(name.indexOf(':') + 1)]),
  )
  const aliasOf = (key: string) =>
    aliases.get(key) ?? key.slice(key.lastIndexOf('/') + 1, -DEFINITION_EXTENSION.length)
  const out = new Set<string>()
  let set = loaded.set
  let more = left.map(({ file }) => file)
  while (more.length > 0) {
    for (const key of more) {
      out.add(key)
      set = asStored(set, stored, aliasOf(key), key.includes('/data-types/'))
    }
    const sound: LoadedSchema = { ...loaded, set, problems: [] }
    const now = keyedProblems({ loaded: sound, keyOf: tree.keyOf })
    if (now.length === 0) return { loaded: sound, stops: [], left }
    // One that names what the database has otherwise is taken as it has it too.
    more = now.map(({ file }) => file).filter((key) => key.endsWith(DEFINITION_EXTENSION))
    // What a sound type beside a broken one is told of that one is gone by now: the rest is the change's.
    const own = now.filter(({ file }) => written.has(file) || stopped.has(file) || out.has(file))
    if (own.length > 0) return { loaded, stops: own, left: [] }
    if (more.length < now.length) return { loaded, stops: now, left: [] }
  }
  return { loaded, stops: [], left }
}

/** What an answer says of each file left out. */
export const leftOutWords = (left: readonly KeyedProblem[]): string[] => [
  ...new Set(
    left.map(
      ({ file, message }) => `${file} is broken, so the site keeps the type as it was: ${message}`,
    ),
  ),
]
