/**
 * Undoing an import: its content in one transaction, then its files, types, words, code and media.
 * One cut short between the two is finished by the next server to start, or by undoing it again
 * (story 1064). docs/content-transfer.md, "Cut short".
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { currentSchemaState, type Db, resolveLockTimeoutMs } from '@crombolo/data'
import { type RevertOptions, type RevertResult, revertRun } from '@crombolo/transfer'
import {
  type DictionaryAnswer,
  KEEPING_WORDS,
  keepsWords,
  type RevertedSections,
  revertAsks,
  sectionsAfter,
  sectionsOf,
} from './bundle-install.ts'
import { RUN_BACKUP_DIR } from './bundle-sections.ts'
import type { CromboloConfig } from './config.ts'
import { failedAfter, whoFinishes } from './cut-short-words.ts'
import {
  clearUndone,
  heldBeside,
  isToFinish,
  readyToUndo,
  StillFinishingError,
  tidyCleared,
} from './import-finish.ts'
import { logger } from './logging.ts'
import { askedOf, forgetAsked, keepAsked } from './revert-asked.ts'
import { noteRevert, type RevertToFinish, revertsToFinish } from './revert-progress.ts'
import { FilesHeldBackError } from './schema-follow.ts'
import { isThisProcess, stillAtWork, workMark } from './work-mark.ts'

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
  const held = await heldBeside(db, config, (one) => one.run === installed)
  if (held) throw new FilesHeldBackError(held, await currentSchemaState(db))
  const dir = join(config.siteDir, RUN_BACKUP_DIR, installed)
  let asks: Pick<RevertOptions, 'asks' | 'types'> = {}
  let kept: string | undefined
  let note: Omit<RevertToFinish, 'run'> | undefined
  const look = async () => {
    const { options: found, asked } = await revertAsks(
      ...([db, config, runId, answer, options.alongside] as const),
    )
    asks = found
    kept = keepAsked(dir, asked)
    note = {
      of: runId,
      at: new Date().toISOString(),
      by: workMark(),
      keepWords: keepsWords(answer),
      folder: existsSync(dir),
      ...(kept ? { asked: kept } : {}),
      ...(config.schemaStore ? { schemaDir: config.schemaDir } : {}),
    }
    return asked
  }
  // Under the lock where its files aren't all in: a server may put them in until then.
  const unfinished = await isToFinish(db, runId)
  const lookHeld = async () => {
    await readyToUndo(db, config, runId)
    return look()
  }
  const asked = unfinished ? lookHeld : await look()
  let result: RevertResult | undefined
  // Held from before the note is there until the files are back: a server starting meanwhile waits.
  const undo = async () => {
    result = await revertRun(db, runId, {
      ...options,
      ...asks,
      noting: async (tx, run) => {
        await noteRevert(tx, { ...(note as Omit<RevertToFinish, 'run'>), run })
        await clearUndone(tx, config, runId)
      },
    })
    if (!result.runId) return undefined
    if (unfinished) await tidyCleared(db, config)
    return { run: result.runId }
  }
  const files = await onceFinished(() =>
    sectionsAfter(db, config, runId, undo, answer, asked),
  ).catch(async (error: unknown) => {
    if (!result?.runId) {
      forgetAsked(dir, kept)
      throw error
    }
    await leaveRevert(db, { ...(note as Omit<RevertToFinish, 'run'>), run: result.runId })
    throw failedAfter(error, revertCutShort(runId))
  })
  forgetAsked(dir, kept)
  return { ...(result as RevertResult), ...(files ? { files } : {}) }
}

const LOOK_AGAIN_MS = 250

/** Undoes an import somebody is still finishing once they are through, or gives up as busy (story 1322). */
async function onceFinished<T>(undo: () => Promise<T>): Promise<T> {
  const until = Date.now() + resolveLockTimeoutMs()
  for (;;)
    try {
      return await undo()
    } catch (error) {
      if (!(error instanceof StillFinishingError) || Date.now() >= until) throw error
      // Not under the lock: whoever finishes it may need that.
      await Bun.sleep(LOOK_AGAIN_MS)
    }
}

export const revertCutShort = (of: string, here = true): string =>
  `The revert of import ${of} was cut short: the content is back, but some files aren’t yet. ${whoFinishes(here, of)}`

/** Lets another take up a revert this process couldn't finish. */
async function leaveRevert(db: Db, { by: _, ...note }: RevertToFinish): Promise<void> {
  const now = (await revertsToFinish(db)).find(({ run }) => run === note.run)
  // Another took it up where this one's lock was lost.
  if (now && (!now.by || isThisProcess(now.by))) await noteRevert(db, note)
}

/** What an undo left as it is, by name: words, media files and files of the site. */
export const keptOf = ({
  wordsKept = [],
  mediaKept = [],
  filesKept = [],
}: Pick<RevertedSections, 'wordsKept' | 'mediaKept' | 'filesKept'>): string[] => [
  ...wordsKept,
  ...mediaKept,
  ...filesKept,
]

/** What it says of that where it asked nothing. */
export const keptLine = (files: RevertedSections | undefined): string => {
  const kept = files ? keptOf(files) : []
  const left = kept.length > 0 ? `Changed since, and left as they are: ${kept.join(', ')}.` : ''
  return [left, files?.typesKept, files?.filesMissing].filter(Boolean).join(' ')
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
  for (const note of await revertsToFinish(db)) {
    const { run, of, folder, keepWords, schemaDir } = note
    if (note.by && stillAtWork(note.by)) continue
    const { installed } = await sectionsOf(db, of)
    const dir = join(config.siteDir, RUN_BACKUP_DIR, installed)
    if (folder && !existsSync(dir)) {
      log.error(
        'The revert of {of} was cut short, and what it puts back isn’t on this server: .crombolo/transfer/{installed} is missing.',
        { of, installed },
      )
      continue
    }
    // Another may have finished it while this waited for the lock.
    const find = async () => {
      const now = (await revertsToFinish(db)).find((one) => one.run === run)
      if (!now || (now.by && stillAtWork(now.by))) return undefined
      await noteRevert(db, { ...now, by: workMark() })
      return { run }
    }
    const files = await sectionsAfter(
      db,
      schemaDir ? { ...config, schemaDir } : config,
      of,
      find,
      keepWords ? KEEPING_WORDS : {},
      askedOf(dir, note.asked),
    ).catch(async (error: unknown) => {
      await leaveRevert(db, note)
      throw error
    })
    if (!files) continue
    forgetAsked(dir, note.asked)
    log.warning('The revert of {of}, which was cut short, is finished.', { of })
    const stays = keptOf(files)
    if (stays.length > 0)
      log.warning('It left what was changed since as it is: {stays}.', { stays: stays.join(', ') })
    finished.push({ run, of, files })
  }
  return finished
}

/** The reverts that were cut short and that nobody is finishing. */
export async function revertsCutShort(
  db: Db,
  config: CromboloConfig,
): Promise<Array<{ of: string; here: boolean }>> {
  const out: Array<{ of: string; here: boolean }> = []
  for (const { of, folder, by } of await revertsToFinish(db)) {
    if (by && stillAtWork(by)) continue
    const { installed } = await sectionsOf(db, of)
    out.push({ of, here: !folder || existsSync(join(config.siteDir, RUN_BACKUP_DIR, installed)) })
  }
  return out
}
