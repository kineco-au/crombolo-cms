/**
 * Backoffice users and user groups: accounts, membership, sections, languages,
 * start nodes and permission verbs. Password hashing and the rules about who
 * may change what live with the callers; this is storage.
 */
import {
  currentArea,
  currentVerb,
  droppedArea,
  type GroupGrant,
  normaliseUuid,
  ObjectTypes,
  type StartNodePath,
  withoutLoneReview,
} from '@crombolo/core'
import { pictureChanged } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import { freeHandle, leaveHandle } from '../handles.ts'
import { refusingIdInUse } from '../id-in-use.ts'
import { FolderRepository } from './folders.ts'
import { mapNode, type NodeRow } from './nodes.ts'

export type UserKind = 'Default' | 'Api'
export type StartNodeTree = 'document' | 'media' | 'element' | 'blueprint'

/** Umbraco's `UserStartNodeDto.StartNodeTypeValue`. */
const ROOT_ID = -1

/** A user's own start nodes in one tree: root access, and/or specific nodes by key. */
export interface StartNodeSelection {
  root: boolean
  keys: string[]
}

/** A group's start node in one tree: the root, one node, or none. */
export interface GroupStartNode {
  root: boolean
  key: string | null
  /** Story 405: held by key, its item not on this site yet, so it gives no start here. */
  waiting?: boolean
}

export interface UserRecord {
  id: number
  key: string
  name: string
  userName: string
  /** What they are mentioned by; null for a service account (story 869). */
  handle: string | null
  email: string
  languageIsoCode: string | null
  avatar: string | null
  kind: UserKind
  isApproved: boolean
  isLockedOut: boolean
  failedLoginAttempts: number
  lastLoginDate: Date | undefined
  lastLockoutDate: Date | undefined
  lastPasswordChangeDate: Date | undefined
  invitedDate: Date | undefined
  createDate: Date
  updateDate: Date
  groupKeys: string[]
  startNodes: Record<StartNodeTree, StartNodeSelection>
}

/** Story 868: a person's picture and where it came from. */
export interface PersonPicture {
  key: string
  name: string
  /** The one shown. */
  avatar: string | null
  /** They set or removed their own, so their sign-in service's is not used unless they ask. */
  own: boolean
  /** Their sign-in service's, the provider it came from and the hash of what it gave. */
  service: string | null
  serviceFrom: string | null
  serviceHash: string | null
  /** Files replaced and not deleted yet. */
  left: string[]
}

/** Story 433: a client id an account holds. */
export interface ClientCredentialDetail {
  clientId: string
  addedAt: Date
  lastUsedAt: Date | undefined
  /** While a replaced secret still works, when it stops. */
  oldSecretUntil: Date | undefined
}

export type UserState = 'Active' | 'Disabled' | 'LockedOut' | 'Invited' | 'Inactive'

/** Umbraco's `User.UserState`. */
export function userState(user: UserRecord): UserState {
  if (!user.lastLoginDate && !user.isApproved && user.invitedDate) return 'Invited'
  if (user.isLockedOut) return 'LockedOut'
  if (!user.isApproved) return 'Disabled'
  if (!user.lastLoginDate) return 'Inactive'
  return 'Active'
}

export interface GranularPermission {
  /** The node (or property type) the verb applies to; null for a context-only verb. */
  key: string | null
  permission: string
  context: string
}

export interface UserGroupRecord {
  id: number
  key: string
  alias: string
  name: string
  description: string | null
  icon: string | null
  /** Stored application aliases (`content`), or a package section's alias as given. */
  sections: string[]
  languages: string[]
  hasAccessToAllLanguages: boolean
  /** Whether it changes what every language of a page shares (story 277). */
  sharedFields: boolean
  startNodes: Record<StartNodeTree, GroupStartNode>
  permissions: string[]
  granular: GranularPermission[]
  /** The keys of the groups whose members may choose who is in this one (story 302). */
  owners: string[]
}

export interface UserGroupInput {
  key: string
  alias: string
  name: string
  description: string | null
  icon: string | null
  sections: string[]
  languages: string[]
  hasAccessToAllLanguages: boolean
  /** Whether it changes what every language of a page shares (story 277). */
  sharedFields: boolean
  startNodes: Record<StartNodeTree, GroupStartNode>
  permissions: string[]
  granular: GranularPermission[]
  /** Story 405: a start node whose item is not here is kept by key, to apply when it arrives. */
  holdStartNodes?: boolean
  /** Story 987: one with the Library and no folder in it has none of it, not all. */
  startsAsGiven?: boolean
}

/** The groups a site's files declare cannot be kept here, and why. */
export class DeclaredGroupsRefused extends Error {}

/** A group as a site's files declare it (story 228). */
export interface DeclaredUserGroup {
  alias: string
  name: string
  description?: string
  icon?: string
  sections: readonly string[]
  permissions: readonly string[]
  languages: readonly string[] | 'all'
  /** The aliases of the groups that own it (story 302). */
  owners?: readonly string[]
  /** Whether it changes what every language shares; unset keeps this site's own choice. */
  sharedFields?: boolean
  /** The folder its blueprints start in, `A/B`, `all` or `none`; unset as above. */
  blueprints?: string
}

const sameStart = (a: GroupStartNode, b: GroupStartNode) =>
  a.root === b.root && (a.key ?? null) === (b.key ?? null)

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === new Set(b).size && a.every((item) => b.includes(item))

/** Whether a group already holds what its file says. */
function sameDeclared(existing: UserGroupRecord, input: UserGroupInput): boolean {
  return (
    existing.name === input.name &&
    (existing.description ?? null) === input.description &&
    (existing.icon ?? null) === input.icon &&
    existing.hasAccessToAllLanguages === input.hasAccessToAllLanguages &&
    existing.sharedFields === input.sharedFields &&
    sameStart(existing.startNodes.blueprint, input.startNodes.blueprint) &&
    sameSet(existing.sections, input.sections) &&
    sameSet(existing.permissions, input.permissions) &&
    sameSet(existing.languages, input.languages)
  )
}

export interface UserInput {
  key: string
  name: string
  userName: string
  email: string
  kind: UserKind
  groupKeys: string[]
  languageIsoCode: string | null
  /** One of their own; unset, one is made from their name. */
  handle?: string
  /** Invited users are created unapproved, with an invitation date. */
  invited?: boolean
}

export interface UserUpdate {
  name: string
  userName: string
  email: string
  languageIsoCode: string | null
  groupKeys: string[]
}

/** What access checks need about a user: their groups' grants and every start node's position. */
export interface UserAccessData {
  groups: GroupGrant[]
  languages: string[]
  hasAccessToAllLanguages: boolean
  groupStartNodes: Record<StartNodeTree, StartNodePath[]>
}

const USER_COLUMNS = [
  'id',
  'key',
  'user_name',
  'login',
  'handle',
  'email',
  'language',
  'avatar',
  'kind',
  'is_approved',
  'is_locked_out',
  'failed_login_attempts',
  'last_login_date',
  'last_lockout_date',
  'last_password_change_date',
  'invited_date',
  'create_date',
  'update_date',
] as const

const PICTURE_COLUMNS = [
  'key',
  'user_name',
  'avatar',
  'own_picture',
  'service_picture',
  'service_picture_from',
  'service_picture_hash',
  'picture_left',
] as const

const NODE_COLUMNS = [
  'id',
  'unique_id',
  'parent_id',
  'level',
  'path',
  'sort_order',
  'trashed',
  'text',
  'node_object_type',
  'create_date',
] as const

const TREES: StartNodeTree[] = ['document', 'media', 'element', 'blueprint']

const pictures = (db: Db) => db.q.selectFrom('user_account').select(PICTURE_COLUMNS)

const mapPicture = (row: Record<string, unknown>): PersonPicture => {
  const avatar = (row.avatar as string | null) || null
  const service = (row.service_picture as string | null) ?? null
  return {
    key: normaliseUuid(String(row.key)),
    name: String(row.user_name),
    avatar,
    // A server of a release before 0.116.0 changes `avatar` alone, so one differing is their own.
    own: fromDbBool(row.own_picture) || avatar !== service,
    service,
    serviceFrom: (row.service_picture_from as string | null) ?? null,
    serviceHash: (row.service_picture_hash as string | null) ?? null,
    left: ((row.picture_left as string | null) ?? '').split('\n').filter(Boolean),
  }
}

const users = (db: Db) => db.q.selectFrom('user_account').select(USER_COLUMNS)

export class UserRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  async #nodeKeys(ids: readonly number[]): Promise<Map<number, NodeRow>> {
    const wanted = [...new Set(ids.filter((id) => id > 0))]
    if (wanted.length === 0) return new Map()
    const rows = await this.#db.q
      .selectFrom('node')
      .select(NODE_COLUMNS)
      .where('id', 'in', wanted)
      .execute()
    return new Map(rows.map((row) => [Number(row.id), mapNode(row)]))
  }

  /** Node ids for keys; undefined when any key is not a node. */
  async nodeIds(keys: readonly string[]): Promise<Map<string, number> | undefined> {
    if (keys.length === 0) return new Map()
    const wanted = keys.map(normaliseUuid)
    const rows = await this.#db.q
      .selectFrom('node')
      .select(['id', 'unique_id'])
      .where('unique_id', 'in', wanted)
      // Story 436: Main's item under a key last, so the map keeps it.
      .orderBy((eb) => eb.case().when('workspace_id', 'is', null).then(1).else(0).end())
      .execute()
    const map = new Map(rows.map((r) => [normaliseUuid(String(r.unique_id)), Number(r.id)]))
    return wanted.every((k) => map.has(k)) ? map : undefined
  }

  async #hydrate(rows: Record<string, unknown>[]): Promise<UserRecord[]> {
    if (rows.length === 0) return []
    const ids = rows.map((r) => Number(r.id))
    const memberships = await this.#db.q
      .selectFrom('user_group_member as m')
      .innerJoin('user_group as g', 'g.id', 'm.user_group_id')
      .select(['m.user_id', 'g.key'])
      .where('m.user_id', 'in', ids)
      .orderBy('g.id')
      .execute()
    return rows.map((row) => {
      const id = Number(row.id)
      // Story 339: a user has no start nodes of their own; where they work is their groups'.
      const startNodes: Record<StartNodeTree, StartNodeSelection> = {
        document: { root: false, keys: [] },
        media: { root: false, keys: [] },
        element: { root: false, keys: [] },
        blueprint: { root: false, keys: [] },
      }
      return {
        id,
        key: normaliseUuid(String(row.key)),
        name: String(row.user_name),
        userName: String(row.login),
        handle: (row.handle as string | null) ?? null,
        email: String(row.email),
        languageIsoCode: (row.language as string | null) ?? null,
        avatar: (row.avatar as string | null) ?? null,
        kind: Number(row.kind) === 1 ? 'Api' : 'Default',
        isApproved: fromDbBool(row.is_approved),
        isLockedOut: fromDbBool(row.is_locked_out),
        failedLoginAttempts: Number(row.failed_login_attempts ?? 0),
        lastLoginDate: DbDate.fromDb(row.last_login_date),
        lastLockoutDate: DbDate.fromDb(row.last_lockout_date),
        lastPasswordChangeDate: DbDate.fromDb(row.last_password_change_date),
        invitedDate: DbDate.fromDb(row.invited_date),
        createDate: DbDate.fromDb(row.create_date) ?? new Date(0),
        updateDate: DbDate.fromDb(row.update_date) ?? new Date(0),
        groupKeys: memberships
          .filter((m) => Number(m.user_id) === id)
          .map((m) => normaliseUuid(String(m.key))),
        startNodes,
      }
    })
  }

  async all(): Promise<UserRecord[]> {
    return this.#hydrate(await users(this.#db).orderBy('id').execute())
  }

  async byKeys(keys: readonly string[]): Promise<UserRecord[]> {
    const wanted = keys.filter((k) => /^[0-9a-f-]{32,36}$/i.test(k)).map(normaliseUuid)
    if (wanted.length === 0) return []
    return this.#hydrate(await users(this.#db).where('key', 'in', wanted).orderBy('id').execute())
  }

  async byKey(key: string): Promise<UserRecord | undefined> {
    return (await this.byKeys([key]))[0]
  }

  async byId(id: number): Promise<UserRecord | undefined> {
    return (await this.#hydrate(await users(this.#db).where('id', '=', id).execute()))[0]
  }

  async byUserName(userName: string): Promise<UserRecord | undefined> {
    return (await this.#hydrate(await users(this.#db).where('login', '=', userName).execute()))[0]
  }

  async byEmail(email: string): Promise<UserRecord | undefined> {
    return (await this.#hydrate(await users(this.#db).where('email', '=', email).execute()))[0]
  }

  async #groupIds(keys: readonly string[]): Promise<number[] | undefined> {
    if (keys.length === 0) return []
    const wanted = keys.map(normaliseUuid)
    const rows = await this.#db.q
      .selectFrom('user_group')
      .select('id')
      .where('key', 'in', wanted)
      .execute()
    return rows.length === new Set(wanted).size ? rows.map((r) => Number(r.id)) : undefined
  }

  async #setGroups(userId: number, groupIds: readonly number[]): Promise<void> {
    await this.#db.q.deleteFrom('user_group_member').where('user_id', '=', userId).execute()
    for (const groupId of new Set(groupIds))
      await this.#db.q
        .insertInto('user_group_member')
        .values({ user_id: userId, user_group_id: groupId })
        .execute()
  }

  async byHandle(handle: string): Promise<UserRecord | undefined> {
    return (await this.#hydrate(await users(this.#db).where('handle', '=', handle).execute()))[0]
  }

  /** Changes what someone is mentioned by; the database keeps two people from having one. */
  async setHandle(key: string, handle: string): Promise<'changed' | 'taken' | 'not-found'> {
    const holder = await this.byHandle(handle)
    if (holder) return holder.key === normaliseUuid(key) ? 'changed' : 'taken'
    try {
      return await this.#db.transaction(async (tx) => {
        const result = await tx.q
          .updateTable('user_account')
          .set({ handle, update_date: DbDate.toDb(new Date()) })
          .where('key', '=', normaliseUuid(key))
          .where('kind', '=', 0)
          .executeTakeFirst()
        return Number(result.numUpdatedRows) > 0 ? 'changed' : 'not-found'
      })
    } catch (error) {
      if (await this.byHandle(handle)) return 'taken'
      throw error
    }
  }

  /** Creates the user; undefined when a group does not exist. */
  async create(input: UserInput): Promise<UserRecord | undefined> {
    return this.#db.transaction(async (tx) => {
      const repo = new UserRepository(tx)
      const groupIds = await repo.#groupIds(input.groupKeys)
      if (!groupIds) return undefined
      const now = DbDate.toDb(new Date())
      const bool = (v: boolean) => tx.dialect.boolValue(v) as boolean | number
      const insert = async (handle: string | null) => {
        const rows = await refusingIdInUse(() =>
          tx.q
            .insertInto('user_account')
            .values({
              key: normaliseUuid(input.key),
              user_name: input.name,
              login: input.userName,
              handle,
              email: input.email,
              security_stamp: crypto.randomUUID(),
              language: input.languageIsoCode,
              kind: input.kind === 'Api' ? 1 : 0,
              is_locked_out: bool(false),
              is_approved: bool(!input.invited),
              failed_login_attempts: 0,
              invited_date: input.invited ? now : null,
              create_date: now,
              update_date: now,
            })
            .onConflict((oc) => oc.column('handle').doNothing())
            .returning('id')
            .execute(),
        )
        return rows.length > 0
      }
      if (input.kind === 'Api') await insert(null)
      else {
        // Someone made at the same time can take a handle between the look and the write.
        let made = input.handle !== undefined && (await insert(input.handle))
        while (!made) made = await insert(await freeHandle(tx, input.name, input.userName))
      }
      const created = await repo.byKey(input.key)
      if (!created) return undefined
      await repo.#setGroups(created.id, groupIds)
      return repo.byKey(input.key)
    })
  }

  /** 'missing-group' or 'missing-node' when a reference does not resolve. */
  async update(
    key: string,
    change: UserUpdate,
  ): Promise<'updated' | 'not-found' | 'missing-group'> {
    return this.#db.transaction(async (tx) => {
      const repo = new UserRepository(tx)
      const user = await repo.byKey(key)
      if (!user) return 'not-found'
      const groupIds = await repo.#groupIds(change.groupKeys)
      if (!groupIds) return 'missing-group'
      await tx.q
        .updateTable('user_account')
        .set({
          user_name: change.name,
          login: change.userName,
          email: change.email,
          language: change.languageIsoCode,
          update_date: DbDate.toDb(new Date()),
        })
        .where('id', '=', user.id)
        .execute()
      await repo.#setGroups(user.id, groupIds)
      return 'updated'
    })
  }

  async setGroups(userKeys: readonly string[], groupKeys: readonly string[]): Promise<boolean> {
    return this.#db.transaction(async (tx) => {
      const repo = new UserRepository(tx)
      const groupIds = await repo.#groupIds(groupKeys)
      if (!groupIds) return false
      for (const user of await repo.byKeys(userKeys)) await repo.#setGroups(user.id, groupIds)
      return true
    })
  }

  async addToGroup(groupKey: string, userKeys: readonly string[]): Promise<void> {
    const [groupId] = (await this.#groupIds([groupKey])) ?? []
    if (groupId === undefined) return
    for (const user of await this.byKeys(userKeys))
      if (!(await this.#groupIds(user.groupKeys))?.includes(groupId))
        await this.#db.q
          .insertInto('user_group_member')
          .values({ user_id: user.id, user_group_id: groupId })
          .execute()
  }

  async removeFromGroup(groupKey: string, userKeys: readonly string[]): Promise<void> {
    const [groupId] = (await this.#groupIds([groupKey])) ?? []
    if (groupId === undefined) return
    for (const user of await this.byKeys(userKeys))
      await this.#db.q
        .deleteFrom('user_group_member')
        .where('user_id', '=', user.id)
        .where('user_group_id', '=', groupId)
        .execute()
  }

  async setApproved(keys: readonly string[], approved: boolean): Promise<void> {
    for (const user of await this.byKeys(keys))
      await this.#db.q
        .updateTable('user_account')
        .set({
          is_approved: this.#db.dialect.boolValue(approved) as boolean | number,
          update_date: DbDate.toDb(new Date()),
        })
        .where('id', '=', user.id)
        .execute()
  }

  async unlock(keys: readonly string[]): Promise<void> {
    for (const user of await this.byKeys(keys))
      await this.#db.q
        .updateTable('user_account')
        .set({
          is_locked_out: this.#db.dialect.boolValue(false) as boolean | number,
          failed_login_attempts: 0,
          update_date: DbDate.toDb(new Date()),
        })
        .where('id', '=', user.id)
        .execute()
  }

  async setLanguage(key: string, isoCode: string): Promise<void> {
    await this.#db.q
      .updateTable('user_account')
      .set({ language: isoCode, update_date: DbDate.toDb(new Date()) })
      .where('key', '=', normaliseUuid(key))
      .execute()
  }

  async picture(key: string): Promise<PersonPicture | undefined> {
    const row = await pictures(this.#db).where('key', '=', normaliseUuid(key)).executeTakeFirst()
    return row && mapPicture(row)
  }

  /** Everyone with a picture, or a file of one still to be deleted. */
  async withPictures(): Promise<PersonPicture[]> {
    const rows = await pictures(this.#db)
      .where((eb) => eb.or([eb('avatar', 'is not', null), eb('picture_left', 'is not', null)]))
      .orderBy('id')
      .execute()
    return rows.map(mapPicture)
  }

  /** The pictures these people have, those with none left out. */
  async picturesOf(keys: readonly string[]): Promise<Array<{ key: string; avatar: string }>> {
    if (keys.length === 0) return []
    const rows = await this.#db.q
      .selectFrom('user_account')
      .select(['key', 'avatar'])
      .where('key', 'in', keys.map(normaliseUuid))
      .where('avatar', 'is not', null)
      .execute()
    return rows.map((row) => ({ key: normaliseUuid(String(row.key)), avatar: String(row.avatar) }))
  }

  /** Whether one of these addresses is someone's picture. */
  async isPicture(urls: readonly string[]): Promise<boolean> {
    if (urls.length === 0) return false
    const row = await this.#db.q
      .selectFrom('user_account')
      .select('id')
      .where('avatar', 'in', urls)
      .executeTakeFirst()
    return row !== undefined
  }

  /** Changes a picture unless it has changed since `was` was read, saying whether it did. */
  async changePicture(was: PersonPicture, to: PersonPicture): Promise<boolean> {
    return this.#db.transaction(async (tx) => {
      const result = await tx.q
        .updateTable('user_account')
        .set({
          avatar: to.avatar,
          own_picture: this.#db.dialect.boolValue(to.own) as boolean,
          service_picture: to.service,
          service_picture_from: to.serviceFrom,
          service_picture_hash: to.serviceHash,
          picture_left: to.left.join('\n') || null,
          update_date: DbDate.toDb(new Date()),
        })
        .where('key', '=', was.key)
        .where('avatar', was.avatar === null ? 'is' : '=', was.avatar)
        .where('service_picture', was.service === null ? 'is' : '=', was.service)
        .executeTakeFirst()
      const changed = Number(result.numUpdatedRows) > 0
      if (changed && was.avatar !== to.avatar) await pictureChanged(tx, was.key)
      return changed
    })
  }

  /** The files left by a change are deleted, unless another change has left more. */
  async pictureFilesDeleted(key: string, left: readonly string[]): Promise<void> {
    await this.#db.q
      .updateTable('user_account')
      .set({ picture_left: null })
      .where('key', '=', normaliseUuid(key))
      .where('picture_left', '=', left.join('\n'))
      .execute()
  }

  async passwordHash(key: string): Promise<string | null> {
    const row = await this.#db.q
      .selectFrom('user_account')
      .select('password_hash')
      .where('key', '=', normaliseUuid(key))
      .executeTakeFirst()
    return row?.password_hash ?? null
  }

  /** A new security stamp: what a user's sessions and remembered sign-ins were issued under ends (story 479). */
  async renewSecurityStamp(key: string): Promise<void> {
    await this.#db.q
      .updateTable('user_account')
      .set({ security_stamp: crypto.randomUUID(), update_date: DbDate.toDb(new Date()) })
      .where('key', '=', normaliseUuid(key))
      .execute()
  }

  /** An accepted invitation: the user becomes approved and gets their password. */
  async approve(key: string): Promise<void> {
    await this.setApproved([key], true)
  }

  /** Deletes the user and everything that is only theirs. */
  async delete(key: string): Promise<void> {
    const user = await this.byKey(key)
    if (!user) return
    await this.#db.transaction(async (tx) => {
      for (const table of [
        'user_group_member',
        'user_data',
        'user_token',
        'user_client_credential',
        'user_notification',
        'auth_code',
        'auth_token',
        'agent_authorization',
        'user_login_session',
        'publish_request_choice',
      ] as const)
        await tx.q.deleteFrom(table).where('user_id', '=', user.id).execute()
      // Their provider accounts too, which are keyed by the user rather than the row.
      await tx.q
        .deleteFrom('external_login_token')
        .where('external_login_id', 'in', (eb) =>
          eb.selectFrom('external_login').select('id').where('user_or_member_key', '=', user.key),
        )
        .execute()
      await tx.q.deleteFrom('external_login').where('user_or_member_key', '=', user.key).execute()
      await tx.q.deleteFrom('two_factor_login').where('owner_key', '=', user.key).execute()
      await tx.q.deleteFrom('two_factor_recovery_code').where('owner_key', '=', user.key).execute()
      await leaveHandle(tx, user.key)
      // What they wrote stays, under the name they had (story 583).
      for (const table of ['page_comment_told', 'page_comment_email'] as const)
        await tx.q.deleteFrom(table).where('user_key', '=', user.key).execute()
      await tx.q.deleteFrom('user_account').where('id', '=', user.id).execute()
    })
  }

  /** Stores a single-use token's hash for `purpose`, replacing any earlier one. */
  async saveToken(
    userId: number,
    purpose: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<void> {
    await this.#db.q
      .deleteFrom('user_token')
      .where('user_id', '=', userId)
      .where('purpose', '=', purpose)
      .execute()
    await this.#db.q
      .insertInto('user_token')
      .values({
        token_hash: tokenHash,
        user_id: userId,
        purpose,
        expires_at: DbDate.toDb(expiresAt),
      })
      .execute()
  }

  /** Whether the token is the user's live one for `purpose`; consuming removes it. */
  async checkToken(
    userId: number,
    purpose: string,
    tokenHash: string,
    consume: boolean,
    now = new Date(),
  ): Promise<boolean> {
    const row = await this.#db.q
      .selectFrom('user_token')
      .select('expires_at')
      .where('token_hash', '=', tokenHash)
      .where('user_id', '=', userId)
      .where('purpose', '=', purpose)
      .executeTakeFirst()
    const expires = DbDate.fromDb(row?.expires_at)
    if (!expires || expires.getTime() < now.getTime()) return false
    if (consume)
      await this.#db.q.deleteFrom('user_token').where('token_hash', '=', tokenHash).execute()
    return true
  }

  async clientCredentials(userId: number): Promise<string[]> {
    const rows = await this.#db.q
      .selectFrom('user_client_credential')
      .select('client_id')
      .where('user_id', '=', userId)
      .orderBy('client_id')
      .execute()
    return rows.map((r) => String(r.client_id))
  }

  async clientCredentialOwner(
    clientId: string,
  ): Promise<{ userId: number; secretHash: string } | undefined> {
    const row = await this.#db.q
      .selectFrom('user_client_credential')
      .select(['user_id', 'secret_hash'])
      .where('client_id', '=', clientId)
      .executeTakeFirst()
    return row ? { userId: Number(row.user_id), secretHash: String(row.secret_hash) } : undefined
  }

  async addClientCredential(
    userId: number,
    clientId: string,
    secretHash: string,
  ): Promise<boolean> {
    if (await this.clientCredentialOwner(clientId)) return false
    await this.#db.q
      .insertInto('user_client_credential')
      .values({
        client_id: clientId,
        user_id: userId,
        secret_hash: secretHash,
        create_date: DbDate.toDb(new Date()),
      })
      .execute()
    return true
  }

  /** Removes the client id, and ends the sessions signed in with it (story 433). */
  async removeClientCredential(userId: number, clientId: string): Promise<void> {
    await this.#db.transaction(async (tx) => {
      const now = DbDate.toDb(new Date())
      const sessions = await tx.q
        .selectFrom('auth_token')
        .select('session_id')
        .where('user_id', '=', userId)
        .where('client_id', '=', clientId)
        .execute()
      const ids = [...new Set(sessions.map((s) => s.session_id).filter((s): s is string => !!s))]
      await tx.q
        .updateTable('auth_token')
        .set({ revoked_at: now })
        .where('user_id', '=', userId)
        .where('client_id', '=', clientId)
        .where('revoked_at', 'is', null)
        .execute()
      if (ids.length > 0)
        await tx.q
          .updateTable('user_login_session')
          .set({ logged_out_utc: now })
          .where('session_id', 'in', ids)
          .where('logged_out_utc', 'is', null)
          .execute()
      await tx.q
        .deleteFrom('user_client_credential')
        .where('user_id', '=', userId)
        .where('client_id', '=', clientId)
        .execute()
    })
  }

  /** Story 433: each client id an account holds, when it was added and last used. */
  async clientCredentialDetails(userId: number): Promise<ClientCredentialDetail[]> {
    const rows = await this.#db.q
      .selectFrom('user_client_credential')
      .select(['client_id', 'create_date', 'last_used_at', 'old_secret_until'])
      .where('user_id', '=', userId)
      .orderBy('client_id')
      .execute()
    const now = Date.now()
    return rows.map((row) => {
      const until = DbDate.fromDb(row.old_secret_until)
      return {
        clientId: String(row.client_id),
        addedAt: DbDate.fromDb(row.create_date) ?? new Date(0),
        lastUsedAt: DbDate.fromDb(row.last_used_at),
        oldSecretUntil: until && until.getTime() > now ? until : undefined,
      }
    })
  }

  /**
   * Story 433: a new secret for the client id. The one it replaces keeps working until
   * `oldUntil`, or stops at once without one.
   */
  async replaceClientSecret(
    clientId: string,
    secretHash: string,
    oldUntil: Date | undefined,
  ): Promise<boolean> {
    const found = await this.clientCredentialOwner(clientId)
    if (!found) return false
    await this.#db.q
      .updateTable('user_client_credential')
      .set({
        secret_hash: secretHash,
        old_secret_hash: oldUntil ? found.secretHash : null,
        old_secret_until: oldUntil ? DbDate.toDb(oldUntil) : null,
      })
      .where('client_id', '=', clientId)
      .execute()
    return true
  }

  /** Story 433: the client id was used now; written at most once an hour. */
  async touchClientCredential(clientId: string, now = new Date()): Promise<void> {
    const hourAgo = DbDate.toDb(new Date(now.getTime() - 60 * 60 * 1000))
    await this.#db.q
      .updateTable('user_client_credential')
      .set({ last_used_at: DbDate.toDb(now) })
      .where('client_id', '=', clientId)
      .where((eb) => eb.or([eb('last_used_at', 'is', null), eb('last_used_at', '<', hourAgo)]))
      .execute()
  }

  /**
   * The user's groups' grants, languages and start node positions, for access
   * checks; the given groups' instead, when they are given (story 314).
   */
  async access(userId: number, groupKeys?: readonly string[]): Promise<UserAccessData> {
    const groups = await new UserGroupRepository(this.#db).byKeys(
      groupKeys ?? (await this.byId(userId))?.groupKeys ?? [],
    )
    const nodeIds: Record<string, number> = {}
    for (const group of groups)
      for (const tree of TREES) {
        const key = group.startNodes[tree].key
        if (key) nodeIds[key] = 0
      }
    const keys = Object.keys(nodeIds)
    const rows =
      keys.length > 0
        ? await this.#db.q
            .selectFrom('node')
            .select(NODE_COLUMNS)
            .where('unique_id', 'in', keys)
            // Story 436: Main's item under a key last, so the map keeps it.
            .orderBy((eb) => eb.case().when('workspace_id', 'is', null).then(1).else(0).end())
            .execute()
        : []
    const byKey = new Map(rows.map((r) => [normaliseUuid(String(r.unique_id)), mapNode(r)]))
    const chains = await this.#chains([...byKey.values()])
    const pathOf = (key: string): StartNodePath | undefined => {
      const node = byKey.get(key)
      return node && !node.trashed ? chains.get(node.id) : undefined
    }
    const positions = (selection: { root: boolean; keys: readonly string[] }): StartNodePath[] => [
      ...(selection.root ? [[] as StartNodePath] : []),
      ...selection.keys.flatMap((key) => {
        const path = pathOf(key)
        return path ? [path] : []
      }),
    ]
    const languageRows =
      groups.length > 0
        ? await this.#db.q
            .selectFrom('user_group_language as gl')
            .innerJoin('language as l', 'l.id', 'gl.language_id')
            .select('l.iso_code')
            .distinct()
            .where(
              'gl.user_group_id',
              'in',
              groups.map((g) => g.id),
            )
            .execute()
        : []
    return {
      groups: groups.map((group) => {
        const granular = new Map<string, string[]>()
        const properties = new Map<string, string[]>()
        for (const row of group.granular)
          if (row.context === 'Document' && row.key) {
            const verbs = granular.get(row.key) ?? []
            if (row.permission) verbs.push(row.permission)
            granular.set(row.key, verbs)
          } else if (row.context === 'DocumentTypeProperty' && row.key) {
            // `<property type key>|<verb>`; an empty verb is an explicit "nothing"
            const [propertyType, verb = ''] = row.permission.split('|')
            if (!propertyType) continue
            const key = propertyType.toLowerCase()
            const verbs = properties.get(key) ?? []
            if (verb) verbs.push(verb)
            properties.set(key, verbs)
          }
        return {
          key: group.key,
          alias: group.alias,
          defaults: group.permissions,
          sharedFields: group.sharedFields,
          granular,
          properties,
        }
      }),
      languages: languageRows.map((l) => String(l.iso_code)),
      hasAccessToAllLanguages: groups.some((g) => g.hasAccessToAllLanguages),
      groupStartNodes: Object.fromEntries(
        TREES.map((tree) => [
          tree,
          groups.flatMap((g) =>
            positions({
              root: g.startNodes[tree].root,
              keys: g.startNodes[tree].key ? [g.startNodes[tree].key as string] : [],
            }),
          ),
        ]),
      ) as Record<StartNodeTree, StartNodePath[]>,
    }
  }

  /** Each node's ancestor keys then its own, root first. */
  async #chains(nodes: readonly NodeRow[]): Promise<Map<number, string[]>> {
    const ancestorIds = nodes.flatMap((n) =>
      n.path
        .split(',')
        .map(Number)
        .filter((id) => id > 0),
    )
    const all = await this.#nodeKeys(ancestorIds)
    return new Map(
      nodes.map((n) => [
        n.id,
        n.path
          .split(',')
          .map(Number)
          .filter((id) => id > 0)
          .flatMap((id) => {
            const node = all.get(id)
            return node ? [node.key] : []
          }),
      ]),
    )
  }
}

const GROUP_COLUMNS = [
  'id',
  'key',
  'alias',
  'name',
  'description',
  'icon',
  'has_access_to_all_languages',
  'changes_shared_fields',
  'start_content_id',
  'start_media_id',
  'start_element_id',
  'start_blueprint_id',
  'start_content_key',
  'start_media_key',
  'start_element_key',
  'start_blueprint_key',
] as const

const GROUP_START_COLUMN: Record<StartNodeTree, string> = {
  document: 'start_content_id',
  media: 'start_media_id',
  element: 'start_element_id',
  blueprint: 'start_blueprint_id',
}

/** Story 405: where a start node is held by key while its item is not here. */
const GROUP_START_KEY_COLUMN: Record<StartNodeTree, string> = {
  document: 'start_content_key',
  media: 'start_media_key',
  element: 'start_element_key',
  blueprint: 'start_blueprint_key',
}

const groups = (db: Db) => db.q.selectFrom('user_group').select(GROUP_COLUMNS)

export class UserGroupRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  async #hydrate(rows: Record<string, unknown>[]): Promise<UserGroupRecord[]> {
    if (rows.length === 0) return []
    const ids = rows.map((r) => Number(r.id))
    const keys = rows.map((r) => normaliseUuid(String(r.key)))
    const sections = await this.#db.q
      .selectFrom('user_group_section')
      .select(['user_group_id', 'app_alias'])
      .where('user_group_id', 'in', ids)
      .execute()
    const languages = await this.#db.q
      .selectFrom('user_group_language as gl')
      .innerJoin('language as l', 'l.id', 'gl.language_id')
      .select(['gl.user_group_id', 'l.iso_code'])
      .where('gl.user_group_id', 'in', ids)
      .orderBy('l.iso_code')
      .execute()
    const permissions = await this.#db.q
      .selectFrom('user_group_permission')
      .select(['user_group_key', 'permission'])
      .where('user_group_key', 'in', keys)
      .orderBy('id')
      .execute()
    const granular = await this.#db.q
      .selectFrom('user_group_granular_permission')
      .select(['user_group_key', 'unique_id', 'permission', 'context'])
      .where('user_group_key', 'in', keys)
      .orderBy('id')
      .execute()
    const owners = await this.#db.q
      .selectFrom('user_group_owner')
      .select(['user_group_key', 'owner_group_key'])
      .where('user_group_key', 'in', keys)
      .execute()
    const startIds = rows.flatMap((r) =>
      TREES.map((tree) => Number(r[GROUP_START_COLUMN[tree]] ?? 0)),
    )
    const nodes = new Map<number, string>()
    const positive = [...new Set(startIds.filter((id) => id > 0))]
    if (positive.length > 0)
      for (const row of await this.#db.q
        .selectFrom('node')
        .select(['id', 'unique_id'])
        .where('id', 'in', positive)
        .execute())
        nodes.set(Number(row.id), normaliseUuid(String(row.unique_id)))
    // Story 405: held start nodes, and which of them have arrived since.
    const heldKeys = [
      ...new Set(
        rows.flatMap((r) =>
          TREES.flatMap((tree) => {
            const held = r[GROUP_START_KEY_COLUMN[tree] as keyof typeof r]
            return typeof held === 'string' && held ? [normaliseUuid(held)] : []
          }),
        ),
      ),
    ]
    const arrived = new Set<string>()
    if (heldKeys.length > 0)
      for (const row of await this.#db.q
        .selectFrom('node')
        .select('unique_id')
        .where('unique_id', 'in', heldKeys)
        .where('workspace_id', 'is', null)
        .execute())
        arrived.add(normaliseUuid(String(row.unique_id)))

    return rows.map((row) => {
      const id = Number(row.id)
      const key = normaliseUuid(String(row.key))
      const start = (tree: StartNodeTree): GroupStartNode => {
        const value = row[GROUP_START_COLUMN[tree]]
        const held = row[GROUP_START_KEY_COLUMN[tree] as keyof typeof row]
        if ((value === null || value === undefined) && typeof held === 'string' && held) {
          const key = normaliseUuid(held)
          return { root: false, key, ...(arrived.has(key) ? {} : { waiting: true }) }
        }
        if (value === null || value === undefined) return { root: false, key: null }
        const nodeId = Number(value)
        if (nodeId === ROOT_ID) return { root: true, key: null }
        return { root: false, key: nodes.get(nodeId) ?? null }
      }
      return {
        id,
        key,
        alias: String(row.alias),
        name: String(row.name),
        description: (row.description as string | null) ?? null,
        icon: (row.icon as string | null) ?? null,
        // A name from before is read as the one beside it (migrations 165 and 173), and story 854's areas not at all.
        sections: [
          ...new Set(
            sections
              .filter((s) => Number(s.user_group_id) === id)
              .map((s) => currentArea(String(s.app_alias)))
              .filter((area) => !droppedArea(area)),
          ),
        ],
        languages: languages
          .filter((l) => Number(l.user_group_id) === id)
          .map((l) => String(l.iso_code)),
        hasAccessToAllLanguages: fromDbBool(row.has_access_to_all_languages),
        sharedFields: fromDbBool(row.changes_shared_fields),
        startNodes: {
          document: start('document'),
          media: start('media'),
          element: start('element'),
          blueprint: start('blueprint'),
        },
        permissions: withoutLoneReview(
          [
            ...new Set(
              permissions
                .filter((p) => normaliseUuid(String(p.user_group_key)) === key)
                .map((p) => currentVerb(String(p.permission))),
            ),
          ],
          [{ alias: String(row.alias) }],
        ),
        granular: [
          ...new Map(
            granular
              .filter((g) => normaliseUuid(String(g.user_group_key)) === key)
              .map((g) => {
                const held = {
                  key: g.unique_id ? normaliseUuid(String(g.unique_id)) : null,
                  permission: currentVerb(String(g.permission)),
                  context: String(g.context),
                }
                return [`${held.key} ${held.permission} ${held.context}`, held] as const
              }),
          ).values(),
        ],
        owners: owners
          .filter((o) => normaliseUuid(String(o.user_group_key)) === key)
          .map((o) => normaliseUuid(String(o.owner_group_key))),
      }
    })
  }

  async all(): Promise<UserGroupRecord[]> {
    return this.#hydrate(await groups(this.#db).orderBy('name').execute())
  }

  async byKeys(keys: readonly string[]): Promise<UserGroupRecord[]> {
    const wanted = keys.filter((k) => /^[0-9a-f-]{32,36}$/i.test(k)).map(normaliseUuid)
    if (wanted.length === 0) return []
    return this.#hydrate(
      await groups(this.#db).where('key', 'in', wanted).orderBy('name').execute(),
    )
  }

  async byKey(key: string): Promise<UserGroupRecord | undefined> {
    return (await this.byKeys([key]))[0]
  }

  async byAlias(alias: string): Promise<UserGroupRecord | undefined> {
    return (await this.#hydrate(await groups(this.#db).where('alias', '=', alias).execute()))[0]
  }

  /** The keys of the groups that any of `groupKeys` owns. */
  async ownedBy(groupKeys: readonly string[]): Promise<string[]> {
    if (groupKeys.length === 0) return []
    const rows = await this.#db.q
      .selectFrom('user_group_owner')
      .select('user_group_key')
      .distinct()
      .where('owner_group_key', 'in', groupKeys.map(normaliseUuid))
      .execute()
    return rows.map((r) => normaliseUuid(String(r.user_group_key)))
  }

  /** Replaces the groups that own `key`; false when it or one of them does not exist. */
  async setOwners(key: string, ownerKeys: readonly string[]): Promise<boolean> {
    const group = normaliseUuid(key)
    const owners = [...new Set(ownerKeys.map(normaliseUuid))]
    if ((await this.byKeys([group, ...owners])).length !== new Set([group, ...owners]).size)
      return false
    await this.#db.transaction(async (tx) => {
      await tx.q.deleteFrom('user_group_owner').where('user_group_key', '=', group).execute()
      for (const owner of owners)
        await tx.q
          .insertInto('user_group_owner')
          .values({ user_group_key: group, owner_group_key: owner })
          .execute()
    })
    return true
  }

  /** How many users each group has, by group key. */
  async memberCounts(): Promise<Map<string, number>> {
    const rows = await this.#db.q
      .selectFrom('user_group as g')
      .leftJoin('user_group_member as m', 'm.user_group_id', 'g.id')
      .select((eb) => ['g.key', eb.fn.count<number>('m.user_id').as('n')])
      .groupBy('g.key')
      .execute()
    return new Map(rows.map((r) => [normaliseUuid(String(r.key)), Number(r.n)]))
  }

  /**
   * Creates or replaces the group. 'missing-node' names the tree whose start
   * node does not exist; 'missing-language' a language that does not.
   */
  async save(
    input: UserGroupInput,
  ): Promise<'saved' | 'missing-language' | { missingNode: StartNodeTree }> {
    return this.#db.transaction(async (tx) => {
      const users = new UserRepository(tx)
      const starts: Record<StartNodeTree, number | null> = {
        document: null,
        media: null,
        element: null,
        blueprint: null,
      }
      const held: Record<StartNodeTree, string | null> = {
        document: null,
        media: null,
        element: null,
        blueprint: null,
      }
      for (const tree of TREES) {
        const start = input.startNodes[tree]
        if (start.root) starts[tree] = ROOT_ID
        else if (start.key) {
          const ids = await users.nodeIds([start.key])
          // Story 405: one not here yet is held by key, giving no start until it arrives.
          if (!ids && input.holdStartNodes) held[tree] = normaliseUuid(start.key)
          else if (!ids) return { missingNode: tree }
          else starts[tree] = ids.get(normaliseUuid(start.key)) ?? null
        }
      }
      const key = normaliseUuid(input.key)
      const existing = await new UserGroupRepository(tx).byKey(key)
      // Story 635: a group given the Library with no Library folder is given all of it.
      if (
        !input.startsAsGiven &&
        input.sections.includes('library') &&
        !existing?.sections.includes('library') &&
        starts.element === null &&
        held.element === null
      )
        starts.element = ROOT_ID
      const languageIds: number[] = []
      if (input.languages.length > 0) {
        const rows = await tx.q
          .selectFrom('language')
          .select(['id', 'iso_code'])
          .where('iso_code', 'in', input.languages)
          .execute()
        if (rows.length !== new Set(input.languages).size) return 'missing-language'
        languageIds.push(...rows.map((r) => Number(r.id)))
      }
      const now = DbDate.toDb(new Date())
      const values = {
        alias: input.alias,
        name: input.name,
        description: input.description,
        icon: input.icon,
        has_access_to_all_languages: tx.dialect.boolValue(input.hasAccessToAllLanguages) as
          | boolean
          | number,
        start_content_id: starts.document,
        start_media_id: starts.media,
        start_element_id: starts.element,
        start_blueprint_id: starts.blueprint,
        start_content_key: held.document,
        start_media_key: held.media,
        start_element_key: held.element,
        start_blueprint_key: held.blueprint,
        changes_shared_fields: tx.dialect.boolValue(input.sharedFields) as boolean,
      }
      if (existing)
        await tx.q
          .updateTable('user_group')
          .set({ ...values, update_date: now })
          .where('id', '=', existing.id)
          .execute()
      else
        await tx.q
          .insertInto('user_group')
          .values({ key, ...values, create_date: now, update_date: now })
          .execute()
      const id = Number(
        (await tx.q.selectFrom('user_group').select('id').where('key', '=', key).executeTakeFirst())
          ?.id,
      )
      await tx.q.deleteFrom('user_group_section').where('user_group_id', '=', id).execute()
      // Story 663: whatever name arrived, the one stored is today's.
      for (const section of new Set(input.sections.map(currentArea))) {
        if (droppedArea(section)) continue
        await tx.q
          .insertInto('user_group_section')
          .values({ user_group_id: id, app_alias: section })
          .execute()
      }
      await tx.q.deleteFrom('user_group_language').where('user_group_id', '=', id).execute()
      for (const languageId of languageIds)
        await tx.q
          .insertInto('user_group_language')
          .values({ user_group_id: id, language_id: languageId })
          .execute()
      await tx.q.deleteFrom('user_group_permission').where('user_group_key', '=', key).execute()
      for (const permission of withoutLoneReview(
        [...new Set(input.permissions.map(currentVerb))],
        [input],
      ))
        await tx.q
          .insertInto('user_group_permission')
          .values({ user_group_key: key, permission })
          .execute()
      await tx.q
        .deleteFrom('user_group_granular_permission')
        .where('user_group_key', '=', key)
        .execute()
      for (const row of input.granular)
        await tx.q
          .insertInto('user_group_granular_permission')
          .values({
            user_group_key: key,
            unique_id: row.key ? normaliseUuid(row.key) : null,
            permission: row.permission,
            context: row.context,
          })
          .execute()
      return 'saved'
    })
  }

  /** Where a file says a group's blueprints start, its folder made if it is not here. */
  async #blueprintStart(named: string): Promise<GroupStartNode> {
    if (named === 'all') return { root: true, key: null }
    if (named === 'none') return { root: false, key: null }
    const folders = new FolderRepository(
      this.#db,
      ObjectTypes.DocumentBlueprintContainer,
      ObjectTypes.DocumentBlueprint,
    )
    return { root: false, key: await folders.ensurePath(named.split('/').filter(Boolean)) }
  }

  /**
   * Creates or updates the groups a site declares in files (story 228), by
   * alias: their name, description, icon, sections, verbs and languages. Start
   * nodes, per-page permissions and members are the environment's, and kept.
   */
  async syncDeclared(groups: readonly DeclaredUserGroup[]): Promise<{
    created: string[]
    updated: string[]
  }> {
    const created: string[] = []
    const updated: string[] = []
    const none: GroupStartNode = { root: false, key: null }
    const defaultLanguage = (
      await this.#db.q
        .selectFrom('language')
        .select('iso_code')
        .where('is_default', '=', this.#db.dialect.boolValue(true) as boolean)
        .executeTakeFirst()
    )?.iso_code?.toLowerCase()
    for (const group of groups) {
      const existing = await this.byAlias(group.alias)
      const languages = group.languages === 'all' ? [] : [...group.languages]
      const input: UserGroupInput = {
        key: existing?.key ?? crypto.randomUUID(),
        alias: group.alias,
        name: group.name,
        description: group.description ?? null,
        icon: group.icon ?? null,
        sections: [...group.sections],
        languages,
        hasAccessToAllLanguages: group.languages === 'all',
        // A group that names neither keeps this site's choice; a new one has what it had before.
        sharedFields:
          group.sharedFields ??
          existing?.sharedFields ??
          (group.languages === 'all' ||
            (defaultLanguage !== undefined &&
              languages.some((iso) => iso.toLowerCase() === defaultLanguage))),
        startNodes: {
          ...(existing?.startNodes ?? { document: none, media: none, element: none }),
          blueprint:
            group.blueprints !== undefined
              ? await this.#blueprintStart(group.blueprints)
              : (existing?.startNodes.blueprint ??
                (group.sections.map(currentArea).includes('code')
                  ? { root: true, key: null }
                  : none)),
        },
        permissions: [...group.permissions],
        granular: existing?.granular ?? [],
      }
      if (existing && sameDeclared(existing, input)) continue
      const saved = await this.save(input)
      if (saved === 'missing-language')
        throw new DeclaredGroupsRefused(
          `The user group "${group.alias}" names a language the site does not have: ${languages.join(', ')}.`,
        )
      if (saved !== 'saved')
        throw new DeclaredGroupsRefused(
          `The user group "${group.alias}" keeps a start node that no longer exists.`,
        )
      ;(existing ? updated : created).push(group.alias)
    }
    // Owners second, once every group they name exists.
    for (const group of groups) {
      if (!group.owners) continue
      const record = await this.byAlias(group.alias)
      if (!record) continue
      const keys: string[] = []
      for (const alias of group.owners) {
        const owner = await this.byAlias(alias)
        if (!owner)
          throw new DeclaredGroupsRefused(
            `The user group "${group.alias}" names an owner the site does not have: ${alias}.`,
          )
        keys.push(owner.key)
      }
      if (sameSet(record.owners, keys)) continue
      await this.setOwners(record.key, keys)
      if (!created.includes(group.alias) && !updated.includes(group.alias))
        updated.push(group.alias)
    }
    return { created, updated }
  }

  async delete(key: string): Promise<void> {
    const group = await this.byKey(key)
    if (!group) return
    await this.#db.transaction(async (tx) => {
      await tx.q.deleteFrom('user_group_member').where('user_group_id', '=', group.id).execute()
      await tx.q.deleteFrom('user_group_section').where('user_group_id', '=', group.id).execute()
      await tx.q.deleteFrom('user_group_language').where('user_group_id', '=', group.id).execute()
      await tx.q
        .deleteFrom('user_group_permission')
        .where('user_group_key', '=', group.key)
        .execute()
      await tx.q
        .deleteFrom('user_group_granular_permission')
        .where('user_group_key', '=', group.key)
        .execute()
      await tx.q
        .deleteFrom('user_group_owner')
        .where((eb) =>
          eb.or([eb('user_group_key', '=', group.key), eb('owner_group_key', '=', group.key)]),
        )
        .execute()
      // Story 451: a workspace shared with it is no longer.
      await tx.q
        .deleteFrom('workspace_group')
        .where('group_key', '=', normaliseUuid(group.key))
        .execute()
      await tx.q.deleteFrom('user_group').where('id', '=', group.id).execute()
    })
  }
}
