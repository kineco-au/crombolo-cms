/**
 * The page of `two-languages.ts` in a site's own folder and on a hosted one, with an administrator
 * and someone in German alone running `crombolo` on it (stories 862, 887).
 */

import { expect } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Db, UserGroupRepository } from '@crombolo/data'
import { type CromboloConfig, siteDocumentOperations } from '@crombolo/server'
import type { Ran } from './command.ts'
import { CONTENT_SITE } from './content-site.ts'
import { ADMIN, signInAsGroup } from './harness.ts'
import { hostedContent } from './hosted-content.ts'
import {
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
  withSiteDb,
} from './local-site.ts'
import { commandBesideLive } from './published.ts'
import { writeFiles } from './schema-files.ts'
import { BULLETIN, bulletinLive, DE, valuesSaid } from './two-languages.ts'

/** What each site opened leaves to undo. */
export type Cleanup = Array<() => Promise<void> | void>

export type Who = 'admin' | 'german'
export interface Place {
  run(who: Who, ...args: string[]): Promise<Ran>
  live(): Promise<Record<string, unknown>>
  draft(): Promise<Record<string, unknown>>
  inDb<T>(work: (db: Db) => Promise<T>): Promise<T>
}

const GERMAN = { languages: [DE], hasAccessToAllLanguages: false }

async function pageIn(db: Db, config: CromboloConfig, key: string) {
  const { repository } = (await siteDocumentOperations(db, config)).operations
  return {
    live: valuesSaid((await repository.byKeyPublished(key))?.values),
    draft: valuesSaid((await repository.byKey(key))?.values),
  }
}

/** The site served elsewhere, asked with `--profile`. */
export async function hostedSite(
  cleanup: Cleanup,
  config: Partial<CromboloConfig>,
  drafted = true,
) {
  const site = await hostedContent(config, { files: BULLETIN })
  cleanup.push(site.close)
  const { key } = await bulletinLive(site.db, site.h.server.config, drafted)
  const german = await site.person('german', GERMAN)
  const read = () => pageIn(site.db, site.h.server.config, key)
  const place: Place = {
    run: (who, ...args) => (who === 'admin' ? site.run(...args) : site.runAs(german, ...args)),
    live: async () => (await read()).live,
    draft: async () => (await read()).draft,
    inDb: (work) => work(site.db),
  }
  return { ...place, site }
}

/** The site in this folder. */
export async function folderSite(
  cleanup: Cleanup,
  config: Partial<CromboloConfig>,
  drafted = true,
): Promise<Place & { here: LocalSite }> {
  const here = localSite('one-language')
  cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
  writeFiles(here.dir, { ...CONTENT_SITE, ...BULLETIN })
  writeFileSync(
    join(here.dir, 'crombolo.config.ts'),
    `export default ${JSON.stringify({ workspaces: true, ...config })}\n`,
  )
  const command = (...args: string[]) => commandBesideLive(args, { cwd: here.dir, env: here.env() })
  const synced = await command('types', 'sync')
  expect(synced.code, synced.err).toBe(0)
  const h = await serveSite(here, { workspaces: true }, {}, { eachPublished: true })
  let key = ''
  try {
    key = (await bulletinLive(h.server.db, h.server.config, drafted)).key
    const groups = new UserGroupRepository(h.server.db)
    const { id: _, ...admins } = (await groups.byAlias('admin')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    const top = { root: true, key: null }
    await groups.save({
      ...admins,
      key: randomUUID(),
      alias: 'german',
      name: 'German',
      startNodes: { document: top, media: top, element: top, blueprint: top },
      ...GERMAN,
    })
    await signInAsGroup(h, 'german')
  } finally {
    await h.db.close()
  }
  const sessions = {
    admin: await sessionFor(here, ADMIN.username),
    german: await sessionFor(here, 'german@example.com'),
  }
  const read = () => withSiteDb(here, (db) => pageIn(db, here.config, key))
  return {
    here,
    async run(who, ...args) {
      await keepSignIn(here, sessions[who])
      return command(...args)
    },
    live: async () => (await read()).live,
    draft: async () => (await read()).draft,
    inDb: (work) => withSiteDb(here, work),
  }
}
