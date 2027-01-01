/**
 * How far a revert has got with what follows its content: the files, types, words, code and media
 * of the import it undoes. The database says a revert is to be finished, in a note written with
 * its content; the import's folder says which steps are done, so one cut short goes on from there
 * (story 1064). docs/content-transfer.md, "Cut short".
 */
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { reached, type StopPoint } from '@crombolo/core'
import { assertLocksStand, type Db, deleteKeyValue, writeKeyValue } from '@crombolo/data'
import { writeFileAtomic } from './atomic-write.ts'
import type { WorkMark } from './work-mark.ts'
import type { FilesTold } from './written-files.ts'

const NOTE = 'Crombolo.RevertToFinish:'
const PROGRESS_FILE = 'reverting.json'

export interface RevertToFinish {
  /** The revert, and the run it undoes. */
  run: string
  of: string
  at: string
  /** Words of the dictionary changed since stay as they are. */
  keepWords: boolean
  /** Whether the import's folder is where it was undone: without it only its content goes back. */
  folder: boolean
  /** Who is at it; missing once they gave up. */
  by?: WorkMark
  /** Where the definitions were, on a site that keeps them in a store. */
  schemaDir?: string
  /** What names `keepAsked`'s file in the import's folder (story 1140). */
  asked?: string
}

export const noteRevert = (tx: Db, revert: RevertToFinish): Promise<void> =>
  writeKeyValue(tx, NOTE + revert.run, JSON.stringify(revert))

export const revertFinished = (db: Db, run: string): Promise<void> => deleteKeyValue(db, NOTE + run)

/** The reverts whose files, types or words are not all back yet, oldest first. */
export async function revertsToFinish(db: Db): Promise<RevertToFinish[]> {
  const rows = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', 'like', `${NOTE}%`)
    .execute()
  return rows
    .map(({ value }) => JSON.parse(String(value)) as RevertToFinish)
    .sort((a, b) => a.at.localeCompare(b.at))
}

interface Progress {
  run: string
  done: string[]
  /** Whether the definitions put back go in whatever their version. */
  stand?: boolean
  /** The dictionary to put back, and the words changed since that it keeps. */
  words?: { put: string; kept: string[] }
  /** The media files to put back, and those that stay. */
  media?: { put: string[]; kept: string[] }
  /** The site's files and code to put back, and those that stay (story 1139). */
  files?: FilesTold & { unfiled: string[] }
  code?: FilesTold
}

export class RevertProgress {
  readonly #file: string | undefined
  readonly #progress: Progress
  readonly #point: StopPoint

  /** With no revert named, or no folder of the import here, nothing is kept. */
  constructor(dir: string, run: string | undefined, point: StopPoint = 'revert:step') {
    this.#point = point
    this.#file = run && existsSync(dir) ? join(dir, PROGRESS_FILE) : undefined
    this.#progress = { run: run ?? '', done: [] }
    if (!this.#file || !existsSync(this.#file)) return
    const kept = JSON.parse(readFileSync(this.#file, 'utf8')) as Progress
    // Another revert's was left as it finished.
    if (kept.run === run) this.#progress = kept
  }

  /** Whether any step is done. */
  get begun(): boolean {
    return this.#progress.done.length > 0
  }

  has(step: string): boolean {
    return this.#progress.done.includes(step)
  }

  /**
   * Does a step not done yet, and notes it. What it does must bear being done twice. It fails where
   * the lock it is done under was lost: another server may be at it.
   */
  async step(name: string, work: () => unknown): Promise<void> {
    if (this.has(name)) return
    await assertLocksStand()
    await work()
    await reached(this.#point)
    this.#progress.done.push(name)
    this.#keep()
    await reached(this.#point)
  }

  /** What `ask` said the first time: it is asked of what the steps after it change. */
  async once<K extends 'stand' | 'words' | 'media' | 'files' | 'code'>(
    name: K,
    ask: () => Promise<Progress[K]>,
  ): Promise<Progress[K]> {
    if (this.#progress[name] === undefined) {
      this.#progress[name] = await ask()
      this.#keep()
    }
    return this.#progress[name]
  }

  over(): void {
    if (this.#file) rmSync(this.#file, { force: true })
  }

  #keep(): void {
    if (this.#file) writeFileAtomic(this.#file, JSON.stringify(this.#progress))
  }
}
