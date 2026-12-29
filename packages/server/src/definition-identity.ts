/**
 * Which type or data type each definition file is, by its key and not by its name or its folder
 * (stories 996, 1026): what tells one that was renamed or moved from one that went and another
 * that came. docs/workspaces.md.
 */
import { dirname, join } from 'node:path/posix'
import { dataTypeKeyFor, type SchemaTypeKind, typeFileKey, typeKeyFor } from '@crombolo/schema'
import type { DefinitionTree } from './definition-tree.ts'

/** Each type and data type of a tree, by what it is, with its file and its alias. */
export type Identities = ReadonlyMap<string, { path: string; alias: string }>

/** The types and data types of a tree. One two files both say they are is left out. */
export function identitiesOf(tree: DefinitionTree): Identities {
  const { set, files } = tree.loaded
  const out = new Map<string, { path: string; alias: string }>()
  const twice = new Set<string>()
  const add = (id: string, alias: string, file: string | undefined) => {
    const path = file && tree.keyOf(file)
    if (!path) return
    if (out.has(id)) twice.add(id)
    out.set(id, { path, alias })
  }
  const kinds: ReadonlyArray<[SchemaTypeKind, readonly { alias: string; key?: string }[]]> = [
    ['document', set.contentTypes],
    ['media', set.mediaTypes ?? []],
    ['member', set.memberTypes ?? []],
  ]
  for (const [kind, types] of kinds)
    for (const { alias, key } of types)
      add(
        `${kind}:${(key ?? typeKeyFor(kind, alias)).toLowerCase()}`,
        alias,
        files.get(typeFileKey(kind, alias)),
      )
  for (const { alias, key } of set.dataTypes)
    add(
      `data-type:${(key ?? dataTypeKeyFor(alias)).toLowerCase()}`,
      alias,
      files.get(`data-type:${alias}`),
    )
  for (const id of twice) out.delete(id)
  return out
}

/** Where a type's template is, beside its definition. */
const templateOf = ({ path, alias }: { path: string; alias: string }) =>
  join(dirname(path), `${alias}.tsx`)

/**
 * Where each definition of `before` is in `after`, where that is another file, its template with
 * it: old path to new.
 */
export function movesBetween(before: Identities, after: Identities): Map<string, string> {
  const moves = new Map<string, string>()
  for (const [id, was] of before) {
    const now = after.get(id)
    if (!now || now.path === was.path) continue
    moves.set(was.path, now.path)
    if (!id.startsWith('data-type:')) moves.set(templateOf(was), templateOf(now))
  }
  return moves
}
