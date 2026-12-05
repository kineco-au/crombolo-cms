/**
 * Which files a change to one definition writes: its own, the file it moves
 * to, and every definition that imports it. The callers are the back office's
 * save, the `types` commands and the sync's keys; each hands over the type as
 * it should now be.
 */
import { existsSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { followingContent } from './content-write.ts'
import type { DefinedKind } from './definition.ts'
import { DEFINITION_EXTENSION } from './definition-parse.ts'
import {
  assertReadable,
  type DefinitionPlaces,
  DefinitionWriteError,
  definitionPath,
  followDefinition,
  patchDefinition,
  printDefinition,
} from './definition-write.ts'
import { builtInDefinitions, isDefinitionFile, type LoadedSchema } from './load.ts'
import {
  type SchemaContentType,
  type SchemaDataType,
  type SchemaTypeKind,
  typeFileKey,
} from './model.ts'
import { followingSetup } from './setup-write.ts'

export interface DefinitionDirs {
  schemaDir: string
  componentsDir: string
}

/** One file to write, or with `next` null to take away. */
export interface DefinitionFileEdit {
  file: string
  next: string | null
}

export type DefinitionChange =
  | { kind: SchemaTypeKind; model: SchemaContentType; previousAlias?: string }
  | { kind: 'data'; model: SchemaDataType; previousAlias?: string }

const fileKey = (kind: SchemaTypeKind | 'data', alias: string) =>
  kind === 'data' ? `data-type:${alias}` : typeFileKey(kind, alias)

const KEY_KIND: Record<DefinedKind, SchemaTypeKind | 'data'> = {
  page: 'document',
  block: 'document',
  composition: 'document',
  media: 'media',
  member: 'member',
  data: 'data',
}

/** Where each alias is defined in TypeScript, with what ships beside them. */
export function definitionPlaces(
  loaded: Pick<LoadedSchema, 'files'>,
  dirs: DefinitionDirs,
  moved: ReadonlyMap<string, string> = new Map(),
): DefinitionPlaces {
  return {
    ...dirs,
    builtIns: builtInDefinitions(),
    fileOf(kind, alias) {
      const key = fileKey(KEY_KIND[kind], alias)
      const file = moved.get(key) ?? loaded.files.get(key)
      return isDefinitionFile(file) ? file : undefined
    },
  }
}

/** The file a definition is kept in when it is TypeScript; undefined for TOML or none. */
export function definitionFileOf(
  loaded: Pick<LoadedSchema, 'files'>,
  kind: SchemaTypeKind | 'data',
  alias: string,
): string | undefined {
  const file = loaded.files.get(fileKey(kind, alias))
  return isDefinitionFile(file) ? file : undefined
}

const shownIn = (dirs: DefinitionDirs, file: string) =>
  file.startsWith(dirs.componentsDir)
    ? `components${file.slice(dirs.componentsDir.length)}`
    : file.startsWith(dirs.schemaDir)
      ? `schema${file.slice(dirs.schemaDir.length)}`
      : file

/**
 * The writes that make a definition kept in TypeScript say `change.model`:
 * its file changed in place, moved when its alias or its folder changed, and
 * every definition importing it following. Undefined where the definition is
 * not kept in TypeScript, which is the TOML writer's.
 */
export function definitionEdits(
  loaded: LoadedSchema,
  dirs: DefinitionDirs,
  change: DefinitionChange,
  /** Definitions another edit of the same change moves, by their key in the file map. */
  moved: ReadonlyMap<string, string> = new Map(),
): DefinitionFileEdit[] | undefined {
  const was = change.previousAlias ?? change.model.alias
  const file = definitionFileOf(loaded, change.kind, was)
  const def = file ? loaded.definitions.get(file) : undefined
  if (!file || !def) return undefined
  const placed = def.kind === 'page' || def.kind === 'block' || def.kind === 'composition'
  const folder = placed ? (change.model as SchemaContentType).folder : undefined
  const target = definitionPath(dirs, def.kind, change.model.alias, folder)
  if (target !== file && existsSync(target))
    throw new DefinitionWriteError(
      `Nothing was written: ${shownIn(dirs, target)} is already there.`,
    )
  const places = definitionPlaces(
    loaded,
    dirs,
    new Map([...moved, [fileKey(change.kind, change.model.alias), target]]),
  )
  const next = patchDefinition(def, change.model, places, target)
  assertReadable(target, shownIn(dirs, target), next, def.kind)
  if (target === file) return next === def.source ? [] : [{ file, next }]
  const edits: DefinitionFileEdit[] = [
    { file, next: null },
    { file: target, next },
  ]
  for (const other of loaded.definitions.values()) {
    if (other.file === file) continue
    const followed = followDefinition(
      other,
      { file, alias: def.alias },
      { file: target, alias: change.model.alias },
    )
    if (followed === undefined) continue
    assertReadable(other.file, other.shown, followed, other.kind)
    edits.push({ file: other.file, next: followed })
  }
  // A content file in TypeScript imports the type it is written against (story 504).
  if (placed || def.kind === 'media')
    edits.push(
      ...followingContent(
        join(dirs.schemaDir, '..', 'content'),
        { file, alias: def.alias },
        { file: target, alias: change.model.alias },
      ),
    )
  // A webhook in TypeScript imports the types it names (story 502).
  if (placed)
    edits.push(
      ...followingSetup(
        dirs.schemaDir,
        { file, alias: def.alias },
        { file: target, alias: change.model.alias },
      ),
    )
  return edits
}

/** The key a definition has in a loaded schema's file map. */
export const definitionFileKey = fileKey

/** True for a site that keeps definitions in TypeScript, where a new one is written so too. */
export const writesDefinitions = (loaded: LoadedSchema): boolean => loaded.definitions.size > 0

/**
 * A new definition's file, canonically, in its kind's folder. Undefined where
 * it names something still kept in TOML, which a TypeScript file cannot import.
 */
export function newDefinitionEdit(
  loaded: LoadedSchema,
  dirs: DefinitionDirs,
  change: DefinitionChange,
): DefinitionFileEdit | undefined {
  const kind: DefinedKind =
    change.kind === 'document'
      ? (change.model as SchemaContentType).isElement
        ? 'block'
        : 'page'
      : change.kind
  const references = definitionPlaces(loaded, dirs)
  const places: DefinitionPlaces = {
    ...references,
    fileOf: (of, alias) => {
      const file = references.fileOf(of, alias)
      if (!file && references.builtIns.get(alias) !== of) throw new NotImportable()
      return file
    },
  }
  const placed = change.kind === 'document'
  const file = definitionPath(
    dirs,
    kind,
    change.model.alias,
    placed ? (change.model as SchemaContentType).folder : undefined,
  )
  try {
    const next = printDefinition(kind, change.model, file, places)
    assertReadable(file, shownIn(dirs, file), next, kind)
    return { file, next }
  } catch (error) {
    if (error instanceof NotImportable) return undefined
    throw error
  }
}

class NotImportable extends Error {}

/** Whether a type is a TypeScript definition, which its template sits beside and imports. */
export function definedBeside(
  loaded: LoadedSchema,
  type: { alias: string; isElement: boolean },
): boolean {
  const kind = type.isElement ? 'block' : 'page'
  return [...loaded.definitions.values()].some(
    (definition) => definition.alias === type.alias && definition.kind === kind,
  )
}

/**
 * Where a type's template goes (story 498), as the alias a component is loaded
 * by: beside its definition, or straight under its kind's folder for a type
 * kept in TOML.
 */
export function templateAliasFor(
  loaded: LoadedSchema,
  type: { alias: string; isElement: boolean },
): string {
  const kind = type.isElement ? 'block' : 'page'
  for (const [file, definition] of loaded.definitions)
    if (definition.alias === type.alias && definition.kind === kind)
      return relative(loaded.dirs.componentsDir, file)
        .split(sep)
        .join('/')
        .slice(0, -DEFINITION_EXTENSION.length)
  return `${type.isElement ? 'blocks' : 'pages'}/${type.alias}`
}
