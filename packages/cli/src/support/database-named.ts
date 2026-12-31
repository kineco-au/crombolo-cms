/** Which database a site keeps its content in, the same however its address is written (story 1264). */
import { realpathSync } from 'node:fs'
import type { CromboloConfig } from '@crombolo/server'
import { setting } from '@crombolo/server/settings'

const HERE = /^(localhost|127\.0\.0\.1|\[::1\]|)$/

/** Asked while the site's own settings are in force, as its config was read. */
export function databaseNamed(
  config: Pick<CromboloConfig, 'dialect' | 'sqliteFile'>,
  address = setting('CROMBOLO_POSTGRES_URL') ?? setting('DATABASE_URL') ?? '',
): string {
  if (config.dialect !== 'postgres') {
    try {
      return realpathSync(config.sqliteFile)
    } catch {
      return config.sqliteFile
    }
  }
  try {
    const { hostname, port, pathname } = new URL(address)
    const host = HERE.test(hostname) ? 'localhost' : hostname.toLowerCase()
    return `postgres ${host}:${port || 5432}${pathname}`
  } catch {
    return `postgres ${address}`
  }
}
