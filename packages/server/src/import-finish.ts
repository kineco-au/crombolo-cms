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
  classifyContention,
  currentSchemaState,
  type Db,
  deleteKeyValue,
  filesNotNeeded,
  Locks,
  MediaAccessRepository,
  writeKeyValue,
} from '@crombolo/data'
import type { BundleSection, SiteDataTable } from '@crombolo/transfer'
import { writeFileAtomic } from './atomic-write.ts'
import { type CodeFile, type CodeInstall, installCode } from './bundle-code-install.ts'
import { restoreMedia } from './bundle-media-files.ts'
import { announceFiles, promoteStaged, RUN_BACKUP_DIR, swapStaged } from './bundle-sections.ts'
import type { CromboloConfig } from './config.ts'
import { failedAfter, whoFinishes } from './cut-short-words.ts'
import { syncDomainsFile } from './domains.ts'
import { logger } from './logging.ts'
import { mediaStoreFor } from './media-files.ts'
import type { MediaStore } from './media-store.ts'
import { RevertProgress } from './revert-progress.ts'
import { FilesHeldBackError, filesHeldBack } from './schema-follow.ts'
import { publishSchema } from './schema-store.ts'
import { openSecret, sealSecret } from './secrets.ts'
import { applySiteData, type SiteDataApplied } from './site-data.ts'
import { siteFileSourceFor } from './site-file-source.ts'
import { cancelExpected, markRunPending, reconcileSiteFiles } from './site-files.ts'
import { isThisProcess, stillAtWork, type WorkMark, workMark } from './work-mark.ts'

const log = logger('transfer')

const NOTE = 'Crombolo.ImportToFinish:'
const PLAN_FILE = 'importing.json'
const SITE_DATA_FILE = 'site-data.sealed'
const PENDING = 'pending-'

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

export const importCutShort = (run: string, here = true): string =>
  `The import ${run} was cut short: its content is in, and not all of its files. ${whoFinishes(here, run)}`

const importLeft = (run: string, folder: string): string =>
  `The import ${run} was cut short: its content is in, and not all of its files. Keep the folder .crombolo/transfer/${folder}: a server started with it finishes the import.`

export interface ImportToFinish {
  run: string
  /** Its folder's name until the run's own takes its place. */
  dir: string
  at: string
}

/** Notes it in the transaction of its content. */
export const noteImport = (tx: Db, run: string, dir: string): Promise<void> =>
  writeKeyValue(tx, NOTE + run, JSON.stringify({ run, dir, at: new Date().toISOString() }))

/** The imports whose files, code or site data are not all in place yet, oldest first. */
export async function importsToFinish(db: Db): Promise<ImportToFinish[]> {
  const rows = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', 'like', `${NOTE}%`)
    .execute()
  return rows
    .map(({ value }) => JSON.parse(String(value)) as ImportToFinish)
    .sort((a, b) => a.at.localeCompare(b.at))
}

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
}

/** The part done under the schema lock: its folder, its files and the site's list of them. */
export async function swapImport(
  db: Db,
  config: CromboloConfig,
  toFinish: ImportToFinish,
): Promise<{ kept: string; plan: ImportPlan; progress: RevertProgress } | undefined> {
  const { run } = toFinish
  const found = folderOf(config, toFinish)
  const plan = found && readPlan(found)
  if (!found || !plan) return undefined
  const kept = found === join(runsDir(config), run) ? found : promoteStaged(config, found, run)
  const progress = new RevertProgress(kept, run, 'import:step')
  await swapStaged(config, kept, plan.sections, progress)
  if (plan.sections.length > 0) {
    if (plan.sections.includes('schema') && config.schemaStore)
      await publishSchema(config.schemaStore, config.schemaDir)
    await announceFiles(db, config, plan.changed)
  }
  // Story 493: the files it wrote are its change's, and it names the list it left.
  await reconcileSiteFiles(db, await siteFileSourceFor(db, config), { run, by: config.nodeId })
  // Story 685: so are those that land with the restart, the code it brings.
  await markRunPending(db, run)
  // Story 690: an import expected for another bundle waits no longer.
  await cancelExpected(db, config.nodeId)
  return { kept, plan, progress }
}

/** The rest, not under the lock: installing the site's packages can take minutes. */
export async function finishImport(
  db: Db,
  config: CromboloConfig,
  run: string,
  { kept, plan, progress }: { kept: string; plan: ImportPlan; progress: RevertProgress },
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
  await deleteKeyValue(db, NOTE + run)
  rmSync(planFile(kept), { force: true })
  progress.over()
  return { kept, ...(code ? { code } : {}), ...(siteData ? { siteData } : {}) }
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
    if (!(await importsToFinish(db)).some((one) => one.run === toFinish.run)) return undefined
    const at = folderOf(config, toFinish)
    const plan = at && readPlan(at)
    if (!at || !plan) return undefined
    if (plan.by && stillAtWork(plan.by) && !(own && isThisProcess(plan.by))) return undefined
    const held = plan.sections.length > 0 ? filesHeldBack(config) : undefined
    if (held) throw new FilesHeldBackError(held, await currentSchemaState(db))
    writePlan(at, { ...plan, by: workMark() })
    return swapImport(db, config, toFinish)
  })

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
  try {
    noted = (await importsToFinish(db)).find((one) => one.dir === dir)
  } catch {
    leaveImport(config, { run: '', dir, at: '' })
    return { error }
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
    const swapped = await takeUp(db, there, toFinish)
    if (!swapped) continue
    await finishImport(db, there, run, swapped)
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
