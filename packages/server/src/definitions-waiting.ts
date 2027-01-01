/** Definitions that Main's database has and the site's files don't yet: a change stopped between (story 1097). */
import { type Db, Locks, UnfinishedWorkRepository } from '@crombolo/data'
import type { CromboloConfig } from './config.ts'
import { componentDefinitionFiles, isDefinitionKey } from './definition-tree.ts'
import { wholeFolders } from './import-finish.ts'
import { filesHands, finishEarlierFiles, MAIN_FILES, type MainFiles } from './main-files.ts'
import { publicBytesFor } from './public-bytes.ts'
import { schemaFilesIn } from './schema-transfer.ts'

export interface DefinitionsWaiting {
  files: string[]
  /** Why the last try to write them failed. */
  why: string | undefined
  /** An import's are what waits, and why it does (story 1284). */
  importing?: string
}

export async function definitionsWaiting(db: Db): Promise<DefinitionsWaiting | undefined> {
  const works = (await new UnfinishedWorkRepository(db).all([MAIN_FILES.kind])).filter(
    ({ stepsDone }) => !stepsDone.includes('files'),
  )
  const files = works.flatMap(({ payload }) =>
    (payload as MainFiles).files.map(({ key }) => key).filter(isDefinitionKey),
  )
  if (files.length === 0) return undefined
  return { files: [...new Set(files)].sort(), why: works.find(({ problem }) => problem)?.problem }
}

/** Writes those that wait, and answers what still does. The caller holds `Schema`. */
export async function definitionsFinished(
  db: Db,
  config: CromboloConfig,
): Promise<DefinitionsWaiting | undefined> {
  const importing = await wholeFolders(db, config)
  if (importing) return { files: [], why: undefined, importing }
  return definitionsWritten(db, config)
}

/** The same, whatever an import has left. */
export async function definitionsWritten(
  db: Db,
  config: CromboloConfig,
): Promise<DefinitionsWaiting | undefined> {
  if (!(await definitionsWaiting(db))) return undefined
  await finishEarlierFiles(
    db,
    filesHands({
      dirs: () => config,
      store: config.schemaStore,
      bytes: publicBytesFor(db, config),
    }),
  )
  return definitionsWaiting(db)
}

export const waitingSaid = ({ files, why, importing }: DefinitionsWaiting): string =>
  importing ??
  `a change saved earlier isn’t in the site’s files yet, so they are older than what the site has: ${files.join(', ')}.${why ? ` The last try to write them failed: ${why}` : ' Try again in a minute.'}`

/** Why a command that takes the site's definitions in can't yet; what waits is written first. */
export async function definitionsNotReady(
  db: Db,
  config: CromboloConfig,
): Promise<string | undefined> {
  const waiting = await db.locks.withLock(Locks.Schema, () => definitionsFinished(db, config))
  return waiting && `Nothing was applied: ${waitingSaid(waiting)}`
}

/**
 * For whoever is about to read the site's definitions: whether another process has changed them
 * since, asked in the transaction that takes them in. `Schema` keeps none off on SQLite.
 */
export function definitionsOvertaken(
  config: Pick<CromboloConfig, 'schemaDir' | 'componentsDir'>,
): (tx: Db) => Promise<boolean> {
  const texts = () => [
    schemaFilesIn(config.schemaDir),
    componentDefinitionFiles(config.componentsDir),
  ]
  const read = texts()
  // In this order: a change writes its files, and only then forgets that they waited.
  return async (tx) =>
    (await definitionsWaiting(tx)) !== undefined || !Bun.deepEquals(read, texts())
}
