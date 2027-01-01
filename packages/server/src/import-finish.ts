/**
 * What an import does once its content has committed: its files swapped in, its code, its site data
 * and its domains. A plan of it is in the import's folder before the content is written, and the
 * content's transaction notes that there is one, so an import a server stopped in is finished by the
 * next to start, or taken back where its content never committed (story 952).
 * docs/content-transfer.md, "Cut short".
 */
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  ChangeRepository,
  ContentBusyError,
  classifyContention,
  currentSchemaState,
  type Db,
  deleteKeyValue,
  filesNotNeeded,
  LEFT_OUT_PREFIX,
  Locks,
  MediaAccessRepository,
  SERVER_BEHIND,
  SiteFileRepository,
  stayedIn,
  TransferRunRepository,
  writeKeyValue,
  writingIn,
} from '@crombolo/data'
import type { BundleSection, SiteDataTable } from '@crombolo/transfer'
import { writeFileAtomic } from './atomic-write.ts'
import {
  CODE_NEXT_DIR,
  type CodeFile,
  type CodeInstall,
  installCode,
} from './bundle-code-install.ts'
import { restoreMedia } from './bundle-media-files.ts'
import {
  announceFiles,
  type CopiedFiles,
  inBundle,
  NEXT_DIR,
  placeInSite,
  promoteStaged,
  RUN_BACKUP_DIR,
  type SettledFiles,
  settleStaged,
  swapBegun,
  swappedSections,
  swapStaged,
} from './bundle-sections.ts'
import type { CromboloConfig } from './config.ts'
import { failedAfter, whoFinishes } from './cut-short-words.ts'
import { syncDomainsFile } from './domains.ts'
import { beforeFilesRead } from './import-first.ts'
import {
  beforeLeftOut,
  CLEARED,
  type ImportToFinish,
  importsToFinish,
  LEFT_OUT,
  NOTE,
  notedFor,
  noteFilesIn,
  notesUnder,
} from './import-notes.ts'
import { type NotedImport, overtakenBy, overtakes } from './import-overtaken.ts'
import { logger } from './logging.ts'
import { mediaStoreFor } from './media-files.ts'
import type { MediaStore } from './media-store.ts'
import { filesAt } from './revert-files.ts'
import { RevertProgress } from './revert-progress.ts'
import { FilesHeldBackError, filesHeldBack } from './schema-follow.ts'
import { publishSchema } from './schema-store.ts'
import { openSecret, sealSecret } from './secrets.ts'
import { applySiteData, type SiteDataApplied } from './site-data.ts'
import { siteFileSourceFor } from './site-file-source.ts'
import {
  cancelExpected,
  markRunPending,
  reconcileSiteFiles,
  type SiteFileSource,
} from './site-files.ts'
import { beforeUndo, leftOut, wentIn } from './undo-unfinished.ts'
import { isThisProcess, stillAtWork, type WorkMark, workMark } from './work-mark.ts'
import { fileHash, noteWritten, writtenBy } from './written-files.ts'

export {
  type ImportToFinish,
  importsToFinish,
  isToFinish,
  neverWhole,
  noteImport,
} from './import-notes.ts'

const log = logger('transfer')

const PLAN_FILE = 'importing.json'
const SITE_DATA_FILE = 'site-data.sealed'
const PENDING = 'pending-'
/** What an import's folder holds only until it is put in. */
const STAGED_DIRS = [NEXT_DIR, CODE_NEXT_DIR]

export interface ImportPlan {
  /** Missing once whoever was at it gave up. */
  by?: WorkMark
  /** What the import is called: its package and version. */
  label: string
  /** The sections whose files are swapped in, and those that differ, to be told of. */
  sections: BundleSection[]
  changed: BundleSection[]
  code: CodeFile[]
  siteData: boolean
  /** The site's own domains are bound again to the pages now in its tree. */
  domains: boolean
  /** The media files it placed that the site hadn't got. */
  placed: string[]
  /** A whole replace, and the site's folders as they were copied; missing before 0.118.0 (story 1284). */
  replace?: boolean
  copied?: CopiedFiles
  /** The files changed since that stay, by path in the site. */
  stayed?: string[]
  /** Where the definitions were, on a site that keeps them in a store. */
  schemaDir?: string
}

const planFile = (dir: string) => join(dir, PLAN_FILE)

function readPlan(dir: string): ImportPlan | undefined {
  try {
    return JSON.parse(readFileSync(planFile(dir), 'utf8')) as ImportPlan
  } catch {
    return undefined
  }
}

const writePlan = (dir: string, plan: ImportPlan) =>
  writeFileAtomic(planFile(dir), JSON.stringify(plan))

/** Keeps the plan in the import's folder, before anything outside that folder is written. */
export function planImport(
  config: CromboloConfig,
  dir: string,
  plan: Omit<ImportPlan, 'by' | 'siteData'>,
  siteData: readonly SiteDataTable[] | undefined,
): void {
  if (siteData) {
    const file = join(dir, SITE_DATA_FILE)
    const rows = JSON.stringify(siteData)
    const { secretKey } = config
    writeFileSync(file, secretKey ? sealSecret(rows, secretKey) : rows, { mode: 0o600 })
    chmodSync(file, 0o600)
  }
  writePlan(dir, { ...plan, by: workMark(), siteData: siteData !== undefined })
}

/** Keeps in the import's folder what changed in the site's since it copied them. */
export function noteSettled(
  dir: string,
  settled: Pick<SettledFiles, 'copied' | 'stayed'>,
): string[] {
  const plan = readPlan(dir)
  const stayed = [...new Set([...(plan?.stayed ?? []), ...settled.stayed])].sort()
  if (plan) writePlan(dir, { ...plan, copied: settled.copied, stayed })
  return stayed
}

/** What the log and the import's answer say of files that stayed. */
export const importStayed = (run: string, files: readonly string[]): string =>
  `Changed while the import ${run} wasn’t finished, and left as they are: ${files.join(', ')}.`

export const importCutShort = (run: string, here = true): string =>
  `The import ${run} was cut short: its content is in, and not all of its files. ${whoFinishes(here, run)}`

const importLeft = (run: string, folder: string): string =>
  `The import ${run} was cut short: its content is in, and not all of its files. Keep the folder .crombolo/transfer/${folder}: a server started with it finishes the import.`

const importOvertaken = (run: string): string =>
  `The import ${run} was cut short, and a later one has put in all it would have.`

const importUndone = (run: string): string =>
  `The import ${run} was cut short, and has been reverted since.`

const importBeingFinished = (run: string): string =>
  `the files of the import ${run} are still being put in place. Try again in a moment.`

const importFilesGone = (run: string): string =>
  `the import ${run} was cut short, and its files aren’t on this server. Import the same package again, or revert the import.`

export const importCleared = (run: string): string =>
  `The import ${run}, which was cut short, has nothing left to finish: this one put in all it would have.`

const runsDir = (config: CromboloConfig) => join(config.siteDir, RUN_BACKUP_DIR)

/** The import's folder: the run's, or as it was staged where that never took its place. */
function folderOf(config: CromboloConfig, { run, dir }: ImportToFinish): string | undefined {
  return [run, dir]
    .map((name) => join(runsDir(config), name))
    .find((at) => existsSync(planFile(at)))
}

export interface ImportFinished {
  /** The import's folder, now the run's. */
  kept: string
  code?: CodeInstall
  siteData?: SiteDataApplied
  /** Story 1295: the imports cut short before it that have nothing left to finish. */
  cleared: string[]
  /** Story 1284: the files changed since it copied them, which stay as they are. */
  stayed: string[]
}

export interface SwappedImport {
  kept: string
  plan: ImportPlan
  progress: RevertProgress
  stayed: string[]
}

/** The part done under the schema lock: its folder, its files and the site's list of them. */
export async function swapImport(
  db: Db,
  config: CromboloConfig,
  toFinish: ImportToFinish,
): Promise<SwappedImport | undefined> {
  const { run } = toFinish
  const found = folderOf(config, toFinish)
  const plan = found && readPlan(found)
  if (!found || !plan) return undefined
  const kept = found === join(runsDir(config), run) ? found : promoteStaged(config, found, run)
  const progress = new RevertProgress(kept, run, 'import:step')
  const source = await siteFileSourceFor(db, config)
  const stayed = await settledFiles(db, config, source, { kept, plan, progress })
  await swapStaged(config, kept, plan.sections, progress)
  if (plan.sections.length > 0) {
    if (plan.sections.includes('schema') && config.schemaStore)
      await publishSchema(config.schemaStore, config.schemaDir)
    await announceFiles(db, config, plan.changed)
  }
  // Story 493: the files it wrote are its change's, and it names the list it left.
  await reconcileSiteFiles(db, source, { run, by: config.nodeId })
  if (stayed.length > 0) {
    await new ChangeRepository(db).stayed(run, stayed.map(inBundle))
    log.warning('{said}', { said: importStayed(run, stayed) })
  }
  await noteFilesIn(db, run)
  // Story 685: so are those that land with the restart, the code it brings.
  await markRunPending(db, run)
  // Story 690: an import expected for another bundle waits no longer.
  await cancelExpected(db, config.nodeId)
  return { kept, plan, progress, stayed }
}

/**
 * Story 1284: what was changed in the site's folders since they were copied goes into the staged
 * ones, until the first of them is moved; answers what stays of it.
 */
async function settledFiles(
  db: Db,
  config: CromboloConfig,
  source: SiteFileSource,
  { kept, plan, progress }: { kept: string; plan: ImportPlan; progress: RevertProgress },
): Promise<string[]> {
  let stayed = plan.stayed ?? []
  const { sections, copied, replace = false } = plan
  if (sections.length === 0 || swapBegun(kept, sections, progress)) return stayed
  const settle = async () => {
    const settled = settleStaged(config, kept, sections, { copied, replace })
    // Whoever made them has a change of their own, not this import's.
    if (settled.changed) await reconcileSiteFiles(db, source, { by: config.nodeId, whole: true })
    noteWritten(kept, 'files', settled.files)
    stayed = noteSettled(kept, settled)
  }
  // Settled again where it was stopped before any folder went: more may have changed.
  if (progress.has('wrote files')) await settle()
  else await progress.step('wrote files', settle)
  return stayed
}

/** The rest, not under the lock: installing the site's packages can take minutes. */
export async function finishImport(
  db: Db,
  config: CromboloConfig,
  run: string,
  { kept, plan, progress, stayed }: SwappedImport,
): Promise<ImportFinished> {
  const code =
    plan.code.length > 0
      ? await installCode(config, kept, plan.code, plan.label, progress)
      : undefined
  // On the owners' own connections, so after crombolo's transaction rather than
  // in it: each owner is replaced in a transaction of its own.
  const sealed = join(kept, SITE_DATA_FILE)
  let siteData: SiteDataApplied | undefined
  if (plan.siteData)
    await progress.step('site data', async () => {
      const text = readFileSync(sealed, 'utf8')
      const rows = text.startsWith('[') ? text : openSecret(text, config.secretKey ?? '')
      siteData = await applySiteData(db, config, JSON.parse(rows) as SiteDataTable[])
    })
  rmSync(sealed, { force: true })
  // Domains belong to where the site runs, never to the file: rebound by the
  // site's own `domains.ts` onto the pages now in its tree.
  if (plan.domains) await syncDomainsFile(db, config.siteDir)
  const cleared = await closeImport(db, config, run)
  rmSync(planFile(kept), { force: true })
  progress.over()
  return { kept, cleared, stayed, ...(code ? { code } : {}), ...(siteData ? { siteData } : {}) }
}

/** Ends an import that is whole, and each cut short before it that it overtakes, by run. */
async function closeImport(db: Db, config: CromboloConfig, run: string): Promise<string[]> {
  const overtaken = async (from: Db) => {
    const noted = await withBundles(from, await importsToFinish(from))
    const own = noted.find((one) => one.run === run)
    return own ? noted.filter((one) => overtakes(own, one)) : []
  }
  if ((await overtaken(db)).length === 0) {
    await deleteKeyValue(db, NOTE + run)
    return []
  }
  // Under the lock a finish begins in: none of them begins one meanwhile.
  return db.locks.withLock(Locks.Schema, async () => {
    const cleared = await db.transaction(async (tx) => {
      const over = await overtaken(tx)
      for (const one of over) {
        await endUnfinished(tx, config, one, run)
      }
      await deleteKeyValue(tx, NOTE + run)
      return over.map((one) => one.run)
    })
    for (const one of cleared)
      log.warning('{said}', { said: importCleared(one), run: one, by: run })
    await tidyCleared(db, config)
    return cleared
  })
}

/** A note of a release before 0.118.0 doesn't say which bundle it is of; its run does. */
const withBundles = (db: Db, noted: ImportToFinish[]): Promise<ImportToFinish[]> =>
  Promise.all(
    noted.map(async (one) => {
      const bundle = one.bundle ?? (await new TransferRunRepository(db).byId(one.run))?.bundleId
      return bundle ? { ...one, bundle } : one
    }),
  )

/**
 * Takes out of each cleared import's folder what it would have put in, keeping what its undo needs.
 * One whose folder isn't on this server is remembered, as the folder may come back.
 */
export async function tidyCleared(db: Db, config: CromboloConfig): Promise<void> {
  for (const one of await notesUnder(db, CLEARED)) {
    const found = folderOf(config, one)
    const plan = found ? readPlan(found) : undefined
    if (!found || (plan?.by && stillAtWork(plan.by))) continue
    const kept =
      found === join(runsDir(config), one.run) ? found : promoteStaged(config, found, one.run)
    for (const name of [...STAGED_DIRS, SITE_DATA_FILE, PLAN_FILE])
      rmSync(join(kept, name), { recursive: true, force: true })
    await deleteKeyValue(db, CLEARED + one.run)
  }
}

/** Thrown where an import is still being finished as it is to be undone. */
export class StillFinishingError extends ContentBusyError {
  constructor() {
    super('lockTimeout')
  }
}

/**
 * Story 1322: leaves an import that isn't whole as its undo can take it, under the schema lock:
 * in its own folder, and its files either all in or none of them.
 */
export async function readyToUndo(db: Db, config: CromboloConfig, run: string): Promise<void> {
  const noted = await notedFor(db, run)
  const found = noted ? folderOf(config, noted) : undefined
  const plan = found ? readPlan(found) : undefined
  const own = join(runsDir(config), run)
  const first = beforeUndo({
    noted: noted !== undefined,
    atWork: Boolean(plan?.by && stillAtWork(plan.by)),
    swaps: Boolean(plan?.sections.length),
    // With its types in the database it goes in whole too: what takes files out takes those out.
    begun:
      noted?.definitionsOut !== undefined || (found === own && new RevertProgress(own, run).begun),
    swapped: swappedSections(config, run).length > 0,
  })
  if (first === 'wait') throw new StillFinishingError()
  if (!noted || !found || !plan) return
  // What it kept to put back is looked for in the run's own folder.
  if (found !== own) promoteStaged(config, found, run)
  if (first === 'swap')
    await swapImport(db, plan.schemaDir ? { ...config, schemaDir: plan.schemaDir } : config, noted)
}

/**
 * Ends an import that isn't whole and never will be. Its change then names no file that it didn't
 * put here, so another site can take it. `by` is the later import that ends it, if one does.
 */
async function endUnfinished(
  tx: Db,
  config: CromboloConfig,
  one: ImportToFinish,
  by?: string,
): Promise<void> {
  const { run } = one
  const dir = folderOf(config, one)
  const files = new SiteFileRepository(tx)
  const listed = (await files.treeOf(run)) !== undefined
  const changes = new ChangeRepository(tx)
  const progress = new RevertProgress(dir ?? '', dir ? run : undefined)
  const later = new Set(
    by ? (await changes.itemsOf(by, { pages: true })).map(({ path }) => path) : [],
  )
  const swapped = swappedSections(config, run).length > 0
  const never = (await changes.itemsOf(run, { pages: true })).filter((item) => {
    const { path } = item
    const at =
      path.startsWith(LEFT_OUT_PREFIX) && stayedIn(item) === undefined
        ? placeInSite(path.slice(LEFT_OUT_PREFIX.length))
        : undefined
    return (
      at !== undefined &&
      !wentIn({
        part: at.part,
        folder: dir !== undefined,
        listed,
        done: at.part === 'code' ? progress.has('put code') : swapped,
        left: dir ? writtenBy(dir, at.part)?.[at.path]?.after : undefined,
        now: fileHash(join(config.siteDir, at.path)),
        later: later.has(path),
      })
    )
  })
  await changes.withoutItems(
    run,
    never.map(({ path }) => path),
  )
  if (!listed) await files.stamp(run)
  await writeKeyValue(tx, CLEARED + run, JSON.stringify(one))
  await deleteKeyValue(tx, NOTE + run)
}

/** Ends an import in the transaction that undoes it, and remembers what never went in. */
export async function clearUndone(tx: Db, config: CromboloConfig, run: string): Promise<void> {
  const noted = await notedFor(tx, run)
  if (!noted) return
  const found = folderOf(config, noted)
  const plan = found ? readPlan(found) : undefined
  const left = leftOut(
    found && plan
      ? {
          swaps: plan.sections.length > 0,
          swapped: swappedSections(config, run).length > 0,
          code: plan.code.length > 0,
          coded: new RevertProgress(found, run).has('installed code'),
          siteData: plan.siteData,
        }
      : undefined,
  )
  if (left) await writeKeyValue(tx, LEFT_OUT + run, run)
  await endUnfinished(tx, config, { ...noted, undone: true })
}

/** An undo by a release before 0.118.0 left the import's note: it is cleared now. */
async function clearUndoneBefore(db: Db, config: CromboloConfig): Promise<void> {
  const runs = new TransferRunRepository(db)
  const undone = async (run: string) => (await runs.byId(run))?.status === 'reverted'
  for (const { run } of await importsToFinish(db)) {
    if (!(await undone(run))) continue
    await db.locks.withLock(Locks.Schema, async () => {
      if (await undone(run)) await db.transaction((tx) => clearUndone(tx, config, run))
    })
  }
}

/** Lets another take up an import this process couldn't finish. */
export function leaveImport(config: CromboloConfig, toFinish: ImportToFinish): void {
  const dir = folderOf(config, toFinish)
  const plan = dir && readPlan(dir)
  // Another took it up where this one's lock was lost.
  if (!dir || !plan || (plan.by && !isThisProcess(plan.by))) return
  const { by: _, ...rest } = plan
  writePlan(dir, rest)
}

/** Takes back the media an import placed whose content never committed, and its folder. */
async function takeBack(
  db: Db,
  store: MediaStore,
  dir: string,
  placed: readonly string[],
): Promise<void> {
  const access = new MediaAccessRepository(db)
  for (const key of placed) {
    const [unneeded] = await filesNotNeeded(db, [`/media/${key}`])
    if (unneeded && !(await access.inAnyValue(key))) await store.delete(key).catch(() => {})
  }
  await restoreMedia(store, dir)
  rmSync(dir, { recursive: true, force: true })
}

/** Puts an import's files in under a lock taken anew, unless another has, or is at it. */
const takeUp = (db: Db, config: CromboloConfig, toFinish: ImportToFinish, own = false) =>
  db.locks.withLock(Locks.Schema, async () => {
    // Another may have finished it while this waited for the lock.
    const noted = await withBundles(db, await importsToFinish(db))
    if (!noted.some((one) => one.run === toFinish.run)) return undefined
    // The later one's files stay: it clears this one once it is whole.
    if (overtakenBy(noted, toFinish.run)) return undefined
    const at = folderOf(config, toFinish)
    const plan = at && readPlan(at)
    if (!at || !plan) return undefined
    if (plan.by && stillAtWork(plan.by) && !(own && isThisProcess(plan.by))) return undefined
    const held =
      plan.sections.length > 0
        ? await heldBeside(db, config, (one) => one.run === toFinish.run)
        : undefined
    if (held) throw new FilesHeldBackError(held, await currentSchemaState(db))
    writePlan(at, { ...plan, by: workMark() })
    return swapImport(db, config, toFinish)
  })

const WAIT_TRIES = 5

/**
 * Puts in the files of each import left unfinished whose folder is here, before anybody looks at
 * what the site has: until then its types are in the database alone (story 1284), and the site's own
 * files may be in that import's folder alone (story 1322). Answers why it can't, if so. The caller
 * holds `Schema`, so no other import of this process is at it.
 */
export async function wholeFolders(
  db: Db,
  config: CromboloConfig,
  /** An import about to begin: what it puts in itself needn't go in first. */
  next?: Omit<NotedImport, 'run' | 'at'>,
  tries = WAIT_TRIES,
): Promise<string | undefined> {
  const noted = await withBundles(db, await importsToFinish(db))
  /** One stopped as it swapped the folders goes in all the same. */
  const coveredBy = (one: ImportToFinish) =>
    next !== undefined &&
    covering(next)(one) &&
    !new RevertProgress(join(runsDir(config), one.run), one.run).begun
  for (const one of noted) {
    const dir = folderOf(config, one)
    const plan = dir ? readPlan(dir) : undefined
    const swaps = plan?.sections ?? []
    const first = beforeFilesRead({
      overtaken: overtakenBy(noted, one.run) || coveredBy(one),
      definitionsOut:
        one.definitionsOut !== undefined ||
        swaps.some((section) => section === 'schema' || section === 'components'),
      here: plan !== undefined,
      swapped: swaps.length === 0 || swappedSections(config, one.run).length > 0,
      elsewhere: Boolean(plan?.by && !isThisProcess(plan.by) && stillAtWork(plan.by)),
    })
    if (first === 'go') continue
    if (first === 'refuse') return importFilesGone(one.run)
    if (first === 'wait' || writingIn(db)) {
      if (tries <= 1 || writingIn(db)) return importBeingFinished(one.run)
      await Bun.sleep(50)
      return wholeFolders(db, config, next, tries - 1)
    }
    const there = plan?.schemaDir ? { ...config, schemaDir: plan.schemaDir } : config
    try {
      await takeUp(db, there, one, true)
    } catch (error) {
      if (error instanceof FilesHeldBackError) return error.message
      throw error
    } finally {
      leaveImport(config, one)
    }
  }
  return undefined
}

/** Why types that an import brought aren't in the site's files yet, for whoever found them missing. */
export async function typesComing(db: Db, config: CromboloConfig): Promise<string | undefined> {
  const noted = await importsToFinish(db)
  const one = noted.find(({ run, definitionsOut }) => definitionsOut && !overtakenBy(noted, run))
  if (!one) return undefined
  const words = folderOf(config, one) ? importBeingFinished(one.run) : importFilesGone(one.run)
  return filesHeldBack(config) ?? `Nothing was changed: ${words}`
}

/**
 * Why this server's files are held back, other than that the types of these imports aren't in them:
 * to put those in, or to take them out again, is what brings the files up to date.
 */
export async function heldBeside(
  db: Db,
  config: CromboloConfig,
  these: (one: ImportToFinish) => boolean,
): Promise<string | undefined> {
  const held = filesHeldBack(config)
  if (held !== SERVER_BEHIND) return held
  const out = (await importsToFinish(db)).filter((one) => one.definitionsOut)
  if (!out.every(these)) return held
  // With none out the files may be up to date already, and the next look at them will say so.
  const wanted = out[0]?.definitionsOut ?? (await currentSchemaState(db))
  if (filesAt(config, wanted)) return undefined
  const before = out.length === 0 ? await beforeLeftOut(db) : undefined
  return before && filesAt(config, before) ? undefined : held
}

/** Whether `next`, an import about to begin, would put in all that an earlier one has left. */
export const covering =
  (next: Omit<NotedImport, 'run' | 'at'>) =>
  (one: NotedImport): boolean =>
    overtakes({ ...next, run: '', at: '9999' }, one)

export interface FailedImport {
  /** The database hasn't got its content: what it placed can go. */
  tidy?: true
  /** Its content is in, and now its files are. */
  swapped?: Awaited<ReturnType<typeof swapImport>>
  error: unknown
}

/**
 * What became of an import that failed. Where its content is in all the same, as when its lock or
 * its connection was lost, it is finished here: only this process may have its folder. Failing
 * that, or where the database can't be asked, its folder and its media are left for a server that
 * starts with them.
 */
export async function afterFailure(
  db: Db,
  config: CromboloConfig,
  { dir, committed }: { dir: string; committed: boolean },
  error: unknown,
): Promise<FailedImport> {
  let noted: ImportToFinish | undefined
  let cleared: ImportToFinish | undefined
  try {
    noted = (await importsToFinish(db)).find((one) => one.dir === dir)
    cleared = (await notesUnder(db, CLEARED)).find((one) => one.dir === dir)
  } catch {
    leaveImport(config, { run: '', dir, at: '' })
    return { error }
  }
  if (!noted && cleared) {
    leaveImport(config, cleared)
    const words = cleared.undone ? importUndone(cleared.run) : importOvertaken(cleared.run)
    return { error: failedAfter(error, words) }
  }
  if (!noted) return committed ? { error } : { tidy: true, error }
  if (!committed || classifyContention(error) === 'heldTooLong')
    try {
      const swapped = await takeUp(db, config, noted, true)
      if (swapped) return { swapped, error }
    } catch (again) {
      log.error('The import {run} could not be finished: {error}', {
        run: noted.run,
        error: String(again),
      })
    }
  leaveImport(config, noted)
  const folder = basename(folderOf(config, noted) ?? noted.run)
  return { error: failedAfter(error, importLeft(noted.run, folder)) }
}

/**
 * Finishes each import a server stopped in after its content committed, and takes back each whose
 * content never did. One whose folder isn't on this server is left for the one that has it, and said.
 */
export async function finishImports(db: Db, config: CromboloConfig): Promise<string[]> {
  const finished: string[] = []
  await clearUndoneBefore(db, config)
  await tidyCleared(db, config)
  for (const toFinish of await importsToFinish(db)) {
    const { run } = toFinish
    const dir = folderOf(config, toFinish)
    const plan = dir && readPlan(dir)
    if (!plan) {
      log.error(
        'The import {run} was cut short, and its files aren’t on this server: .crombolo/transfer/{run} is missing.',
        { run },
      )
      continue
    }
    if (plan.by && stillAtWork(plan.by)) continue
    const there = plan.schemaDir ? { ...config, schemaDir: plan.schemaDir } : config
    try {
      const swapped = await takeUp(db, there, toFinish)
      if (!swapped) continue
      await finishImport(db, there, run, swapped)
    } catch (error) {
      leaveImport(config, toFinish)
      throw error
    }
    log.warning('The import {run}, which was cut short, is finished.', { run })
    finished.push(run)
  }
  await takeBackImports(db, config)
  return finished
}

async function takeBackImports(db: Db, config: CromboloConfig): Promise<void> {
  const root = runsDir(config)
  if (!existsSync(root)) return
  for (const name of readdirSync(root)) {
    const dir = join(root, name)
    const plan = name.startsWith(PENDING) ? readPlan(dir) : undefined
    if (!plan || (plan.by && stillAtWork(plan.by))) continue
    // Its transaction holds this lock until it has committed or not.
    await db.locks.withLock(Locks.Schema, async () => {
      if ((await importsToFinish(db)).some((one) => one.dir === name)) return
      if (!existsSync(dir)) return
      await takeBack(db, await mediaStoreFor(config), dir, plan.placed)
      log.warning('An import that was cut short before its content was in is taken back.')
    })
  }
}

/** The imports that were cut short and that nobody is finishing. */
export async function importsCutShort(
  db: Db,
  config: CromboloConfig,
): Promise<Array<{ run: string; here: boolean }>> {
  return (await importsToFinish(db)).flatMap((toFinish) => {
    const dir = folderOf(config, toFinish)
    const plan = dir ? readPlan(dir) : undefined
    if (plan?.by && stillAtWork(plan.by)) return []
    return [{ run: toFinish.run, here: plan !== undefined }]
  })
}
