/** Story 728: the site an action is tried on, from a test or the command line. */
import { existsSync } from 'node:fs'
import type { CromboloConfig } from './config.ts'
import { createServer, type ServerHandle } from './server.ts'

/**
 * The site its settings name, or, with no database yet, an empty one in memory with its
 * types. It serves nothing, runs no job, makes no database, and logs to its files alone.
 */
export function siteToTry(config: CromboloConfig): Promise<ServerHandle> {
  const none =
    config.dialect === 'sqlite' &&
    (config.sqliteFile === ':memory:' || !existsSync(config.sqliteFile))
  const quiet = { ...config, logToConsole: false }
  return createServer(
    none
      ? { ...quiet, role: 'api', runJobs: false, sqliteFile: ':memory:' }
      : { ...quiet, role: 'web' },
    { watchSiteFiles: false, besideSite: true },
  )
}
