/**
 * A direct edit of the site's definitions or files, recorded as a change by its
 * author (story 381). A type or data type is recorded as its file before and
 * after the save; a component, stylesheet or script as its text. A person's edits gather in one change until ten minutes
 * pass with none.
 */
import type { FileSystemPort } from '@crombolo/api-management/domain'
import { type ChangeClass, costlier } from '@crombolo/core'
import {
  type ChangeItemInput,
  ChangeRepository,
  type Db,
  Locks,
  languageAdded,
} from '@crombolo/data'
import { describeFileChange } from '@crombolo/schema'
import { type FilesDirs, saidOnDisk, savedFiles } from '../main-files.ts'
import { filesInTheWay } from '../scheduled-in-main.ts'
import { noteFileWritten } from '../workspace-conflicts.ts'
import type { PutFiles } from './file-system.ts'

/** The class one file's change costs, by its path in the site and its items. */
export const fileClass = (path: string, before: string | null, after: string | null) =>
  describeFileChange(path, before, after).reduce<ChangeClass>(
    (worst, i) => costlier(worst, i.class),
    'none',
  )

/**
 * Records one file's direct edit, when someone made it and it changed, answering the change it is
 * in: their open one, or with `alone` one of its own.
 */
export async function recordEdit(
  db: Db,
  by: string | undefined,
  path: string,
  before: string | null,
  after: string | null,
  options: { alone?: boolean } = {},
): Promise<string | undefined> {
  if (!by || before === after) return undefined
  noteFileWritten(path, by)
  const changes = new ChangeRepository(db)
  const edit: ChangeItemInput = {
    path,
    kind: before === null ? 'file-added' : after === null ? 'file-removed' : 'file-changed',
    class: fileClass(path, before, after),
    before,
    after,
  }
  return options.alone ? changes.recordAlone(by, edit) : changes.recordEdit(by, edit)
}

/** Story 900: a language someone added in Main, kept with their edit of the languages file. */
export const recordLanguageAdded = (db: Db, by: string, iso: string, name: string) =>
  new ChangeRepository(db).recordEdit(by, languageAdded(iso, name))

/**
 * Reads a file, changes it and records both in one go, so what another person saves meanwhile is
 * in neither text (story 895). A publish and a revert take the same lock.
 */
export const oneAtATime = <T>(db: Db, work: () => Promise<T>): Promise<T> =>
  db.locks.withLock(Locks.Schema, work)

/** Writes an area's files with their author's change, both or neither (story 1097). */
export const recordedPuts =
  (db: Db, dirs: FilesDirs, prefix: string): PutFiles =>
  async (files, by) => {
    const keyed = files.map(({ path, ...file }) => ({ ...file, path: `${prefix}${path}` }))
    await filesInTheWay(db, keyed)
    const noted = keyed.map(({ path: key, from, after }) => ({
      key,
      before: saidOnDisk(dirs, key),
      after: from === undefined ? after : saidOnDisk(dirs, `${prefix}${from}`),
    }))
    await savedFiles(db, dirs, noted, async (tx) => {
      for (const { path, before, after } of keyed) await recordEdit(tx, by, path, before, after)
    })
  }

/** A file area's port, each change of it made alone. */
export const inTurnFilePort = (db: Db, port: FileSystemPort): FileSystemPort => ({
  ...port,
  create: (...asked) => oneAtATime(db, () => port.create(...asked)),
  update: (...asked) => oneAtATime(db, () => port.update(...asked)),
  rename: (...asked) => oneAtATime(db, () => port.rename(...asked)),
  delete: (...asked) => oneAtATime(db, () => port.delete(...asked)),
})
