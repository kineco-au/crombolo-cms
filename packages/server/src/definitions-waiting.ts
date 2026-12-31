/** Definitions that Main's database has and the site's files don't yet: a change stopped between (story 1097). */
import { type Db, UnfinishedWorkRepository } from '@crombolo/data'
import type { CromboloConfig } from './config.ts'
import { isDefinitionKey } from './definition-tree.ts'
import { filesHands, finishEarlierFiles, MAIN_FILES, type MainFiles } from './main-files.ts'
import { publicBytesFor } from './public-bytes.ts'

export interface DefinitionsWaiting {
  files: string[]
  /** Why the last try to write them failed. */
  why: string | undefined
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

export const waitingSaid = ({ files, why }: DefinitionsWaiting): string =>
  `a change saved earlier isn’t in the site’s files yet, so they are older than what the site has: ${files.join(', ')}.${why ? ` The last try to write them failed: ${why}` : ' Try again in a minute.'}`
