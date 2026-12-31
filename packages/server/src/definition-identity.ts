/**
 * Which type or data type each definition file is, by its key and not by its name or its folder
 * (stories 996, 1026): what tells one that was renamed or moved from one that went and another
 * that came. docs/workspaces.md, "A type is known by its key".
 */
import { basename, dirname, join } from 'node:path/posix'
import {
  builtInDefinitions,
  type DefinitionFile,
  dataTypeKeyFor,
  definitionFileKey,
  definitionModel,
  definitionPlaces,
  followDefinition,
  patchDefinition,
  readDefinition,
  type SchemaTypeKind,
  typeFileKey,
  typeKeyFor,
} from '@crombolo/schema'
import { type DefinitionTree, definedKindOfKey, isDefinitionKey } from './definition-tree.ts'
import { followMoves, importsIn } from './file-moves.ts'
import { followTypeRename } from './type-template-rename.ts'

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

/** The key a definition's file has to say: none where its alias gives the same. */
function keySaid(id: string, alias: string): string | undefined {
  const [kind, key] = [id.slice(0, id.lastIndexOf(':')), id.slice(id.lastIndexOf(':') + 1)]
  const given =
    kind === 'data-type' ? dataTypeKeyFor(alias) : typeKeyFor(kind as SchemaTypeKind, alias)
  return given.toLowerCase() === key ? undefined : key
}

/** Where a type's template is, beside its definition. */
const templateOf = ({ path, alias }: { path: string; alias: string }) =>
  join(dirname(path), `${alias}.tsx`)

/** Where a file goes, and what its type is called there. */
export interface Place {
  path: string
  was: string
  alias: string
  /** The type it is; none for a file that only goes along with one. */
  id?: string
}
export type Moves = ReadonlyMap<string, Place>

/** Each definition of `before` that has another file in `after`, its template with it, by its old path. */
export function placesBetween(before: Identities, after: Identities): Map<string, Place> {
  const moves = new Map<string, Place>()
  for (const [id, was] of before) {
    const now = after.get(id)
    if (!now || now.path === was.path) continue
    const names = { was: was.alias, alias: now.alias }
    moves.set(was.path, { path: now.path, ...names, id })
    if (!id.startsWith('data-type:'))
      moves.set(templateOf(was), { path: templateOf(now), ...names })
  }
  return moves
}

/** Where each definition of `before` is in `after`, where that is another file: old path to new. */
export const movesBetween = (before: Identities, after: Identities): Map<string, string> =>
  new Map([...placesBetween(before, after)].map(([from, { path }]) => [from, path]))

/** What a change to a definition's file is told from. */
export interface Came {
  /** The file its definition had; null where it is new, under a name another left. */
  from: string | null
  /** Whether the definition the file had is in no file now, another having taken its name. */
  replaced: boolean
}

/** What each file of `after` is told from: a definition is followed by its key, not its name. Pure. */
export function cameFrom(before: Identities, after: Identities): (path: string) => Came {
  const ids = (of: Identities) => new Map([...of].map(([id, { path }]) => [path, id]))
  const [was, now] = [ids(before), ids(after)]
  return (path) => {
    const had = was.get(path)
    const earlier = before.get(now.get(path) ?? '')?.path
    if (earlier !== undefined && earlier !== path)
      return { from: earlier, replaced: had !== undefined && !after.has(had) }
    const left = earlier === undefined && now.has(path) && had !== undefined && after.has(had)
    return { from: left ? null : path, replaced: false }
  }
}

/** The same moves, back. */
export const back = (moves: Moves): Map<string, Place> =>
  new Map(
    [...moves].map(([from, { path, was, alias, id }]) => [
      path,
      { path: from, was: alias, alias: was, ...(id ? { id } : {}) },
    ]),
  )

/** A definition's file under another alias, keeping its key. */
function withName(tree: DefinitionTree, def: DefinitionFile, { alias, id = '' }: Place) {
  const model = definitionModel(def, {
    byFile: tree.loaded.definitions,
    unread: new Set(),
    builtIns: builtInDefinitions(),
  }).value
  if (!model) return undefined
  const kind = id.slice(0, id.lastIndexOf(':'))
  const own = definitionFileKey(kind === 'data-type' ? 'data' : (kind as SchemaTypeKind), alias)
  const places = definitionPlaces(tree.loaded, tree.dirs, new Map([[own, def.file]]))
  const { key: _, ...rest } = model
  const key = keySaid(id, alias)
  return patchDefinition(def, { ...rest, alias, ...(key ? { key } : {}) } as typeof model, places)
}

const rooted = (path: string) => `/${path}`

/**
 * Writes a file of a tree as it is once `moves` are made: under its type's new name, and with
 * what it imports named where it now is.
 */
export function follower(
  tree: DefinitionTree,
  moves: Moves,
): (path: string, text: string) => string {
  if (moves.size === 0) return (_, text) => text
  // Renamed where they stand first, then moved.
  const stands = (from: string, { path, was, alias }: Place) =>
    was === alias ? from : join(dirname(from), basename(path))
  const renamed = [...moves].filter(([, { was, alias }]) => was !== alias)
  const inPlace = new Map(renamed.map(([from, to]) => [rooted(from), rooted(stands(from, to))]))
  const moved = new Map([...moves].map(([from, to]) => [rooted(stands(from, to)), rooted(to.path)]))
  const read = (path: string, text: string): DefinitionFile | undefined => {
    const kind = definedKindOfKey(path)
    return kind ? readDefinition(tree.fileOf(path), path, text, kind).definition : undefined
  }
  const nameOwn = (path: string, text: string, to: Place) => {
    if (!to.id) return followTypeRename(text, to.was, to.alias)
    const def = read(path, text)
    if (!def) return text
    try {
      return withName(tree, def, to) ?? text
    } catch {
      return text
    }
  }
  return (path, text) => {
    const own = moves.get(path)
    let next = own && own.was !== own.alias ? nameOwn(path, text, own) : text
    for (const [from, to] of renamed) {
      if (from === path || !to.id || !next.includes(to.was)) continue
      const def = read(path, next)
      if (!def) break
      next =
        followDefinition(
          def,
          { file: tree.fileOf(from), alias: to.was },
          { file: tree.fileOf(stands(from, to)), alias: to.alias },
        ) ?? next
    }
    const at = own ? stands(path, own) : path
    return followMoves(followMoves(next, rooted(path), inPlace), rooted(at), moved)
  }
}

/** The definition files a text imports, by key. */
export const definitionsImported = (path: string, text: string): string[] =>
  importsIn(text, rooted(path))
    .map((file) => file.slice(1))
    .filter((key) => isDefinitionKey(key) && definedKindOfKey(key) !== undefined)

/** One file of a workspace: as it began and as it is, null where it is not there. */
export interface HeldFile {
  path: string
  base: string | null
  now: string | null
  class: string | null
}

export const isChanged = ({ base, now }: HeldFile): boolean => base !== now

/** The folder of a kind a file is in, and its name: what two files of one name in two folders share. */
const nameIn = (path: string) => `${path.split('/').slice(0, 2).join('/')}/${basename(path)}`

/** Whether Main may have moved a type the workspace has: one it began from is not where it was. */
export function mayHaveMoved(
  held: Iterable<{ path: string; base: unknown }>,
  mainHas: (path: string) => boolean,
): boolean {
  for (const { path, base } of held)
    if (base !== null && definedKindOfKey(path) && !mainHas(path)) return true
  return false
}

/**
 * A workspace's files with each type where Main now has it: as it began, so that what the
 * workspace changed is held against the same type, and as it is, unless the workspace itself
 * moved or renamed it. Undefined where Main has moved none.
 */
export function whereMainHas(
  held: readonly HeldFile[],
  main: DefinitionTree,
  open: (files: ReadonlyMap<string, string>) => DefinitionTree,
  mainPaths: ReadonlySet<string>,
): { files: HeldFile[]; moved: Map<string, string> } | undefined {
  // One staged from a site that has it elsewhere stands beside this site's own, unchanged.
  const names = new Set(
    held
      .filter((f) => isChanged(f) && f.base !== null && definedKindOfKey(f.path))
      .filter((f) => !mainPaths.has(f.path))
      .map((f) => nameIn(f.path)),
  )
  const beside = held.filter((f) => !isChanged(f) && names.has(nameIn(f.path)))
  const own = held.filter((f) => !beside.includes(f))
  const side = (which: 'base' | 'now') =>
    new Map(own.flatMap((f) => (f[which] === null ? [] : [[f.path, f[which] as string] as const])))
  const [began, now] = [side('base'), side('now')]
  const [was, is] = [open(began), open(now)]
  try {
    const [before, after, mains] = [identitiesOf(was), identitiesOf(is), identitiesOf(main)]
    const strays = strayImports(own.filter(isChanged), mainPaths, (path) =>
      own.some((f) => f.path === path),
    )
    const movesOf = (texts: ReadonlyMap<string, string>, places: Map<string, Place>) => {
      // A template Main left where it was stays there.
      for (const [from, to] of [...places]) if (!to.id && mainPaths.has(from)) places.delete(from)
      for (const [from, to] of goingAlong(texts, places, mainPaths)) places.set(from, to)
      for (const [from, to] of strays) if (!places.has(from)) places.set(from, to)
      return places
    }
    const began0 = movesOf(began, placesBetween(before, mains))
    const there = new Map<string, { path: string; alias: string }>()
    for (const [id, mine] of after) {
      const [b, m] = [before.get(id), mains.get(id)]
      if (!b || !m || b.path === m.path) continue
      const dir = dirname(mine.path) === dirname(b.path) ? dirname(m.path) : dirname(mine.path)
      const [alias, name] =
        mine.alias === b.alias ? [m.alias, basename(m.path)] : [mine.alias, basename(mine.path)]
      there.set(id, { path: join(dir, name), alias })
    }
    const now0 = movesOf(now, placesBetween(after, there))
    // Where another file stands already, each is left for a person to settle.
    for (const [texts, places] of [
      [began, began0],
      [now, now0],
    ] as const)
      for (const [from, to] of [...places])
        if (texts.has(to.path) && !places.has(to.path)) {
          began0.delete(from)
          now0.delete(from)
        }
    if (began0.size === 0 && now0.size === 0) return undefined
    const files = new Map<string, HeldFile>()
    const place = (tree: DefinitionTree, moves: Moves, which: 'base' | 'now') => {
      const follow = follower(tree, moves)
      for (const f of own) {
        const text = f[which]
        if (text === null) continue
        const path = moves.get(f.path)?.path ?? f.path
        const next = files.get(path) ?? { path, base: null, now: null, class: null }
        const written = /\.tsx?$/.test(f.path) ? follow(f.path, text) : text
        files.set(path, { ...next, [which]: written, class: f.class ?? next.class })
      }
    }
    place(was, began0, 'base')
    place(is, now0, 'now')
    for (const f of beside) if (!files.has(f.path)) files.set(f.path, f)
    return {
      files: [...files.values()].sort((a, b) => (a.path < b.path ? -1 : 1)),
      moved: new Map(
        [...began0, ...now0].flatMap(([from, { path }]) =>
          held.some((f) => f.path === from) ? [[from, path] as const] : [],
        ),
      ),
    }
  } finally {
    was.close()
    is.close()
  }
}

/** The other files of a folder whose types all went to one folder, where Main has them there now. */
export function goingAlong(
  texts: ReadonlyMap<string, string>,
  places: Moves,
  mainPaths: ReadonlySet<string>,
): Map<string, Place> {
  const folders = new Map<string, Set<string>>()
  for (const [from, { path, id }] of places)
    if (id) {
      const to = folders.get(dirname(from)) ?? new Set()
      folders.set(dirname(from), to.add(dirname(path)))
    }
  const out = new Map<string, Place>()
  for (const path of texts.keys()) {
    const to = folders.get(dirname(path))
    if (to?.size !== 1 || places.has(path) || definedKindOfKey(path) || mainPaths.has(path))
      continue
    const target = join([...to][0] as string, basename(path))
    if (mainPaths.has(target)) out.set(path, { path: target, was: '', alias: '' })
  }
  return out
}

/** Definitions changed files import that are nowhere, where Main has one of that name in another folder. */
export function strayImports(
  changed: readonly HeldFile[],
  mainPaths: ReadonlySet<string>,
  has: (path: string) => boolean,
): Map<string, Place> {
  const out = new Map<string, Place>()
  for (const { path, now } of changed)
    for (const key of now === null ? [] : definitionsImported(path, now)) {
      if (has(key) || mainPaths.has(key) || out.has(key)) continue
      const like = [...mainPaths].filter((p) => definedKindOfKey(p) && nameIn(p) === nameIn(key))
      if (like.length === 1) out.set(key, { path: like[0] as string, was: '', alias: '' })
    }
  return out
}
