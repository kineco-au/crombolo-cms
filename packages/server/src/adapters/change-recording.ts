/**
 * A direct edit of the site's definitions or files, recorded as a change by its
 * author (story 381). A type or data type is recorded as its file before and
 * after the save; a component, stylesheet or script as its text. A person's edits gather in one change until ten minutes
 * pass with none.
 */
import type { FileResult, FileSystemPort } from '@crombolo/api-management/domain'
import { type ChangeClass, costlier } from '@crombolo/core'
import {
  type ChangeItemInput,
  ChangeRepository,
  type Db,
  Locks,
  languageAdded,
} from '@crombolo/data'
import { describeFileChange } from '@crombolo/schema'
import { filesInTheWay } from '../scheduled-in-main.ts'
import { noteFileWritten } from '../workspace-conflicts.ts'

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

/** A file area's port, each direct write recorded as its author's change. */
export function recordingFilePort(
  db: Db,
  prefix: string,
  port: FileSystemPort,
  /** Told of each file written, for the note of what the folder has had (story 1245). */
  noted: (files: ReadonlyArray<readonly [path: string, text: string | null]>) => void = () => {},
): FileSystemPort {
  const textOf = async (path: string) => (await port.read(path))?.content ?? null
  const keyOf = (path: string) => `${prefix}${path.replace(/^\/+/, '')}`
  const recorded = async (
    by: string | undefined,
    path: string,
    before: string | null,
    run: () => Promise<FileResult>,
    after: (result: FileResult & { ok: true }) => Promise<[string, string | null][]>,
  ) => {
    const result = await run()
    if (!result.ok) return result
    const written = await after(result)
    noted(written.map(([at, text]) => [keyOf(at), text]))
    for (const [at, text] of written)
      await recordEdit(db, by, keyOf(at), at === path ? before : null, text)
    return result
  }
  const own: Pick<FileSystemPort, 'create' | 'update' | 'rename' | 'delete'> = {
    async create(parentPath, name, content, by) {
      const made = keyOf([parentPath, name].filter(Boolean).join('/'))
      await filesInTheWay(db, [{ path: made, before: null, after: content }])
      return recorded(
        by,
        '',
        null,
        () => port.create(parentPath, name, content, by),
        async (r) => [[r.path, await textOf(r.path)]],
      )
    },
    async update(path, content, by) {
      const before = await textOf(path)
      await filesInTheWay(db, [{ path: keyOf(path), before, after: content }])
      return recorded(
        by,
        path,
        before,
        () => port.update(path, content, by),
        async (r) => [[r.path, await textOf(r.path)]],
      )
    },
    async rename(path, name, by) {
      const before = await textOf(path)
      await filesInTheWay(db, [{ path: keyOf(path), before, after: null }])
      const result = await port.rename(path, name, by)
      if (result.ok && result.path !== path) {
        const text = await textOf(result.path)
        noted([
          [keyOf(path), null],
          [keyOf(result.path), text],
        ])
        await recordEdit(db, by, keyOf(path), before, null)
        await recordEdit(db, by, keyOf(result.path), null, text)
      }
      return result
    },
    async delete(path, by) {
      const before = await textOf(path)
      await filesInTheWay(db, [{ path: keyOf(path), before, after: null }])
      return recorded(
        by,
        path,
        before,
        () => port.delete(path, by),
        async () => [[path, null]],
      )
    },
  }
  return {
    ...port,
    create: (...asked) => oneAtATime(db, () => own.create(...asked)),
    update: (...asked) => oneAtATime(db, () => own.update(...asked)),
    rename: (...asked) => oneAtATime(db, () => own.rename(...asked)),
    delete: (...asked) => oneAtATime(db, () => own.delete(...asked)),
  }
}
