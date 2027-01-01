/** Another server on a site's database, in the same process (story 1001). */
import type { Db } from '@crombolo/data'
import type { CromboloConfig, ServerHandle, ServerOptions } from '@crombolo/server'
import { bootServer, type HarnessOptions } from './harness.ts'

/** The one handle an in-memory database has, for both servers; closing the site closes it. */
const shared = (db: Db): Db =>
  new Proxy(db, {
    get(target, name) {
      if (name === 'close') return async () => {}
      const value = Reflect.get(target, name, target) as unknown
      return typeof value === 'function' ? value.bind(target) : value
    },
  })

export const secondServer = (
  first: ServerHandle,
  config: Partial<CromboloConfig> = {},
  options: ServerOptions = {},
  harness: Pick<HarnessOptions, 'mainWritten'> = {},
): Promise<ServerHandle> =>
  bootServer({
    ...harness,
    eachPublished: true,
    keepDatabase: true,
    config: { ...first.config, nodeId: 'second', ...config },
    server: {
      ...options,
      ...(first.db.dialect.name === 'sqlite' ? { openDatabase: async () => shared(first.db) } : {}),
    },
  })
