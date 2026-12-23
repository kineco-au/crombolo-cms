/**
 * The published Files something above them answers in place of (story 450),
 * read from the site's database by a command that runs no server, as
 * `crombolo components check` does. Nothing when there is no database to read.
 */
import { existsSync } from 'node:fs'
import { connect, type Db } from '@crombolo/data'
import { PublishedCache } from '@crombolo/render'
import { createPublishedContentSource } from './adapters/documents.ts'
import type { CromboloConfig } from './config.ts'
import { type UnansweredFile, unansweredFiles } from './file-items.ts'
import { publicPaths } from './site-public.ts'

type SiteDatabase = Pick<CromboloConfig, 'dialect' | 'sqliteFile'>

/** What the site's database says, for a command that runs no server; undefined without one to read. */
export async function fromDatabase<T>(
  config: SiteDatabase,
  read: (db: Db) => Promise<T>,
): Promise<T | undefined> {
  if (
    config.dialect === 'sqlite' &&
    config.sqliteFile !== ':memory:' &&
    !existsSync(config.sqliteFile)
  )
    return undefined
  let db: Db
  try {
    db = await connect({ dialect: config.dialect, file: config.sqliteFile, readOnly: true })
  } catch {
    return undefined
  }
  try {
    return await read(db)
  } catch {
    return undefined
  } finally {
    await db.close()
  }
}

const fromPublished = <T>(
  config: SiteDatabase,
  read: (cache: PublishedCache) => Promise<T>,
): Promise<T | undefined> =>
  fromDatabase(config, (db) => read(new PublishedCache(createPublishedContentSource(db))))

export const fileClashes = (
  config: SiteDatabase & Pick<CromboloConfig, 'publicDir' | 'backOfficePath'>,
): Promise<UnansweredFile[] | undefined> =>
  fromPublished(config, async (cache) => {
    const paths = new Set(publicPaths(config.publicDir, config.backOfficePath))
    return unansweredFiles(await cache.files(), {
      backOfficePath: config.backOfficePath,
      isPublic: (path) => paths.has(path),
    })
  })

/** The published pages by address, for what the site's routes hide (story 767). */
export const publishedPagesIn = (
  config: SiteDatabase,
): Promise<Map<string, { key: string; name: string }> | undefined> =>
  fromPublished(config, async (cache) => {
    const { byRoute } = await cache.snapshot()
    return new Map([...byRoute].map(([url, { key, name }]) => [url, { key, name }]))
  })
