/**
 * A hosted site's user groups made, changed, exported and removed at once (story 1255): the
 * file in `schema/user-groups/` and what the database keeps, together. Everything that can
 * refuse is asked before the first write; a file somebody else changed meanwhile is read again.
 */

import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { normaliseUuid, sectionAppAlias } from '@crombolo/core'
import {
  type Db,
  LanguageRepository,
  Locks,
  type UserGroupRecord,
  UserGroupRepository,
  UserRepository,
} from '@crombolo/data'
import {
  DefinitionWriteError,
  loadSchemaDirectory,
  type SchemaUserGroup,
  setupPlacesOf,
  setupText,
  type UserGroupChanges,
} from '@crombolo/schema'
import { type CromboloConfig, groupsManaged } from './config.ts'
import {
  type GroupListed,
  type GroupShown,
  type GroupsHere,
  groupShown,
  groupsListed,
  groupToChange,
  groupToExport,
  groupToMake,
  groupToRemove,
  refuseUnknownLanguages,
} from './group-definitions.ts'
import { type FoundPlaces, mayBeOwned, placedAs } from './group-places.ts'
import { GROUPS_DEFINED_OUTSIDE } from './managed-users.ts'
import { type createSchemaTransfer, schemaFileHash } from './schema-transfer.ts'
import {
  findPlaces,
  type GroupPlace,
  type GroupPlaceChange,
  groupPlaceOf,
  UserAdminError,
} from './user-admin.ts'
import type { WorkspaceHandover } from './workspace-handover.ts'

export interface HostedGroupsOptions {
  db: Db
  config: CromboloConfig
  transfer: () => Pick<ReturnType<typeof createSchemaTransfer>, 'edit'>
  /** Story 682: hands open workspaces over as a change takes their owner's rights away. */
  handover: () => WorkspaceHandover
}

/** What a change to a group did, or with a dry run would do. */
export interface GroupEdited {
  alias: string
  name: string
  /** The group's key; null where it was not made. */
  key: string | null
  /** What differs: the file's fields, and where it starts, by name. */
  changed: string[]
  /** What the site's check said of it. */
  findings: string[]
  /** Where it starts and who owns it, once it is there. */
  group: GroupPlace | null
}

export interface GroupRemoved extends GroupEdited {
  /** How many people moved. */
  users: number
  movedTo: string | null
}

interface Asked {
  dryRun?: boolean
  newOwner?: string
}

const SETTINGS = 'schema.ts'
const TRIES = 6

/** The files changed since they were read: read again, and decided again. */
class ReadAgain extends Error {}

/** Runs `work` again while somebody else's change to the files comes first. */
async function again<T>(work: () => Promise<T>): Promise<T> {
  for (let left = TRIES; ; left--)
    try {
      return await work()
    } catch (error) {
      if (!(error instanceof ReadAgain)) throw error
      if (left <= 1)
        throw new UserAdminError(
          'conflict',
          "Nothing was changed: this site's definitions are being changed by others.",
          'Run it again.',
        )
      await Bun.sleep(50 + Math.random() * 200)
    }
}

/** Where a group starts that is not there yet. */
const NEW_GROUP: Pick<UserGroupRecord, 'startNodes' | 'sharedFields' | 'owners'> = {
  startNodes: {
    document: { root: false, key: null },
    media: { root: false, key: null },
    element: { root: false, key: null },
    blueprint: { root: false, key: null },
  },
  sharedFields: false,
  owners: [],
}

/** A group's record with what its file says it is. */
const withFile = (record: UserGroupRecord, group: SchemaUserGroup): UserGroupRecord => ({
  ...record,
  name: group.name,
  description: group.description ?? null,
  icon: group.icon ?? null,
  sections: group.sections.map(sectionAppAlias),
  permissions: [...group.permissions],
  hasAccessToAllLanguages: group.languages === 'all',
  languages: group.languages === 'all' ? [] : [...group.languages],
})

export function createHostedGroups(options: HostedGroupsOptions) {
  const { db, config } = options

  /** The groups as the files and the database have them, and how each file is written. */
  async function read() {
    const repository = new UserGroupRepository(db)
    const [groups, counts] = await Promise.all([repository.all(), repository.memberCounts()])
    const loaded =
      existsSync(config.schemaDir) && !groupsManaged(config)
        ? loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir })
        : undefined
    const here: GroupsHere = {
      own: loaded?.set.userGroups ?? [],
      database: groups.map((group) => ({
        group,
        users: counts.get(normaliseUuid(group.key)) ?? 0,
      })),
    }
    const textAt = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : undefined)
    const base = {
      [SETTINGS]: schemaFileHash(textAt(join(config.schemaDir, SETTINGS))),
    }
    const fileOf = (alias: string) =>
      loaded?.files.get(`user-group:${alias}`) ??
      join(config.schemaDir, 'user-groups', `${alias}.ts`)
    /** The edit that writes a group's file, or with null takes it away. */
    const editOf = (alias: string, group: SchemaUserGroup | null) => {
      const file = fileOf(alias)
      const path = relative(config.schemaDir, file).replaceAll('\\', '/')
      const current = textAt(file)
      try {
        const places = loaded ? setupPlacesOf(loaded) : { schemaDir: config.schemaDir }
        return {
          edits: {
            [path]: group ? setupText(file, current, { kind: 'userGroup', group }, places) : null,
          },
          base: { ...base, [path]: schemaFileHash(current) },
        }
      } catch (error) {
        if (error instanceof DefinitionWriteError)
          throw new UserAdminError('refused', error.message)
        throw error
      }
    }
    return { here, editOf }
  }

  type Edit = ReturnType<Awaited<ReturnType<typeof read>>['editOf']>

  /** Writes a group's file and applies it, or with `dryRun` says what that would do. */
  async function write(principal: Principal, alias: string, edit: Edit, dryRun: boolean) {
    const done = await options
      .transfer()
      .edit(
        { id: principal.id, name: principal.name, ipAddress: null },
        { ...edit, retire: false, force: false, dryRun },
      )
    if (done.ok) return done.findings
    if (done.code === 'changed-here') throw new ReadAgain()
    if (done.code === 'in-workspace')
      throw new UserAdminError(
        'refused',
        `"${alias}" is being changed in a workspace, so it was not removed.`,
        'Publish or discard that workspace first.',
      )
    throw new UserAdminError(
      done.status === 409 ? 'refused' : 'usage',
      done.message,
      done.problems?.join('; '),
    )
  }

  /** What the database keeps, on the record as it is now; held against a sync writing it too. */
  const keepPlaces = (alias: string, found: FoundPlaces) =>
    db.locks.withLock(Locks.Schema, () =>
      db.transaction(async (tx) => {
        const groups = new UserGroupRepository(tx)
        const now = await groups.byAlias(alias)
        if (!now) throw new UserAdminError('conflict', `"${alias}" was removed meanwhile.`)
        const { places, changed } = placedAs(now, found)
        if (changed.length === 0) return
        const saved = await groups.save({
          ...now,
          ...places,
          startsAsGiven: true,
          holdStartNodes: true,
        })
        if (saved !== 'saved') throw new Error(`The places of "${alias}" were not kept.`)
        if (changed.includes('owners')) await groups.setOwners(now.key, places.owners)
      }),
    )

  const refuseOwners = (group: SchemaUserGroup, owners: readonly string[]) => {
    if ((owners.length > 0 || group.owners?.length) && !mayBeOwned(group.alias, group.permissions))
      throw new UserAdminError(
        'refused',
        "The administrators group, and a group that can move sites or install code, can't have owners.",
      )
  }

  const refuseManaged = () => {
    if (groupsManaged(config)) throw new UserAdminError('refused', GROUPS_DEFINED_OUTSIDE)
  }

  const languages = async () => (await new LanguageRepository(db).all()).map((l) => l.isoCode)
  const placeOf = async (alias: string) => {
    const record = await new UserGroupRepository(db).byAlias(alias)
    return record ? groupPlaceOf(db, record) : null
  }

  return {
    async list(): Promise<GroupListed[]> {
      return groupsListed((await read()).here)
    },

    async show(alias: string): Promise<GroupShown> {
      const { here } = await read()
      return groupShown(here, alias, (await placeOf(alias)) ?? undefined)
    },

    make: (
      principal: Principal,
      asked: SchemaUserGroup,
      place: GroupPlaceChange,
      how: Asked,
    ): Promise<GroupEdited> =>
      again(async () => {
        refuseManaged()
        const { here, editOf } = await read()
        const group = groupToMake(here, asked)
        refuseUnknownLanguages(group, await languages())
        const found = await findPlaces(db, principal, place)
        refuseOwners(group, placedAs(NEW_GROUP, found).places.owners)
        const edit = editOf(group.alias, group)
        const findings = await write(principal, group.alias, edit, true)
        const said = { alias: group.alias, name: group.name, changed: ['group'], findings }
        if (how.dryRun) return { ...said, key: null, group: null }
        await write(principal, group.alias, edit, false)
        await keepPlaces(group.alias, found)
        const placed = await placeOf(group.alias)
        return { ...said, key: placed?.key ?? null, group: placed }
      }),

    change: (
      principal: Principal,
      alias: string,
      changes: UserGroupChanges,
      place: GroupPlaceChange,
      how: Asked,
    ): Promise<GroupEdited> =>
      again(async () => {
        refuseManaged()
        const { here, editOf } = await read()
        const { next, database, changed } = groupToChange(here, alias, changes, place)
        refuseUnknownLanguages(next, await languages())
        // What the file is to name is found too, so a sync cannot refuse it.
        await findPlaces(db, principal, place)
        const found = await findPlaces(db, principal, database)
        const record = await new UserGroupRepository(db).byAlias(next.alias)
        const kept = placedAs(record ?? NEW_GROUP, found)
        refuseOwners(next, kept.places.owners)
        const edit = editOf(next.alias, next)
        const findings = changed.length > 0 ? await write(principal, next.alias, edit, true) : []
        const said = {
          alias: next.alias,
          name: next.name,
          key: record?.key ?? null,
          changed: [...changed, ...kept.changed],
          findings,
        }
        if (how.dryRun || said.changed.length === 0)
          return {
            ...said,
            group: record ? await groupPlaceOf(db, { ...record, ...kept.places }) : null,
          }
        if (record)
          await options.handover().change({
            by: principal,
            people: (await new UserRepository(db).all())
              .filter((u) => u.groupKeys.includes(record.key))
              .map((u) => u.key),
            newOwner: how.newOwner,
            keep: false,
            made: () => true,
            apply: async (tx) => {
              await new UserGroupRepository(tx).save({
                ...withFile(record, next),
                ...kept.places,
                sharedFields: next.sharedFields ?? kept.places.sharedFields,
                holdStartNodes: true,
              })
            },
          })
        if (changed.length > 0) await write(principal, next.alias, edit, false)
        await keepPlaces(next.alias, found)
        const placed = await placeOf(next.alias)
        return { ...said, key: placed?.key ?? null, group: placed }
      }),

    export: (principal: Principal, alias: string, how: Asked): Promise<GroupEdited> =>
      again(async () => {
        refuseManaged()
        const { here, editOf } = await read()
        const group = groupToExport(here, alias)
        const edit = editOf(group.alias, group)
        const findings = await write(principal, group.alias, edit, true)
        if (!how.dryRun) await write(principal, group.alias, edit, false)
        const placed = await placeOf(group.alias)
        return {
          alias: group.alias,
          name: group.name,
          key: placed?.key ?? null,
          changed: ['file'],
          findings,
          group: placed,
        }
      }),

    remove: (
      principal: Principal,
      alias: string,
      how: Asked & { moveUsersTo?: string },
    ): Promise<GroupRemoved> =>
      again(async () => {
        refuseManaged()
        const { here, editOf } = await read()
        const { group, users, to } = groupToRemove(here, alias, how.moveUsersTo)
        const record = await new UserGroupRepository(db).byAlias(group.alias)
        const edit = editOf(group.alias, null)
        const findings = await write(principal, group.alias, edit, true)
        const said = {
          alias: group.alias,
          name: group.name,
          key: record?.key ?? null,
          changed: ['group'],
          findings,
          group: null,
          users,
          movedTo: users > 0 ? (to ?? null) : null,
        }
        if (how.dryRun) return said
        /** The people in it, moved to the group named. */
        const move = async (tx: Db) => {
          if (!record) return
          const people = new UserRepository(tx)
          const keys = (await people.all())
            .filter((u) => u.groupKeys.includes(record.key))
            .map((u) => u.key)
          if (keys.length === 0) return
          const target = to ? await new UserGroupRepository(tx).byAlias(to) : undefined
          if (!target)
            throw new UserAdminError(
              'conflict',
              `Somebody was put in "${group.alias}" while it was being removed, so the group was kept.`,
              `\`crombolo users groups export ${group.alias}\`, then remove it again with --move-users-to <group>.`,
            )
          await people.addToGroup(target.key, keys)
          await people.removeFromGroup(record.key, keys)
        }
        if (record && users > 0)
          await options.handover().change({
            by: principal,
            people: (await new UserRepository(db).all())
              .filter((u) => u.groupKeys.includes(record.key))
              .map((u) => u.key),
            newOwner: how.newOwner,
            keep: false,
            made: () => true,
            apply: move,
          })
        await write(principal, group.alias, edit, false)
        // A sync never deletes a group, so this does, once its users have moved.
        if (record)
          await db.transaction(async (tx) => {
            await move(tx)
            await new UserGroupRepository(tx).delete(record.key)
          })
        return said
      }),
  }
}

export type HostedGroups = ReturnType<typeof createHostedGroups>
