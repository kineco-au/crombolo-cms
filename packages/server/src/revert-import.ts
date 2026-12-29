/**
 * Undoing an import: its content in one transaction, then its files, types, words, code and media.
 * One cut short between the two is finished by the next server to start, or by undoing it again
 * (story 1064). docs/content-transfer.md, "Cut short".
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { currentSchemaState, type Db } from '@crombolo/data'
import { type RevertOptions, type RevertResult, revertRun } from '@crombolo/transfer'
import {
  askOfRevert,
  type DictionaryAnswer,
  KEEPING_WORDS,
  keepsWords,
  type RevertedSections,
  sectionsAfter,
  sectionsOf,
} from './bundle-install.ts'
import { RUN_BACKUP_DIR } from './bundle-sections.ts'
import type { CromboloConfig } from './config.ts'
import { logger } from './logging.ts'
import { noteRevert, type RevertToFinish, revertsToFinish } from './revert-progress.ts'
import { FilesHeldBackError, filesHeldBack } from './schema-follow.ts'

const log = logger('revert')

/** Undoes an import whole; `files` is missing where it was refused, with nothing changed. */
export async function revertImport(
  db: Db,
  config: CromboloConfig,
  runId: string,
  options: Omit<RevertOptions, 'asks' | 'types' | 'noting'> = {},
  answer: DictionaryAnswer = {},
): Promise<RevertResult & { files?: RevertedSections }> {
  const { installed } = await sectionsOf(db, runId)
  const held = filesHeldBack(config)
  if (held) throw new FilesHeldBackError(held, await currentSchemaState(db))
  const asked = await askOfRevert(db, config, runId, answer)
  const note: Omit<RevertToFinish, 'run'> = {
    of: runId,
    at: new Date().toISOString(),
    keepWords: keepsWords(answer),
    folder: existsSync(join(config.siteDir, RUN_BACKUP_DIR, installed)),
    ...(config.schemaStore ? { schemaDir: config.schemaDir } : {}),
  }
  let result: RevertResult | undefined
  // Held from before the note is there until the files are back: a server starting meanwhile waits.
  const undo = async () => {
    result = await revertRun(db, runId, {
      ...options,
      ...asked,
      noting: (tx, run) => noteRevert(tx, { ...note, run }),
    })
    return result.runId ? { run: result.runId } : undefined
  }
  const files = await sectionsAfter(db, config, runId, undo, answer)
  return { ...(result as RevertResult), ...(files ? { files } : {}) }
}

export interface FinishedRevert {
  run: string
  of: string
  files: RevertedSections
}

/**
 * Finishes each revert that was cut short after its content was back. One whose import's folder
 * isn't on this server is left for the server that has it, and said.
 */
export async function finishReverts(db: Db, config: CromboloConfig): Promise<FinishedRevert[]> {
  const finished: FinishedRevert[] = []
  for (const { run, of, folder, keepWords, schemaDir } of await revertsToFinish(db)) {
    const { installed } = await sectionsOf(db, of)
    if (folder && !existsSync(join(config.siteDir, RUN_BACKUP_DIR, installed))) {
      log.error(
        'The revert of {of} was cut short, and what it puts back isn’t on this server: .crombolo/transfer/{installed} is missing.',
        { of, installed },
      )
      continue
    }
    // Another may have finished it while this waited for the lock.
    const find = async () =>
      (await revertsToFinish(db)).some((one) => one.run === run) ? { run } : undefined
    const files = await sectionsAfter(
      db,
      schemaDir ? { ...config, schemaDir } : config,
      of,
      find,
      keepWords ? KEEPING_WORDS : {},
    )
    if (!files) continue
    log.warning('The revert of {of}, which was cut short, is finished.', { of })
    finished.push({ run, of, files })
  }
  return finished
}
