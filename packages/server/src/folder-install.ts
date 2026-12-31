/**
 * Story 1220: packages installed in the site's own folders, by one process at a time. It loads
 * nothing of the server, for `crombolo start` to use before there is one.
 */
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { reached } from '@crombolo/core'
import { writeFileAtomic } from './atomic-write.ts'
import { installFrozen, TRIAL_LIMIT_MS } from './package-trial.ts'
import { packagesWait, waitFile } from './packages-wait.ts'
import { AT_WORK_ELSEWHERE_MS, stillAtWork, type WorkMark, workMark } from './work-mark.ts'

const lockFile = (siteDir: string) => join(siteDir, '.crombolo', 'installing.json')

type Held = WorkMark & { id: string }

function heldBy(siteDir: string): Held | undefined {
  try {
    return JSON.parse(readFileSync(lockFile(siteDir), 'utf8')) as Held
  } catch {
    return undefined
  }
}

/** Takes the folder for one install at a time, whichever process asks; undefined where another has it. */
function takeFolder(siteDir: string): (() => void) | undefined {
  const file = lockFile(siteDir)
  mkdirSync(dirname(file), { recursive: true })
  const id = crypto.randomUUID()
  const mark = () => `${JSON.stringify({ ...workMark(), id })}\n`
  const take = () => {
    try {
      writeFileSync(file, mark(), { flag: 'wx' })
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      return false
    }
  }
  const left = (held: Held | undefined) =>
    held !== undefined && !stillAtWork(held, AT_WORK_ELSEWHERE_MS)
  if (!take()) {
    if (!left(heldBy(siteDir))) return undefined
    const aside = `${file}.${id}`
    try {
      renameSync(file, aside)
      // Another may have taken it since it was read: that one is put back.
      const moved = JSON.parse(readFileSync(aside, 'utf8')) as Held
      if (!left(moved)) linkSync(aside, file)
    } catch {
      return undefined
    } finally {
      rmSync(aside, { force: true })
    }
    if (!take()) return undefined
  }
  const beat = setInterval(() => writeFileAtomic(file, mark()), AT_WORK_ELSEWHERE_MS / 4)
  beat.unref()
  return () => {
    clearInterval(beat)
    if (heldBy(siteDir)?.id === id) rmSync(file, { force: true })
  }
}

export async function folderFor(
  siteDir: string,
  waitMs: number,
  signal?: AbortSignal,
): Promise<(() => void) | undefined> {
  const until = Date.now() + waitMs
  for (;;) {
    const release = takeFolder(siteDir)
    if (release || Date.now() >= until || signal?.aborted) return release
    await Bun.sleep(100)
  }
}

export interface InstallHow {
  signal?: AbortSignal
  /** How long another install in this folder is waited for. */
  waitMs?: number
  limitMs?: number
}

/** Why the packages of these folders can't be installed, or undefined once all are. */
export async function installFolders(
  siteDir: string,
  folders: readonly string[],
  how: InstallHow,
): Promise<string | undefined> {
  const said: string[] = []
  for (const folder of folders) {
    const dir = join(siteDir, folder)
    // An undo takes away the package.json of what a change added.
    if (!existsSync(join(dir, 'package.json'))) continue
    const failed = await installFrozen(dir, how)
    if (failed) said.push(folder ? `${folder}: ${failed}` : failed)
    await reached('packages:folder')
  }
  return said.length > 0 ? said.join(' ') : undefined
}

/** What `crombolo start` does before it reads the site's code: installs what a stopped server had still to. */
export async function installBeforeStart(
  siteDir: string,
  how: InstallHow = {},
): Promise<string | undefined> {
  if (!packagesWait(siteDir) || packagesWait(siteDir)?.installed) return undefined
  const release = await folderFor(siteDir, how.waitMs ?? TRIAL_LIMIT_MS, how.signal)
  if (!release) return 'Its packages are being installed by another server.'
  try {
    const wait = packagesWait(siteDir)
    if (!wait || wait.installed) return undefined
    const why = await installFolders(siteDir, wait.folders, how)
    if (!why)
      writeFileAtomic(waitFile(siteDir), `${JSON.stringify({ ...wait, installed: true })}\n`)
    return why
  } finally {
    release()
  }
}
