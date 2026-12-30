/**
 * The type checks a server runs itself, in development (stories 214 and 1058): one compiler at a
 * time, and none without room for it under the site's memory limit. docs/writing-components.md,
 * "The development loop".
 */
import { existsSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { type ComponentCheckReport, checkTypes, ownProjects } from './components.ts'
import { logger } from './logging.ts'

/** What a compiler takes on a small site, with some to spare: it peaked at 600 to 645 MB. */
export const TYPE_CHECK_MB = 700

type Checked = ComponentCheckReport['types']

export interface SiteTypesOptions {
  siteDir: string
  /** The site's memory limit and what is free of it; undefined where no limit is known. */
  room?: () => Promise<{ limitMb: number; freeMb: number } | undefined>
}

export interface SiteTypes {
  /** One check, shared with whoever asked for the same files meanwhile; stopped once none want it. */
  check(signal?: AbortSignal): Promise<Checked>
}

const STOPPED: Checked = {
  checked: false,
  problems: [],
  note: 'types were not checked: the check was stopped',
}

/** The files a check reads, by when each was last written. */
async function filesRead(siteDir: string): Promise<string> {
  const beside = new Set(['node_modules', 'content', ...ownProjects(siteDir)])
  const files: string[] = []
  const walk = async (dir: string, skip: ReadonlySet<string>): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.name.startsWith('.') || skip.has(entry.name)) continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) await walk(path, new Set(['node_modules']))
      else if (/\.([cm]?[jt]sx?|json)$/.test(entry.name)) {
        const found = await stat(path).catch(() => undefined)
        if (found) files.push(`${path}:${found.size}:${found.mtimeMs}`)
      }
    }
  }
  await walk(siteDir, beside)
  return files.sort().join('\n')
}

interface Running {
  files: string
  asked: number
  stop: AbortController
  result: Promise<Checked>
}

export function createSiteTypes(options: SiteTypesOptions): SiteTypes {
  const log = logger('types')
  let running: Running | undefined
  let refusedBefore = false

  const refuse = async (): Promise<string | undefined> => {
    const room = await options.room?.()
    const short = room !== undefined && room.freeMb < TYPE_CHECK_MB
    const why = short
      ? `that takes about ${TYPE_CHECK_MB} MB of memory, and ${Math.max(0, room.freeMb)} MB of the ${room.limitMb} MB limit is free`
      : undefined
    if (why && !refusedBefore) log.warning('Types were not checked: {why}', { why })
    refusedBefore = short
    return why
  }

  const start = (files: string): Running => {
    const stop = new AbortController()
    const result = checkTypes(options.siteDir, { signal: stop.signal, refuse }).finally(() => {
      running = undefined
    })
    running = { files, asked: 0, stop, result }
    return running
  }

  return {
    async check(signal) {
      if (!existsSync(join(options.siteDir, 'tsconfig.json'))) return checkTypes(options.siteDir)
      for (;;) {
        const files = await filesRead(options.siteDir)
        if (signal?.aborted) return STOPPED
        const mine = running ?? start(files)
        if (mine.files !== files || mine.stop.signal.aborted) {
          await mine.result.catch(() => {})
          continue
        }
        mine.asked++
        signal?.addEventListener(
          'abort',
          () => {
            mine.asked--
            if (mine.asked === 0) mine.stop.abort()
          },
          { once: true },
        )
        return mine.result
      }
    },
  }
}
