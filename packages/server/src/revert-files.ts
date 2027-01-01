/**
 * The site's files an undo of an import puts back, and the type files that stay because items
 * still use the type (story 1139). docs/content-transfer.md, "Files changed since".
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { normaliseUuid } from '@crombolo/core'
import {
  ChangeRepository,
  type ContentTypeKind,
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  itemsUsing,
  NodeRepository,
  TransferRunRepository,
} from '@crombolo/data'
import { hashSchemaSet, loadSchemaDirectory } from '@crombolo/schema'
import { codeFilesBack, installedCode } from './bundle-code-install.ts'
import { RUN_BACKUP_DIR, sectionFilesBack, sectionPlaces } from './bundle-sections.ts'
import type { CromboloConfig } from './config.ts'
import {
  type FileBack,
  type FilesAnswer,
  type FilesDecided,
  type FilesTold,
  filesDecided,
  writtenBy,
} from './written-files.ts'

type Site = Pick<CromboloConfig, 'schemaDir' | 'componentsDir'>
/** The install whose folder holds what goes back, and whether it is that that is put back. */
interface Installed {
  installed: string
  again: boolean
}

const SETTINGS = 'schema/schema.ts'
const withoutVersion = (text: string) => text.replace(/\bversion\s*:\s*(['"`])[^'"`]*\1/, 'version')

/** Whether two texts of a site's settings differ in the version alone, which each save of a type raises. */
export const versionAlone = (a: string, b: string): boolean =>
  a !== b && withoutVersion(a) === withoutVersion(b)

/** The files undoing `runId` would put back, as things are now. */
export async function filesOfRevert(
  db: Db,
  config: CromboloConfig,
  runId: string,
  { installed, again }: Installed,
): Promise<Record<'files' | 'code', FileBack[]>> {
  const dir = join(config.siteDir, RUN_BACKUP_DIR, installed)
  if (!existsSync(dir)) return { files: [], code: [] }
  const noted =
    writtenBy(dir, 'files') && (writtenBy(dir, 'code') || !installedCode(config, installed))
  const said = noted ? [] : await new ChangeRepository(db).itemsOf(runId, { pages: true })
  const placeOf = sectionPlaces(config, installed, again)
  const raised = ({ path, before, left, now }: FileBack) =>
    path === SETTINGS &&
    now !== left &&
    before !== null &&
    now !== null &&
    versionAlone(
      readFileSync(placeOf(path).from, 'utf8'),
      readFileSync(placeOf(path).target, 'utf8'),
    )
  return {
    files: sectionFilesBack(config, installed, again, said).filter((file) => !raised(file)),
    code: codeFilesBack(config, installed, again, said),
  }
}

/** What an undo is to do with each file, before anything is put back. */
export async function askedOfFiles(
  db: Db,
  config: CromboloConfig,
  runId: string,
  run: Installed,
  answer: FilesAnswer,
  alongside: readonly string[],
): Promise<Record<'files' | 'code', FilesDecided>> {
  const back = await filesOfRevert(db, config, runId, run)
  const changes = back.files.length > 0 ? await new TransferRunRepository(db).changes(runId) : []
  const undone = {
    leaving: new Set([
      ...alongside,
      ...changes.flatMap(({ nodeKey, action }) =>
        action === 'create' || action === 'unrecycle' ? [nodeKey] : [],
      ),
    ]),
    touched: new Set(changes.map(({ nodeKey }) => nodeKey)),
  }
  const decided = filesDecided(back.files, answer)
  const staying = await typeFilesStaying(db, config, [...decided.put, ...decided.asks], undone)
  const goes = ({ path }: FileBack) => !staying.includes(path)
  return {
    files: {
      put: decided.put.filter(goes),
      asks: decided.asks.filter(goes),
      kept: [...decided.kept, ...staying],
    },
    code: filesDecided(back.code, answer),
  }
}

/** The same once its content is back: an item made meanwhile keeps the file of its type. */
export async function keepingTypesInUse(
  db: Db,
  config: Site,
  { put, kept }: FilesTold,
  leaving: ReadonlySet<string>,
): Promise<FilesTold> {
  const staying = await typeFilesStaying(db, config, put, { leaving, touched: new Set() })
  return {
    put: put.filter(({ path }) => !staying.includes(path)),
    kept: [...new Set([...kept, ...staying])],
  }
}

/** Of the type files going, those of a type that items besides the undone ones use, and what they name. */
async function typeFilesStaying(
  db: Db,
  config: Site,
  files: readonly FileBack[],
  undone: { leaving: ReadonlySet<string>; touched: ReadonlySet<string> },
): Promise<string[]> {
  const going = new Set(
    files.flatMap(({ path, before }) =>
      before === null && path.startsWith('components/') && path.endsWith('.type.ts') ? [path] : [],
    ),
  )
  if (going.size === 0) return []
  const { definitions } = loadSchemaDirectory(config.schemaDir, {
    componentsDir: config.componentsDir,
  })
  const read = [...definitions.values()].filter(({ shown }) => going.has(shown))
  const touched = new Set(
    (await new NodeRepository(db).byKeys([...undone.touched].map(normaliseUuid))).map(
      ({ id }) => id,
    ),
  )
  const used: string[] = []
  for (const { kind: defined, alias, shown } of read) {
    if (defined === 'data') continue
    const kind: ContentTypeKind = defined === 'media' || defined === 'member' ? defined : 'document'
    const type = await new ContentTypeRepository(db, { kind }).byAlias(alias)
    if (!type) continue
    const { made, blocks } = await itemsUsing(
      db,
      { key: type.key, kind },
      { leaving: undone.leaving },
    )
    if (made.length > 0 || blocks.some(({ id }) => !touched.has(id))) used.push(shown)
  }
  return withWhatTheyName(
    used,
    new Map(read.map(({ shown, syntax }) => [shown, syntax.imports.map(({ from }) => from)])),
  )
}

/** Files, and those they import, at any depth, of the ones given. */
export function withWhatTheyName(
  used: readonly string[],
  imports: ReadonlyMap<string, readonly string[]>,
): string[] {
  const out = new Set<string>()
  const visit = (path: string) => {
    if (out.has(path)) return
    out.add(path)
    for (const from of imports.get(path) ?? []) {
      const named = posix.join(posix.dirname(path), from)
      if (from.startsWith('.') && imports.has(named)) visit(named)
    }
  }
  for (const path of used) visit(path)
  return [...out].sort()
}

/** The types in the database that no file of the site is of, by key: putting files back retires none. */
export async function unfiledTypes(db: Db, config: Site): Promise<string[]> {
  const { set } = loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir })
  const out: string[] = []
  for (const [kind, types] of [
    ['document', set.contentTypes],
    ['media', set.mediaTypes ?? []],
    ['member', set.memberTypes ?? []],
  ] as const) {
    const filed = new Set(types.map(({ alias }) => alias))
    for (const { key, alias } of await new ContentTypeRepository(db, { kind }).all())
      if (!filed.has(alias)) out.push(normaliseUuid(key))
  }
  return out
}

/** Whether the site's files are the definitions the database has. */
export async function filesInStep(db: Db, config: Site): Promise<boolean> {
  return filesAt(config, await currentSchemaState(db))
}

/** Whether they are the definitions of this state, as they were read into the database. */
export function filesAt(
  config: Site,
  { hash, version }: { hash: string | null; version: string },
): boolean {
  if (!existsSync(config.schemaDir)) return false
  const { set, problems } = loadSchemaDirectory(config.schemaDir, {
    componentsDir: config.componentsDir,
  })
  return problems.length === 0 && set.version === version && hashSchemaSet(set) === hash
}
