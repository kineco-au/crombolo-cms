/**
 * Story 493: the site's files against the list kept of them. Reconciling hashes what is on
 * disk, records each difference with its text before and after, and leaves the list as
 * the disk is: against a run that wrote the files (a bundle's import), or as a change of
 * its own, made outside the back office.
 */
import {
  type ChangeItemInput,
  ChangeRepository,
  type Db,
  isListedSiteFile,
  isSettingsFile,
  isTableRowsFile,
  Locks,
  readKeyValue,
  SETTINGS_LEVELLING,
  SiteFileRepository,
  writeKeyValue,
} from '@crombolo/data'
import { fileClass } from './adapters/change-recording.ts'
import { databaseFilesNow, databaseFileText } from './database-files.ts'
import { knowsTableOwners, tableRowsPaths } from './table-rows-files.ts'

/** What reads Shared's files as they are: the workspace schema does. */
export interface SiteFileSource {
  copiedNow(handle?: Db): Promise<Map<string, string>>
  textNow(key: string): Promise<string | null>
}

export const OUTSIDE_CHANGE_NAME = 'Changed outside the back office'

export interface SiteFileDifference {
  path: string
  before: string | null
  after: string | null
}

export interface Reconciled {
  /** The list was taken for the first time: nothing is a change. */
  taken: boolean
  differences: SiteFileDifference[]
  /** The change the differences were recorded in, when there were any. */
  changeId?: string
}

/** Every listed file as the site holds it now, the dictionary and the settings among them. */
export async function siteFilesNow(source: SiteFileSource, db: Db): Promise<Map<string, string>> {
  const files = new Map<string, string>()
  for (const [path, text] of await source.copiedNow())
    if (isListedSiteFile(path, text)) files.set(path, text)
  for (const [path, text] of await databaseFilesNow(db))
    if (isListedSiteFile(path, text)) files.set(path, text)
  return files
}

/** Set once a site has listed its settings files (story 544). */
const SETTINGS_TAKEN = 'Crombolo.SiteFiles.SettingsTaken'

/** Set once a site has listed the rows of its tables made here (story 549). */
const TABLE_ROWS_TAKEN = 'Crombolo.SiteFiles.TableRowsTaken'

const itemOf = (d: SiteFileDifference): ChangeItemInput => ({
  path: d.path,
  kind: d.before === null ? 'file-added' : d.after === null ? 'file-removed' : 'file-changed',
  class: fileClass(d.path, d.before, d.after),
  before: d.before,
  after: d.after,
})

/** What differs between the list and these files; undefined while the list has not been taken. */
async function differencesFrom(
  db: Db,
  now: ReadonlyMap<string, string>,
): Promise<SiteFileDifference[] | undefined> {
  const files = new SiteFileRepository(db)
  if ((await files.currentTree()) === undefined) return undefined
  // A command that has not opened the site's tables says nothing of their rows.
  const rows = knowsTableOwners(db)
  const listed = new Map(
    [...(await files.list())].filter(
      ([path]) => isListedSiteFile(path, null) && (rows || !isTableRowsFile(path)),
    ),
  )
  const texts = await files.texts([...listed.values()])
  const differences: SiteFileDifference[] = []
  for (const path of new Set([...now.keys(), ...listed.keys()])) {
    const hash = listed.get(path)
    const before = hash === undefined ? null : (texts.get(hash) ?? null)
    const after = now.get(path) ?? null
    if (before !== after) differences.push({ path, before, after })
  }
  return differences.sort((a, b) => (a.path < b.path ? -1 : 1))
}

/** What differs between the list and the files now. Reads only. */
export const siteFileDifferences = async (db: Db, source: SiteFileSource) =>
  differencesFrom(db, await siteFilesNow(source, db))

/**
 * Brings the list to the files as they are. `run` is the change that wrote them, which
 * takes the differences as its own and names the tree; with none, they are a change made
 * outside the back office, by `by`.
 */
export async function reconcileSiteFiles(
  db: Db,
  source: SiteFileSource,
  how: { run?: string; by: string },
): Promise<Reconciled> {
  // Read before the transaction: the files and the dictionary are read on the site's own connection.
  const now = await siteFilesNow(source, db)
  return db.transaction(async (tx) => {
    const files = new SiteFileRepository(tx)
    // Story 541: a path an earlier release listed and this one does not (0.92's definitions) leaves the list unrecorded.
    const unlisted = [...(await files.list()).keys()].filter(
      (path) => !isListedSiteFile(path, null),
    )
    await files.set(unlisted.map((path) => [path, null] as const))
    let differences = await differencesFrom(tx, now)
    if (differences === undefined) {
      await files.take(now)
      await writeKeyValue(tx, SETTINGS_TAKEN, '1')
      if (knowsTableOwners(tx)) await writeKeyValue(tx, TABLE_ROWS_TAKEN, '1')
      if (how.run) await files.stamp(how.run)
      return { taken: true, differences: [] }
    }
    // Story 544: a site listing its settings for the first time takes them as they are, so
    // the upgrade is not a change nobody made; the next change carries them whole.
    if ((await readKeyValue(tx, SETTINGS_TAKEN)) === undefined) {
      const settings = differences.filter((d) => isSettingsFile(d.path))
      await files.set(settings.map((d) => [d.path, d.after] as const))
      await writeKeyValue(tx, SETTINGS_TAKEN, '1')
      if (settings.some((d) => d.after !== null)) await writeKeyValue(tx, SETTINGS_LEVELLING, '1')
      differences = differences.filter((d) => !isSettingsFile(d.path))
    }
    differences = await takeTableRowsQuietly(tx, differences)
    const changes = new ChangeRepository(tx)
    if (how.run) {
      for (const d of differences) await changes.item(how.run, itemOf(d))
      await files.stamp(how.run)
      return { taken: false, differences, ...(differences.length > 0 ? { changeId: how.run } : {}) }
    }
    if (differences.length === 0) return { taken: false, differences }
    const changeId = await changes.begin({
      kind: 'outside',
      name: OUTSIDE_CHANGE_NAME,
      madeBy: how.by,
    })
    for (const d of differences) await changes.item(changeId, itemOf(d))
    return { taken: false, differences, changeId }
  })
}

/**
 * Story 549: a site listing its tables' rows for the first time, at the upgrade, takes them
 * as they are and records nothing; the next change a person makes carries them whole.
 * Answers the differences left to record.
 */
async function takeTableRowsQuietly(
  db: Db,
  differences: SiteFileDifference[],
): Promise<SiteFileDifference[]> {
  if (!knowsTableOwners(db) || (await readKeyValue(db, TABLE_ROWS_TAKEN)) !== undefined)
    return differences
  const rows = differences.filter((d) => isTableRowsFile(d.path))
  await new SiteFileRepository(db).set(rows.map((d) => [d.path, d.after] as const))
  await writeKeyValue(db, TABLE_ROWS_TAKEN, '1')
  if (rows.some((d) => d.after !== null)) await writeKeyValue(db, SETTINGS_LEVELLING, '1')
  return differences.filter((d) => !isTableRowsFile(d.path))
}

/**
 * Story 549: rows the site's code wrote in a table made here since the list last held them,
 * recorded as a change made outside the back office, as a person's edit opens. Nothing until
 * the list has been taken.
 */
export async function recordTableRows(db: Db, by: string): Promise<string | undefined> {
  if (!knowsTableOwners(db)) return undefined
  return db.transaction(async (tx) => {
    const now = new Map<string, string>()
    for (const path of tableRowsPaths(tx)) {
      const text = await databaseFileText(tx, path)
      if (text !== null && isListedSiteFile(path, text)) now.set(path, text)
    }
    const all = await differencesFrom(tx, now)
    if (all === undefined) return undefined
    const differences = await takeTableRowsQuietly(
      tx,
      all.filter((d) => isTableRowsFile(d.path)),
    )
    if (differences.length === 0) return undefined
    const changes = new ChangeRepository(tx)
    const changeId = await changes.begin({ kind: 'outside', name: OUTSIDE_CHANGE_NAME, madeBy: by })
    for (const d of differences) await changes.item(changeId, itemOf(d))
    return changeId
  })
}

/** Reconciles under the schema lock, as the start-up sync holds it. */
export const reconcileSiteFilesLocked = (
  db: Db,
  source: SiteFileSource,
  how: { run?: string; by: string },
) => db.locks.withLock(Locks.Schema, () => reconcileSiteFiles(db, source, how))
