/**
 * The code a bundle carries, installed into the site it is applied to (story
 * 241), which story 192 left to a host. Each file under `code/` lands at its site
 * path, what it replaces is kept under the run, and a changed `package.json` or
 * `bun.lock` is installed from the lockfile with no install scripts. The server
 * loads code at boot, so the change waits for `crombolo restart`.
 * `docs/bundles.md`, "A site's bundle with code".
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { CODE_DIR, EXTENSION_ROOTS_DIR } from '@crombolo/transfer'
import { writeFileAtomic } from './atomic-write.ts'
import type { CarriedSections, FileAction, FileSaid, SectionFile } from './bundle-sections.ts'
import { RUN_BACKUP_DIR } from './bundle-sections.ts'
import type { CromboloConfig } from './config.ts'
import { markRestartPending } from './restart-pending.ts'
import type { RevertProgress } from './revert-progress.ts'
import {
  type FileBack,
  type FilePlace,
  type FilesTold,
  fileHash,
  filesTold,
  notePutBack,
  noteWritten,
  putFilesBack,
  textHash,
  writtenBy,
} from './written-files.ts'

/** Where a run keeps the code it replaced, and what it did to each file. */
const CODE_RUN_DIR = 'code'
const CODE_RECORD = 'code.json'
/** The code an import brings, until it is in place. */
export const CODE_NEXT_DIR = 'code-next'
/** The code a revert took out, for a revert of that (story 957). */
const CODE_REVERTED_DIR = 'code-reverted'
const DEPENDENCY_FILES = new Set(['package.json', 'bun.lock'])

/** A file of the site a run brings, by its path in it. */
export interface CodeFile {
  path: string
  action: FileAction
}

interface CodeRecord {
  files: CodeFile[]
  /** Whether the site's own dependencies were installed, and so are again on a revert. */
  installed: boolean
}

export interface CodeInstall {
  written: string[]
  replaced: string[]
  /** Whether `bun install` ran, because the dependencies changed. */
  installed: boolean
  problems: string[]
}

const sitePath = (path: string) => path.slice(`${CODE_DIR}/`.length)

function actionFor(target: string, bytes: Uint8Array): FileAction {
  if (!existsSync(target)) return 'create'
  return Buffer.from(readFileSync(target)).equals(Buffer.from(bytes)) ? 'unchanged' : 'overwrite'
}

const bytesOf = (carried: CarriedSections, path: string): Uint8Array => {
  const file = carried.files.get(path)
  if (!file) throw new Error(`${path} is declared but was not read`)
  return new Uint8Array(readFileSync(file))
}

/** Read-only: what installing the bundle's code here would do, file by file; none where the host delivers it. */
export const planCode = (config: CromboloConfig, carried: CarriedSections): SectionFile[] =>
  config.codeFromHost ? [] : codeHere(config, carried)

/** Each file of the bundle's code against the site's, whether or not an import would write it. */
export function codeHere(
  config: Pick<CromboloConfig, 'siteDir'>,
  carried: CarriedSections,
): SectionFile[] {
  return (carried.carries.code ?? []).map((path) => {
    const target = join(config.siteDir, sitePath(path))
    return { path, target, action: actionFor(target, bytesOf(carried, path)) }
  })
}

/** The files installing it would change; none means the site already runs this code. */
export const codeChanges = (plan: readonly SectionFile[]): SectionFile[] =>
  plan.filter((file) => file.action !== 'unchanged')

/** `bun install` from the site's lockfile, running no package's install scripts. */
async function installFromLockfile(dir: string): Promise<string | undefined> {
  const run = Bun.spawn([process.execPath, 'install', '--frozen-lockfile', '--ignore-scripts'], {
    cwd: dir,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err, code] = await Promise.all([
    new Response(run.stdout).text(),
    new Response(run.stderr).text(),
    run.exited,
  ])
  if (code === 0) return undefined
  const tail = `${err}\n${out}`.trim().split('\n').slice(-5).join(' / ')
  return `the install from its bun.lock failed: ${tail}`
}

/** The extensions' own folders whose packages these files change (story 326). */
const extensionFoldersOf = (files: ReadonlyArray<Pick<CodeFile, 'path'>>): string[] => [
  ...new Set(
    files
      .map(({ path }) => path.split('/'))
      .filter(
        ([dir, id, file, ...deeper]) =>
          dir === EXTENSION_ROOTS_DIR && id && DEPENDENCY_FILES.has(file ?? '') && !deeper.length,
      )
      .map(([dir, id]) => `${dir}/${id}`),
  ),
]

/** Installs the site's folder, where asked, and each extension's that changed, from its own lockfile. */
async function installFolders(
  config: CromboloConfig,
  files: ReadonlyArray<Pick<CodeFile, 'path'>>,
  site: boolean,
  result: { installed: boolean; problems: string[] },
): Promise<void> {
  // An undo takes away the package.json of an extension the import added.
  const extensions = extensionFoldersOf(files).filter((folder) =>
    existsSync(join(config.siteDir, folder, 'package.json')),
  )
  for (const folder of [...(site ? [''] : []), ...extensions]) {
    const failed = await installFromLockfile(join(config.siteDir, folder))
    if (failed) result.problems.push(folder ? `${folder}/: ${failed}` : failed)
    else result.installed = true
  }
}

/** Copies the code to install into the run's folder, for one cut short to go on from. */
export function stageCode(
  carried: CarriedSections,
  changed: readonly SectionFile[],
  dir: string,
): CodeFile[] {
  return changed.map(({ path, action }) => {
    const to = join(dir, CODE_NEXT_DIR, sitePath(path))
    mkdirSync(dirname(to), { recursive: true })
    writeFileSync(to, bytesOf(carried, path))
    return { path: sitePath(path), action }
  })
}

/**
 * Writes a bundle's staged code into the site, keeping what it replaces under the
 * run's directory, then installs the dependencies when they changed. Run after
 * the content has committed, as the other sections' swap is.
 */
export async function installCode(
  config: CromboloConfig,
  runDir: string,
  files: readonly CodeFile[],
  label: string,
  progress: RevertProgress,
): Promise<CodeInstall> {
  const result: CodeInstall = { written: [], replaced: [], installed: false, problems: [] }
  const next = join(runDir, CODE_NEXT_DIR)
  const copy = (from: string, to: string) => {
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(from, to)
  }
  for (const { path, action } of files) {
    const target = join(config.siteDir, path)
    result.written.push(target)
    if (action === 'overwrite') result.replaced.push(target)
  }
  const dependencies = files.some(({ path }) => DEPENDENCY_FILES.has(path))
  await progress.step('took code', () => {
    noteWritten(
      runDir,
      'code',
      Object.fromEntries(
        files.map(({ path }) => [
          path,
          { before: fileHash(join(config.siteDir, path)), after: fileHash(join(next, path)) },
        ]),
      ),
    )
    for (const { path } of files) {
      const target = join(config.siteDir, path)
      if (existsSync(target)) copy(target, join(runDir, CODE_RUN_DIR, path))
    }
    const record: CodeRecord = { files: [...files], installed: dependencies }
    writeFileAtomic(join(runDir, CODE_RECORD), `${JSON.stringify(record, null, 2)}\n`)
  })
  await progress.step('put code', () => {
    for (const { path } of files) copy(join(next, path), join(config.siteDir, path))
  })
  await progress.step('installed code', () => installFolders(config, files, dependencies, result))
  rmSync(next, { recursive: true, force: true })
  markRestartPending(config.siteDir, `${label}: ${files.length} code file(s) installed`)
  return result
}

function codeRecord(config: CromboloConfig, runId: string): CodeRecord | undefined {
  const file = join(config.siteDir, RUN_BACKUP_DIR, runId, CODE_RECORD)
  if (!existsSync(file)) return undefined
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as CodeRecord
  } catch {
    return undefined
  }
}

/** Whether a run installed code, so that reverting it changes code too. */
export const installedCode = (config: CromboloConfig, runId: string): boolean =>
  (codeRecord(config, runId)?.files.length ?? 0) > 0

export interface CodeRevert {
  restored: string[]
  removed: string[]
  installed: boolean
  problems: string[]
}

/** Where undoing a run or, `again`, undoing that takes each file of the site's code from. */
function codePlaces(config: CromboloConfig, runId: string, again: boolean) {
  const run = join(config.siteDir, RUN_BACKUP_DIR, runId)
  const [replaced, reverted] = [join(run, CODE_RUN_DIR), join(run, CODE_REVERTED_DIR)]
  return (path: string): FilePlace => ({
    target: join(config.siteDir, path),
    from: join(again ? reverted : replaced, path),
    to: join(again ? replaced : reverted, path),
    root: config.siteDir,
  })
}

/** The code undoing a run, or `again` undoing that, would put back; `said` for a run before 0.118.0. */
export function codeFilesBack(
  config: CromboloConfig,
  runId: string,
  again: boolean,
  said: readonly FileSaid[] = [],
): FileBack[] {
  const placeOf = codePlaces(config, runId, again)
  const written = writtenBy(join(config.siteDir, RUN_BACKUP_DIR, runId), 'code')
  const left = new Map(said.map(({ path, after }) => [path, textHash(after)]))
  const files = written
    ? Object.entries(written).map(([path, { before, after }]) => ({ path, before, left: after }))
    : (codeRecord(config, runId)?.files ?? []).map(({ path, action }) => ({
        path,
        before: again || action === 'overwrite' ? fileHash(placeOf(path).from) : null,
        left: left.get(`site/${path}`),
        // What an undo found gone, undoing that leaves gone.
        ...(again || action === 'overwrite' ? { held: true } : {}),
      }))
  return files.flatMap(({ path, before, left, ...file }) => {
    const { target, from } = placeOf(path)
    if ((before !== null || 'held' in file) && !existsSync(from)) return []
    return [{ path, before, left, now: fileHash(target) }]
  })
}

/**
 * Puts back the code a run replaced, removes what it added, and installs again; or, `again`, puts
 * back what that took out. With nothing told, what was changed since stays (story 1139).
 */
export async function revertCode(
  config: CromboloConfig,
  runId: string,
  again: boolean,
  progress: RevertProgress,
  { put }: Pick<FilesTold, 'put'> = filesTold(codeFilesBack(config, runId, again), undefined),
): Promise<CodeRevert> {
  const result: CodeRevert = { restored: [], removed: [], installed: false, problems: [] }
  if (put.length === 0) return result
  const run = join(config.siteDir, RUN_BACKUP_DIR, runId)
  const placeOf = codePlaces(config, runId, again)
  Object.assign(result, await putFilesBack('code', put, placeOf, progress))
  const site = put.some(({ path }) => DEPENDENCY_FILES.has(path))
  await progress.step('installed code', () => installFolders(config, put, site, result))
  await progress.step('noted code', () => notePutBack(run, 'code', put, placeOf))
  markRestartPending(
    config.siteDir,
    again ? `run ${runId} put back, and its code` : `run ${runId} reverted: its code put back`,
  )
  return result
}
