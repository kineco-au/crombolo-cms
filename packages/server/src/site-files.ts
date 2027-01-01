/**
 * Story 493: the site's files against the list kept of them. Reconciling hashes what is on
 * disk, records each difference with its text before and after, and leaves the list as
 * the disk is: against a run that wrote the files (a bundle's import), or as a change of
 * its own, made outside the back office. Story 685: an import's run stays pending until the
 * next start-up, whose sync puts what it finds in that run's change: the code it brought.
 */
import { isOldLayoutKey } from '@crombolo/core'
import {
  type ChangeItemInput,
  ChangeRepository,
  ChangeSourceRepository,
  type Db,
  deleteKeyValue,
  fileHash,
  isDatabaseFile,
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
import { isDefinitionKey, isMainOnlyKey } from './definition-tree.ts'
import { type FolderDirs, folderHad, noteFolder, sayOnce } from './folder-note.ts'
import { filesWaiting } from './main-files.ts'
import { versionAlone } from './mains-version.ts'
import { type NextForOutside, nextForOutside } from './outside-decisions.ts'
import { knowsTableOwners, tableRowsPaths } from './table-rows-files.ts'

/** What reads Main's files as they are: the workspace schema does. */
export interface SiteFileSource {
  /** The folders its files are in, for what is known of them (story 1245). */
  dirs?: FolderDirs
  /** Whether its files are older than Main's, and say nothing of a change (story 1066). */
  heldBack?(): boolean
  copiedNow(handle?: Db): Promise<Map<string, string>>
  textNow(key: string): Promise<string | null>
}

export const OUTSIDE_CHANGE_NAME = 'Changed outside the back office'

export interface SiteFileDifference {
  path: string
  before: string | null
  after: string | null
  /** The hash of what it was, where that text is lost (story 924): `before` is null then. */
  beforeLost?: string
}

export interface Reconciled {
  /** The list was taken for the first time: nothing is a change. */
  taken: boolean
  differences: SiteFileDifference[]
  /** The change the differences were recorded in, when there were any. */
  changeId?: string
  /** Story 685: that change is a pending import's, not one made outside. */
  pendingRun?: boolean
}

/** The import or install whose files may still arrive, until the next start-up sync (story 685). */
const PENDING_RUN = 'Crombolo.SiteFiles.PendingRun'

/** Marks a run as the one whose files arrive with the next restart. */
export const markRunPending = (db: Db, runId: string) => writeKeyValue(db, PENDING_RUN, runId)

/**
 * The pending run, while its change is still on the site; before it, one expected for an
 * import still to come (story 690), which stays expected until the import fills it.
 */
async function pendingRun(db: Db): Promise<string | undefined> {
  const changes = new ChangeRepository(db)
  const run = await readKeyValue(db, PENDING_RUN)
  if (run !== undefined && (await changes.byId(run))) return run
  return (await changes.expected())?.id
}

/**
 * Story 690: declares the import of a bundle to come, before the restart onto its files:
 * a run named by the bundle's id, which each start-up until the import files what it finds
 * into. One expected for another bundle ends as that import's own change.
 */
export async function expectImport(
  db: Db,
  bundleId: string,
  by: string,
  /** What the import is called, where whoever declares it has read the bundle. */
  label?: string,
): Promise<string> {
  return db.transaction(async (tx) => {
    const changes = new ChangeRepository(tx)
    await endOther(changes, bundleId)
    // What arrives now is this bundle's, not the last import's.
    await clearPendingRun(tx)
    return changes.expect(bundleId, by, label)
  })
}

/** Another bundle's import, expected and not come, is a finished change of its own (story 1119). */
async function endOther(changes: ChangeRepository, bundleId: string): Promise<void> {
  const held = await changes.expected()
  if (held && held.bundleId !== bundleId)
    await changes.finishExpected((await changes.byId(held.id))?.name ?? held.bundleId)
}

/** The bundles these workspaces were staged from. */
export async function bundlesOf(db: Db, workspaceIds: readonly number[]): Promise<string[]> {
  const sources = new ChangeSourceRepository(db)
  const found = await Promise.all(workspaceIds.map((id) => sources.bundleOf(id)))
  return found.filter((bundle) => bundle !== undefined)
}

/**
 * An import written to Main has filled its own by now: any still expected is another's. Where its
 * files go in later than its content did, at `at`, one declared since is still to come.
 */
export const endOtherExpected = (db: Db, at?: string): Promise<void> =>
  db.transaction(async (tx) => {
    const changes = new ChangeRepository(tx)
    const held = await changes.expected()
    if (held && (!at || held.since <= new Date(at))) await endOther(changes, '')
  })

/**
 * Story 1119: these bundles, each staged in a workspace, are published as `changeId`, which takes
 * in what start-ups filed into the run expected for it, and what the next one finds.
 */
export async function importPublishedAs(
  tx: Db,
  bundles: readonly string[],
  changeId: string,
): Promise<void> {
  const changes = new ChangeRepository(tx)
  for (const bundle of bundles)
    if ((await changes.expected())?.bundleId === bundle) await changes.takeExpected(changeId)
    else await endOther(changes, bundle)
  if (bundles.length > 0) await markRunPending(tx, changeId)
}

/**
 * Story 1119: an import with nothing left to stage is published nowhere: the run expected for it is
 * its change, answered by its id where a start-up filed anything into it.
 */
export const importHadNothing = (
  db: Db,
  bundleId: string,
  name: string,
): Promise<string | undefined> =>
  db.transaction(async (tx) => {
    const changes = new ChangeRepository(tx)
    await endOther(changes, bundleId)
    return (await changes.expected()) ? changes.finishExpected(name) : undefined
  })

/**
 * Story 690: an expected import that is not coming. What start-ups filed into its run is a
 * change made outside the back office, as it would have been with nothing expected.
 */
export const cancelExpected = (db: Db, by: string) =>
  db.transaction((tx) => new ChangeRepository(tx).endExpected(OUTSIDE_CHANGE_NAME, by))

/** A reverted run's files are not to come: nothing is pending for it. */
export async function unmarkRunPending(db: Db, runId: string): Promise<void> {
  if ((await readKeyValue(db, PENDING_RUN)) === runId) await deleteKeyValue(db, PENDING_RUN)
}

/** A start-up that does not sync the files still ends the wait: its code is the site's now. */
export const clearPendingRun = (db: Db) => deleteKeyValue(db, PENDING_RUN)

/** Every listed file as the site holds it now, the dictionary and the settings among them. */
export async function siteFilesNow(source: SiteFileSource, db: Db): Promise<Map<string, string>> {
  const files = new Map<string, string>()
  for (const [path, text] of await source.copiedNow())
    if (isListedSiteFile(path, text)) files.set(path, text)
  for (const [path, text] of await databaseFilesNow(db))
    if (isListedSiteFile(path, text)) files.set(path, text)
  // A member type or a workflow is no workspace's to copy, so it is read by itself.
  for (const path of (await new SiteFileRepository(db).list()).keys()) {
    if (files.has(path) || !isMainOnlyKey(path)) continue
    const text = await source.textNow(path)
    if (text !== null && isListedSiteFile(path, text)) files.set(path, text)
  }
  return files
}

/** Set once a site has listed its settings files (story 544). */
const SETTINGS_TAKEN = 'Crombolo.SiteFiles.SettingsTaken'

/** Set once a site has listed the rows of its tables made here (story 549). */
const TABLE_ROWS_TAKEN = 'Crombolo.SiteFiles.TableRowsTaken'

const itemOf = (d: SiteFileDifference): ChangeItemInput => ({
  path: d.path,
  kind:
    d.before === null && !d.beforeLost
      ? 'file-added'
      : d.after === null
        ? 'file-removed'
        : 'file-changed',
  // What it changes can't be told without what it was.
  class: d.beforeLost ? 'breaking' : fileClass(d.path, d.before, d.after),
  before: d.before,
  after: d.after,
  ...(d.beforeLost ? { beforeLost: d.beforeLost } : {}),
})

/** What differs between the list and these files; undefined while the list has not been taken. */
async function differencesFrom(
  db: Db,
  now: ReadonlyMap<string, string>,
  /** Given each file whose text is lost from the list, and is still on the disk as it was. */
  found: (text: string) => void = () => {},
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
    const before = hash === undefined ? null : texts.get(hash)
    const after = now.get(path) ?? null
    if (before === undefined) {
      if (after !== null && fileHash(after) === hash) found(after)
      else differences.push({ path, before: null, after, beforeLost: hash as string })
    } else if (before !== after) differences.push({ path, before, after })
  }
  return differences.sort((a, b) => (a.path < b.path ? -1 : 1))
}

/** What differs between the list and the files now. Reads only. */
export const siteFileDifferences = async (db: Db, source: SiteFileSource) =>
  differencesFrom(db, await siteFilesNow(source, db))

/**
 * Brings the list to the files as they are. `run` is the change that wrote them, which
 * takes the differences as its own and names the tree; with none, they are a change made
 * outside the back office, by `by`. At `start`, a start-up's sync, an import's pending run
 * takes them instead, and is pending no longer. `whole` is an import's or an undo's: the folder is
 * what the site is to be. Otherwise what it only lacks, or has as Main had it, stays (story 1245).
 */
export async function reconcileSiteFiles(
  db: Db,
  source: SiteFileSource,
  how: HowReconciled,
): Promise<Reconciled> {
  return db.locks.withLock(Locks.Schema, () => reconcileLocked(db, source, how))
}

interface HowReconciled {
  run?: string
  by: string
  start?: boolean
  whole?: boolean
}

async function reconcileLocked(
  db: Db,
  source: SiteFileSource,
  how: HowReconciled,
): Promise<Reconciled> {
  if (source.heldBack?.() || (await filesWaiting(db))) return { taken: false, differences: [] }
  // Read before the transaction: the files and the dictionary are read on the site's own connection.
  const now = await siteFilesNow(source, db)
  const { dirs } = source
  const reconciled = await db.transaction(async (tx) => {
    const pending = how.start && !how.run ? await pendingRun(tx) : undefined
    if (how.start) await clearPendingRun(tx)
    const reconciled = await reconcileIn(tx, now, {
      by: how.by,
      run: how.run ?? pending,
      pending: pending !== undefined,
      ...(how.whole || how.run || pending ? {} : { had: dirs && folderHad(dirs), dirs }),
    })
    return pending && reconciled.changeId ? { ...reconciled, pendingRun: true } : reconciled
  })
  if (dirs) noteFolder(dirs, now)
  return reconciled
}

/** Of these, those somebody made in this folder; what it is only behind on is logged. */
async function madeHere(
  files: SiteFileRepository,
  differences: readonly SiteFileDifference[],
  { had, dirs }: { had?: ReadonlyMap<string, string> | undefined; dirs?: FolderDirs | undefined },
): Promise<SiteFileDifference[]> {
  // The sync has said already whether this folder's definitions are Main's, and no folder
  // this release starts on has a file where releases before 0.94 kept them.
  const ofFolder = ({ path }: SiteFileDifference) =>
    !isDatabaseFile(path) && !isDefinitionKey(path) && !isOldLayoutKey(path)
  const wereMains = await files.everHeld(
    differences
      .filter(ofFolder)
      .flatMap(({ path, after }) => (after === null ? [] : [[path, fileHash(after)] as const])),
  )
  const next = (one: SiteFileDifference): NextForOutside =>
    ofFolder(one)
      ? nextForOutside({
          folder: one.after === null ? null : fileHash(one.after),
          main: one.beforeLost ?? (one.before === null ? null : fileHash(one.before)),
          wasMains: wereMains.has(one.path),
          had: had && (had.get(one.path) ?? null),
        })
      : 'record'
  const by = Map.groupBy(differences, next)
  const named = (which: NextForOutside) =>
    by
      .get(which)
      ?.map(({ path }) => path)
      .join(', ')
  const [behind, missing] = [named('behind'), named('missing')]
  if (dirs && behind)
    sayOnce(
      dirs,
      'These files are older here than the site has published, so nothing is recorded of them: {files}. Deploy the site’s files to this server.',
      { files: behind },
    )
  if (dirs && missing)
    sayOnce(
      dirs,
      'The site has these files and this server hasn’t, so nothing is recorded of them: {files}. Deploy the site’s files to this server, or delete them in a workspace.',
      { files: missing },
    )
  return by.get('record') ?? []
}

async function reconcileIn(
  tx: Db,
  now: ReadonlyMap<string, string>,
  how: {
    run?: string | undefined
    by: string
    pending: boolean
    /** Given where the folder may be behind, with what it is known to have had. */
    dirs?: FolderDirs | undefined
    had?: ReadonlyMap<string, string> | undefined
  },
): Promise<Reconciled> {
  const files = new SiteFileRepository(tx)
  // Story 541: a path an earlier release listed and this one does not (0.92's definitions) leaves the list unrecorded.
  const unlisted = [...(await files.list()).keys()].filter((path) => !isListedSiteFile(path, null))
  await files.set(unlisted.map((path) => [path, null] as const))
  const lost: string[] = []
  let differences = await differencesFrom(tx, now, (text) => lost.push(text))
  if (lost.length > 0) await files.keepAgain(lost)
  if (differences === undefined) {
    await files.take(now)
    await writeKeyValue(tx, SETTINGS_TAKEN, '1')
    if (knowsTableOwners(tx)) await writeKeyValue(tx, TABLE_ROWS_TAKEN, '1')
    if (how.run && !how.pending) await files.stamp(how.run)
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
  if (how.dirs) differences = await madeHere(files, differences, how)
  // Story 927: the version a publish or a deploy raised is nobody's change.
  const raised = differences.filter(versionAlone)
  await files.set(raised.map((d) => [d.path, d.after] as const))
  differences = differences.filter((d) => !raised.includes(d))
  const changes = new ChangeRepository(tx)
  if (how.run && !(how.pending && differences.length === 0)) {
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
