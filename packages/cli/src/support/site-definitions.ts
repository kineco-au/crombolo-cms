/**
 * What the languages, user groups and URL commands share (story 251): the site's
 * definitions, the database's side of them when one exists, and moving a
 * group's users. Reading never creates a database.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, type Db, UserGroupRepository, UserRepository } from '@crombolo/data'
import {
  DefinitionWriteError,
  type LoadedSchema,
  type SchemaUserGroup,
  setupPlacesOf,
  setupText,
} from '@crombolo/schema'
import {
  bootstrapDatabase,
  type CromboloConfig,
  type GroupsHere,
  UserAdminError,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import { cliRefusal } from './people.ts'
import { siteConfig } from './site.ts'
import { loadTypes, needSchemaDir, refuseProblems } from './types.ts'

/** The site's config and definitions, refused when they do not load. */
export async function siteDefinitions() {
  const config = await siteConfig()
  needSchemaDir(config)
  const loaded = loadTypes(config)
  refuseProblems(loaded.problems, config.schemaDir)
  return { config, loaded }
}

/** The site's database when it already exists, for `work`; undefined otherwise. */
export async function withExisting<T>(
  config: CromboloConfig,
  work: (db: Db) => Promise<T>,
): Promise<T | undefined> {
  if (
    config.dialect === 'sqlite' &&
    config.sqliteFile !== ':memory:' &&
    !existsSync(config.sqliteFile)
  )
    return undefined
  let db: Db
  try {
    db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  } catch {
    return undefined
  }
  try {
    return await work(db)
  } catch {
    return undefined
  } finally {
    await db.close()
  }
}

/** The site's database, made and brought up to date if need be, for a change. */
export async function withDatabase<T>(
  config: CromboloConfig,
  work: (db: Db) => Promise<T>,
): Promise<T> {
  const { db } = await bootstrapDatabase(config)
  try {
    return await work(db)
  } finally {
    await db.close()
  }
}

export const groupFile = (config: CromboloConfig, files: Map<string, string>, alias: string) =>
  files.get(`user-group:${alias}`) ?? join(config.schemaDir, 'user-groups', `${alias}.ts`)

/** A group's file and its text before and after; `next` null removes it. */
export function groupEdit(
  config: CromboloConfig,
  loaded: LoadedSchema,
  alias: string,
  _current: SchemaUserGroup | undefined,
  next: SchemaUserGroup | null,
): { file: string; current: string; next: string | null } {
  const there = loaded.files.get(`user-group:${alias}`)
  const places = setupPlacesOf(loaded)
  const file = there ?? groupFile(config, loaded.files, alias)
  const before = there && existsSync(there) ? readFileSync(there, 'utf8') : ''
  try {
    return {
      file,
      current: before,
      next: next
        ? setupText(file, before || undefined, { kind: 'userGroup', group: next }, places)
        : null,
    }
  } catch (error) {
    if (error instanceof DefinitionWriteError) throw new CliError('refused', error.message)
    throw error
  }
}

/** The database's groups with how many users each has, when it exists. */
export async function databaseGroups(config: CromboloConfig) {
  return withExisting(config, async (db) => {
    const repo = new UserGroupRepository(db)
    const [groups, counts] = await Promise.all([repo.all(), repo.memberCounts()])
    return groups.map((group) => ({ group, users: counts.get(group.key.toLowerCase()) ?? 0 }))
  })
}

/** Moves every user in `from` to `to`, then removes `from` from the database. */
export async function moveUsersAndRemove(
  config: CromboloConfig,
  from: string,
  to: string | undefined,
): Promise<number> {
  return withDatabase(config, async (db) => {
    const groups = new UserGroupRepository(db)
    const source = await groups.byAlias(from)
    if (!source) return 0
    const users = (await new UserRepository(db).all()).filter((u) =>
      u.groupKeys.includes(source.key),
    )
    if (users.length > 0) {
      const target = to ? await groups.byAlias(to) : undefined
      if (!target)
        throw new CliError('not_found', `There is no group "${to}" to move its users to.`)
      const keys = users.map((u) => u.key)
      await new UserRepository(db).addToGroup(target.key, keys)
      await new UserRepository(db).removeFromGroup(source.key, keys)
    }
    await groups.delete(source.key)
    return users.length
  })
}

/** The groups the site's files declare, and its database's when it exists, for the shared decisions. */
export const groupsHere = async (
  config: CromboloConfig,
  loaded: LoadedSchema,
): Promise<GroupsHere> => ({
  own: loaded.set.userGroups ?? [],
  database: (await databaseGroups(config)) ?? [],
})

/** What `decide` answers of a group, its refusal said as the command line says one. */
export function decided<T>(decide: () => T): T {
  try {
    return decide()
  } catch (error) {
    throw error instanceof UserAdminError ? cliRefusal(error) : error
  }
}
