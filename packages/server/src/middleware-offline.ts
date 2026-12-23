/**
 * Story 770: a site's middleware for the command line, which runs no server: its config's and
 * its files', and what its database has turned off.
 */

import { existsSync } from 'node:fs'
import { loadMiddleware } from '@crombolo/render'
import type { CromboloConfig } from './config.ts'
import { fromDatabase } from './file-clashes.ts'
import { chainProblems, listedMiddleware, readTurnedOff, turnedOff } from './site-middleware.ts'

/** Every middleware the site has, as Components' Middleware row lists it, and what is wrong. */
export async function middlewareOffline(config: CromboloConfig) {
  const { middleware, problems } = await loadMiddleware(config.componentsDir)
  const off = await fromDatabase(config, readTurnedOff)
  return {
    middleware: listedMiddleware(config.middleware, middleware, {
      off: new Set(turnedOff(off ?? [], middleware).values()),
      on: config.componentMiddleware,
    }),
    /** False where there is a database, and it could not say what is turned off. */
    offKnown: off !== undefined || (config.dialect === 'sqlite' && !existsSync(config.sqliteFile)),
    allOff: !config.componentMiddleware,
    problems: [...problems, ...chainProblems(config.middleware)],
  }
}
