/**
 * Users, user groups and user data over the identity tables, with Umbraco's
 * rules about who may see and change whom: only admins see or touch admins,
 * a non-admin may only hand out groups and start nodes they hold themselves,
 * and nobody deletes or disables their own account.
 */

import type {
  HandoverAsked,
  NodeLookup,
  Principal,
  Result,
  UserDataPort,
  UserGroupInput,
  UserGroupPort,
  UserGroupResponse,
  UserGroupStatus,
  UserPort,
  UserResponse,
  UserStatus,
} from '@crombolo/api-management/domain'
import {
  generateToken,
  hashPassword,
  hashToken,
  passwordConfigJson,
  verifyPassword,
} from '@crombolo/auth'
import {
  DEFAULT_PASSWORD_CONFIGURATION,
  generateUserPassword,
  isValidEmail,
  isValidPassword,
  normaliseUuid,
  ObjectTypes,
  type Page,
  permissionsForPath,
  sectionAppAlias,
  sectionName,
} from '@crombolo/core'
import {
  type AuditEntryInput,
  type AuditSource,
  type Db,
  DbDate,
  ExternalLoginRepository,
  externalLoginProvider,
  FolderRepository,
  type GranularPermission,
  handleTyped,
  isHandle,
  SUPER_USER_KEY,
  UserDataRepository,
  UserGroupRepository,
  type UserRecord,
  UserRepository,
  userState,
} from '@crombolo/data'
import type { SchemaUserGroup } from '@crombolo/schema'
import { loadAccess } from '../access.ts'
import { hasAllThatUserHas } from '../access-compared.ts'
import { type CromboloConfig, groupsManaged, type UsersSetting } from '../config.ts'
import { mayBeOwned } from '../group-places.ts'
import { managedUserPorts } from '../managed-users.ts'
import type { MediaFileStore } from '../media-files.ts'
import { avatarUrls, createPersonPictures, PictureRefused } from '../person-pictures.ts'
import { accountUses, serviceAccountUses } from '../service-accounts.ts'
import type { WorkspaceHandover } from '../workspace-handover.ts'
import { recordAudit } from './audit.ts'

const INVITE_HOURS = 72
const RESET_HOURS = 24
/** Umbraco's system groups: their alias is fixed and they cannot be deleted. */
const SYSTEM_GROUPS = new Set(['admin', 'sensitiveData', 'translator'])
/**
 * Namespaces an API user's client ID away from the backoffice client's own,
 * which is `umbraco-back-office` and stays as it is — the vendored client sends
 * it. Migration 020 renamed the credentials that carried the old prefix.
 */
const CLIENT_ID_PREFIX = 'crombolo-back-office-'
const ISO_CODE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i

const iso = (date: Date | undefined) => (date ? date.toISOString() : null)
const refs = (keys: readonly string[]) => keys.map((id) => ({ id }))

function toUserResponse(user: UserRecord, adminKey: string | undefined): UserResponse {
  return {
    id: user.key,
    languageIsoCode: user.languageIsoCode,
    documentStartNodeIds: refs(user.startNodes.document.keys),
    hasDocumentRootAccess: user.startNodes.document.root,
    mediaStartNodeIds: refs(user.startNodes.media.keys),
    hasMediaRootAccess: user.startNodes.media.root,
    elementStartNodeIds: refs(user.startNodes.element.keys),
    hasElementRootAccess: user.startNodes.element.root,
    documentBlueprintStartNodeIds: refs(user.startNodes.blueprint.keys),
    hasDocumentBlueprintRootAccess: user.startNodes.blueprint.root,
    avatarUrls: avatarUrls(user.avatar),
    state: userState(user),
    failedLoginAttempts: user.failedLoginAttempts,
    createDate: user.createDate.toISOString(),
    updateDate: user.updateDate.toISOString(),
    lastLoginDate: iso(user.lastLoginDate),
    lastLockoutDate: iso(user.lastLockoutDate),
    lastPasswordChangeDate: iso(user.lastPasswordChangeDate),
    isAdmin: adminKey !== undefined && user.groupKeys.includes(adminKey),
    kind: user.kind,
    email: user.email,
    userName: user.userName,
    name: user.name,
    userGroupIds: refs(user.groupKeys),
  }
}

export interface UserPortOptions {
  config: Pick<
    CromboloConfig,
    | 'usernameIsEmail'
    | 'applicationUrl'
    | 'sendUserLink'
    | 'allowPasswordReset'
    | 'backOfficePath'
    | 'backofficeIdentityProviders'
  > & {
    users?: UsersSetting
    groups?: UsersSetting
    content?: { actAs?: string }
    members?: { actAs?: string }
  }
  mediaFiles: MediaFileStore
  nodes: NodeLookup
  /** The groups the site's files declare (story 228). */
  declaredGroups?: () => DeclaredGroups
  /** Story 433: what each client id is used for; read from `config` when not given. */
  serviceAccountUses?: () => (clientId: string) => string[]
  /** Signs a user out everywhere, as a password change set by someone else does. */
  endSessions: (userId: number) => Promise<void>
  /** A group save changed what it may do on these pages (story 045: the "rights" notification). */
  onPagePermissionsChanged?: (principal: Principal, nodeKeys: string[]) => void | Promise<void>
  /** Story 682: hands open workspaces over as a change takes their owner's rights away. */
  handover?: () => WorkspaceHandover | undefined
  /** Where a refusal's audit entry says it came from; `request` unless given. */
  auditSource?: AuditSource
}

type UserPorts = { users: UserPort; groups: UserGroupPort; userData: UserDataPort }

/**
 * The users, groups and user data ports. Story 682: each change that can take rights away
 * goes through the workspace handover, made on its transaction, its effects outside the
 * database (ending sessions, notifying, writing a group's file) only once it has been kept.
 */
export function createUserPorts(db: Db, options: UserPortOptions): UserPorts {
  const ports = buildUserPorts(db, options, (entry) => recordAudit(db, entry))
  const { handover } = options
  if (!handover) return ports
  const directories = new Set([
    ...(options.config.users?.managedBy ?? []),
    ...(options.config.groups?.managedBy ?? []),
  ])
  const membersOf = async (groupKeys: readonly string[]) => {
    const wanted = new Set(groupKeys.map(normaliseUuid))
    return (await new UserRepository(db).all())
      .filter((u) => u.groupKeys.some((k) => wanted.has(k)))
      .map((u) => u.key)
  }
  const changing = async <T extends string>(
    principal: Principal,
    asked: HandoverAsked | undefined,
    people: () => Promise<readonly string[]>,
    run: (on: UserPorts) => Promise<T>,
  ): Promise<T> => {
    const handing = handover()
    // A directory keeping people's groups has nobody to ask: the last approval checks (story 665).
    if (!handing || (principal.viaClient && directories.has(principal.viaClient))) return run(ports)
    const later: Array<() => void | Promise<void>> = []
    const refusals: AuditEntryInput[] = []
    const declared = options.declaredGroups
    const deferred: UserPortOptions = {
      ...options,
      endSessions: async (userId) => {
        later.push(() => options.endSessions(userId))
      },
      onPagePermissionsChanged: options.onPagePermissionsChanged
        ? (by, keys) => {
            later.push(() => options.onPagePermissionsChanged?.(by, keys))
          }
        : undefined,
      declaredGroups: declared
        ? () => {
            const groups = declared()
            return {
              groups: groups.groups,
              writable: groups.writable,
              write: (group) => {
                later.push(() => groups.write(group))
              },
            }
          }
        : undefined,
    }
    const result = await handing.change({
      by: principal,
      people: await people(),
      newOwner: asked?.newOwner,
      apply: (tx) =>
        run(
          buildUserPorts(tx, deferred, async (entry) => {
            refusals.push(entry)
          }),
        ),
      made: (status) => status === 'Success',
    })
    if (result === 'Success') for (const effect of later) await effect()
    // Its transaction was undone, so a refusal is written once that is over.
    if (refusals.length > 0) await recordAudit(db, refusals)
    return result
  }
  const { users, groups } = ports
  return {
    ...ports,
    users: {
      ...users,
      update: (principal, key, input, asked) =>
        changing(
          principal,
          asked,
          async () => [key],
          (on) => on.users.update(principal, key, input),
        ),
      setApproved: (principal, keys, approved, asked) =>
        approved
          ? users.setApproved(principal, keys, approved)
          : changing(
              principal,
              asked,
              async () => keys,
              (on) => on.users.setApproved(principal, keys, approved),
            ),
      setGroups: (principal, keys, groupKeys, asked) =>
        changing(
          principal,
          asked,
          async () => keys,
          (on) => on.users.setGroups(principal, keys, groupKeys),
        ),
    },
    groups: {
      ...groups,
      update: (principal, key, input, asked) =>
        changing(
          principal,
          asked,
          () => membersOf([key]),
          (on) => on.groups.update(principal, key, input),
        ),
      delete: (principal, keys, asked) =>
        changing(
          principal,
          asked,
          () => membersOf(keys),
          (on) => on.groups.delete(principal, keys),
        ),
      removeUsers: (principal, key, userKeys, asked) =>
        changing(
          principal,
          asked,
          async () => userKeys,
          (on) => on.groups.removeUsers(principal, key, userKeys),
        ),
    },
  }
}

function buildUserPorts(
  db: Db,
  options: UserPortOptions,
  audit: (entry: AuditEntryInput) => Promise<void>,
): UserPorts {
  const users = new UserRepository(db)
  const groups = new UserGroupRepository(db)
  const pictures = createPersonPictures(db, options.mediaFiles)
  const { config, nodes } = options
  const adminKey = async () => (await groups.byAlias('admin'))?.key
  const isAdmin = (user: UserRecord, admin: string | undefined) =>
    admin !== undefined && user.groupKeys.includes(admin)

  /**
   * Umbraco's `UserPermissionByResource`: only an admin may act on an admin. Story 433:
   * and on a service account.
   */
  const mayActOn = async (principal: Principal, targets: readonly UserRecord[]) => {
    if (principal.isAdmin) return true
    const admin = await adminKey()
    return !targets.some((t) => isAdmin(t, admin) || t.kind === 'Api')
  }

  /** Story 857: whether the caller has everything this user has, or keeps the site's users. */
  const mayChangeSignIn = async (principal: Principal, user: UserRecord) =>
    principal.isAdmin ||
    (principal.viaClient !== undefined &&
      (config.users?.managedBy ?? []).includes(principal.viaClient)) ||
    (await hasAllThatUserHas(db, nodes, principal, user.id))

  /** The status a change to how a user signs in is refused with, once the audit log has it. */
  const signInRefusal = async (
    principal: Principal,
    user: UserRecord,
    tried: string,
  ): Promise<'Forbidden' | 'HasMoreAccess' | undefined> => {
    const refused = !(await mayActOn(principal, [user]))
      ? 'Forbidden'
      : (await mayChangeSignIn(principal, user))
        ? undefined
        : 'HasMoreAccess'
    if (refused)
      await audit({
        category: 'user',
        action: 'SignInChangeRefused',
        source: options.auditSource ?? 'request',
        userKey: principal.id,
        userName: principal.name,
        entityType: 'User',
        entityKey: user.key,
        entityName: user.name,
        detail: tried,
      })
    return refused
  }

  /** Story 433: what the accounts' client ids are used for, from the config. */
  const usesOf = async (targets: readonly UserRecord[]) => {
    const uses = options.serviceAccountUses?.() ?? serviceAccountUses(config)
    const out: string[] = []
    for (const target of targets.filter((t) => t.kind === 'Api'))
      out.push(...accountUses(uses, await users.clientCredentials(target.id)))
    return out
  }
  /** Story 433: a person's Users lists people; service accounts are in Settings. */
  const people = (principal: Principal) => (user: UserRecord) =>
    principal.viaClient !== undefined || user.kind !== 'Api'

  /** Umbraco's `UserEditorAuthorizationHelper`: who may give which groups to whom. */
  /** Story 302: each group added to or taken from a user must be one the caller owns. */
  const mayAssignGroups = async (
    principal: Principal,
    target: UserRecord | undefined,
    groupKeys: readonly string[],
  ) => {
    if (principal.isAdmin) return true
    const admin = await adminKey()
    if (target && isAdmin(target, admin)) return false
    const wanted = new Set(groupKeys.map(normaliseUuid))
    const had = new Set(target?.groupKeys ?? [])
    const changed = [
      ...[...wanted].filter((k) => !had.has(k)),
      ...[...had].filter((k) => !wanted.has(k)),
    ]
    if (changed.length === 0) return true
    const owned = new Set(await groups.ownedBy(principal.groupKeys))
    return changed.every((k) => owned.has(k))
  }

  const visibleTo = async (principal: Principal) => {
    const admin = await adminKey()
    return (user: UserRecord) =>
      (normaliseUuid(principal.id) === SUPER_USER_KEY || user.key !== SUPER_USER_KEY) &&
      (principal.isAdmin || !isAdmin(user, admin))
  }

  const validateIdentity = async (
    input: { email: string; userName: string; name: string },
    self?: UserRecord,
  ): Promise<UserStatus> => {
    if (!isValidEmail(input.email)) return 'InvalidEmail'
    if (!input.userName) return 'InvalidUserName'
    if (config.usernameIsEmail && input.userName.toLowerCase() !== input.email.toLowerCase())
      return 'UserNameIsNotEmail'
    const byName = await users.byUserName(input.userName)
    if (byName && byName.key !== self?.key) return 'DuplicateUserName'
    const byEmail = await users.byEmail(input.email)
    if (byEmail && byEmail.key !== self?.key) return 'DuplicateEmail'
    return 'Success'
  }

  const sendLink = async (user: UserRecord, kind: 'invite' | 'reset', message: string | null) => {
    if (!config.sendUserLink) return false
    const token = generateToken(32)
    const hours = kind === 'invite' ? INVITE_HOURS : RESET_HOURS
    await users.saveToken(user.id, kind, hashToken(token), new Date(Date.now() + hours * 3_600_000))
    const flow =
      kind === 'invite'
        ? `flow=invite-user&userId=${user.key}&inviteCode=${encodeURIComponent(token)}`
        : `flow=reset-password&userId=${user.key}&resetCode=${encodeURIComponent(token)}`
    try {
      await config.sendUserLink({
        kind,
        to: { name: user.name, email: user.email },
        link: `${config.applicationUrl}${config.backOfficePath}/login?${flow}`,
        message,
      })
    } catch {
      // The provider rejected it or could not be reached. The sender has already
      // logged why; here it is only the difference between `Success` and
      // `CannotInvite`, and the saved token stays valid for a resend.
      return false
    }
    return true
  }

  const setPassword = async (user: UserRecord, password: string) => {
    await db.q
      .updateTable('user_account')
      .set({
        password_hash: await hashPassword(password),
        password_config: passwordConfigJson(),
        security_stamp: crypto.randomUUID(),
        last_password_change_date: DbDate.toDb(new Date()),
        failed_login_attempts: 0,
        update_date: DbDate.toDb(new Date()),
      })
      .where('id', '=', user.id)
      .execute()
  }

  async function create(
    principal: Principal,
    input: Parameters<UserPort['create']>[1],
    invited: boolean,
  ): Promise<Result<UserRecord>> {
    if (input.kind === 'Api' && !principal.isAdmin) return { status: 'Forbidden' }
    const valid = await validateIdentity(input)
    if (valid !== 'Success') return { status: valid }
    if (input.groupKeys.length === 0) return { status: 'NoUserGroup' }
    if ((await groups.byKeys(input.groupKeys)).length !== new Set(input.groupKeys).size)
      return { status: 'MissingUserGroup' }
    if (!(await mayAssignGroups(principal, undefined, input.groupKeys)))
      return { status: 'NotGroupOwner' }
    const handle = input.handle === undefined ? undefined : handleTyped(input.handle)
    if (handle !== undefined) {
      if (!isHandle(handle)) return { status: 'InvalidHandle' }
      if (await users.byHandle(handle)) return { status: 'DuplicateHandle' }
    }
    const created = await users.create({
      key: input.key ?? crypto.randomUUID(),
      name: input.name || input.userName,
      userName: input.userName,
      email: input.email,
      kind: input.kind,
      groupKeys: input.groupKeys,
      languageIsoCode: null,
      ...(handle === undefined ? {} : { handle }),
      invited,
    })
    return created ? { status: 'Success', value: created } : { status: 'MissingUserGroup' }
  }

  const findAll = async (keys: readonly string[]) => {
    const found = await users.byKeys(keys)
    return found.length === new Set(keys.map(normaliseUuid)).size ? found : undefined
  }

  /** Whether giving these users these groups, or with none removing them, leaves no administrator. */
  const leavesNoAdmin = async (
    changing: readonly UserRecord[],
    groupKeys: readonly string[] | undefined,
  ) => {
    const admin = await adminKey()
    if (!admin) return false
    const keeps = groupKeys?.map(normaliseUuid).includes(admin) ?? false
    if (keeps || !changing.some((u) => isAdmin(u, admin))) return false
    const gone = new Set(changing.map((u) => u.key))
    return !(await users.all()).some((u) => isAdmin(u, admin) && !gone.has(u.key))
  }

  const userPort: UserPort = {
    configuration: () => ({
      canInviteUsers: Boolean(config.sendUserLink),
      usernameIsEmail: config.usernameIsEmail,
      passwordConfiguration: DEFAULT_PASSWORD_CONFIGURATION,
      allowChangePassword: true,
      allowTwoFactor: false,
    }),
    currentConfiguration: () => ({
      keepUserLoggedIn: false,
      passwordConfiguration: DEFAULT_PASSWORD_CONFIGURATION,
      allowChangePassword: true,
      allowTwoFactor: false,
    }),
    passwordConfiguration: () => DEFAULT_PASSWORD_CONFIGURATION,

    // Linking happens by signing in through the provider; the profile only lists it.
    async loginProviders(principal) {
      const linked = await new ExternalLoginRepository(db).forOwner(principal.id)
      return config.backofficeIdentityProviders.map((provider) => {
        const scheme = externalLoginProvider('user', provider.oidc.id)
        const link = linked.find((l) => l.loginProvider.toLowerCase() === scheme.toLowerCase())
        return {
          providerSchemeName: scheme,
          providerKey: link?.providerKey ?? null,
          isLinkedOnUser: Boolean(link),
          hasManualLinkingEnabled: false,
        }
      })
    },

    async list(principal, skip, take) {
      const admin = await adminKey()
      const visible = (await users.all())
        .filter(await visibleTo(principal))
        .filter(people(principal))
      visible.sort((a, b) => a.userName.localeCompare(b.userName))
      return {
        total: visible.length,
        items: visible.slice(skip, skip + take).map((u) => toUserResponse(u, admin)),
      }
    },

    async filter(principal, query) {
      const admin = await adminKey()
      const text = query.filter?.toLowerCase()
      const wantedGroups = query.groupKeys.map(normaliseUuid)
      const states = query.states.filter((s) => s !== 'All')
      const visible = (await users.all())
        .filter(await visibleTo(principal))
        .filter(people(principal))
        .filter(
          (u) =>
            !text ||
            u.name.toLowerCase().includes(text) ||
            u.userName.toLowerCase().includes(text) ||
            u.handle?.includes(handleTyped(text)),
        )
        .filter(
          (u) => wantedGroups.length === 0 || u.groupKeys.some((g) => wantedGroups.includes(g)),
        )
        .filter((u) => states.length === 0 || states.includes(userState(u)))
        .filter((u) => query.kinds.length === 0 || query.kinds.includes(u.kind))
      const field = (u: UserRecord): string | number => {
        switch (query.orderBy) {
          case 'Name':
            return u.name.toLowerCase()
          case 'Email':
            return u.email.toLowerCase()
          case 'Language':
            return u.languageIsoCode ?? ''
          case 'Id':
            return u.id
          case 'CreateDate':
            return u.createDate.getTime()
          case 'UpdateDate':
            return u.updateDate.getTime()
          case 'IsApproved':
            return u.isApproved ? 1 : 0
          case 'IsLockedOut':
            return u.isLockedOut ? 1 : 0
          case 'LastLoginDate':
            return u.lastLoginDate?.getTime() ?? 0
          default:
            return u.userName.toLowerCase()
        }
      }
      const sign = query.direction === 'Descending' ? -1 : 1
      visible.sort((a, b) => {
        const x = field(a)
        const y = field(b)
        return (x < y ? -1 : x > y ? 1 : 0) * sign
      })
      return {
        total: visible.length,
        items: visible
          .slice(query.skip, query.skip + query.take)
          .map((u) => toUserResponse(u, admin)),
      }
    },

    async get(principal, key) {
      const user = await users.byKey(key)
      if (!user) return { status: 'UserNotFound' }
      if (!(await mayActOn(principal, [user]))) return { status: 'Forbidden' }
      return { status: 'Success', value: toUserResponse(user, await adminKey()) }
    },

    async batch(principal, keys) {
      const admin = await adminKey()
      const visible = await visibleTo(principal)
      return (await users.byKeys(keys)).filter(visible).map((u) => toUserResponse(u, admin))
    },

    async create(principal, input) {
      const result = await create(principal, input, false)
      return result.status === 'Success' ? { status: 'Success', value: result.value.key } : result
    },

    async invite(principal, input, message) {
      if (!config.sendUserLink) return { status: 'CannotInvite' }
      const result = await create(principal, { ...input, kind: 'Default' }, true)
      if (result.status !== 'Success') return result
      await sendLink(result.value, 'invite', message)
      return { status: 'Success', value: result.value.key }
    },

    async createWithSignIn(principal, input, signIn, asked) {
      if (typeof signIn === 'object' && !isValidPassword(signIn.password))
        return { status: 'InvalidPassword' }
      let link: string | undefined
      let answer: Result<{ key: string; link?: string }> = { status: 'CannotInvite' }
      const undone = new Error('Nobody was made')
      const make = async (on: UserPort): Promise<typeof answer> => {
        const person = { ...input, kind: 'Default' as const }
        const made =
          signIn === 'link'
            ? await on.invite(principal, person, null)
            : await on.create(principal, person)
        if (made.status !== 'Success') return made
        if (signIn !== 'provider' && !(await on.mayChangeSignIn?.(principal, made.value)))
          return { status: 'HasMoreAccess' }
        if (typeof signIn === 'object') {
          const set = await on.changePassword(principal, made.value, signIn.password, null)
          if (set !== 'Success') return { status: set }
        }
        return { status: 'Success', value: { key: made.value, ...(link ? { link } : {}) } }
      }
      try {
        await db.transaction(async (tx) => {
          const captured: UserPortOptions = {
            ...options,
            config: Object.defineProperty({ ...config }, 'sendUserLink', {
              value: async (message: { link: string }) => {
                link = message.link
              },
            }),
          }
          answer = await make(buildUserPorts(tx, captured, audit).users)
          if (answer.status !== 'Success' || asked?.dryRun) throw undone
        })
      } catch (error) {
        if (error !== undone) throw error
      }
      if (answer.status === 'HasMoreAccess' && !asked?.dryRun)
        await audit({
          category: 'user',
          action: 'SignInChangeRefused',
          source: options.auditSource ?? 'request',
          userKey: principal.id,
          userName: principal.name,
          entityType: 'User',
          entityName: input.name || input.userName,
          detail: signIn === 'link' ? 'Invite with a link' : 'Make with a password',
        })
      return answer
    },

    async resendInvite(principal, key, message) {
      const user = await users.byKey(key)
      if (!user) return 'UserNotFound'
      const refused = await signInRefusal(principal, user, 'Send the invitation again')
      if (refused) return refused
      if (userState(user) !== 'Invited') return 'NotInInviteState'
      return (await sendLink(user, 'invite', message)) ? 'Success' : 'CannotInvite'
    },

    async verifyInvite(key, token) {
      const user = await users.byKey(key)
      if (!user) return 'UserNotFound'
      if (userState(user) !== 'Invited') return 'NotInInviteState'
      return (await users.checkToken(user.id, 'invite', hashToken(token), false))
        ? 'Success'
        : 'InvalidInviteToken'
    },

    async createInitialPassword(key, token, password) {
      const user = await users.byKey(key)
      if (!user) return 'UserNotFound'
      if (userState(user) !== 'Invited') return 'NotInInviteState'
      if (!isValidPassword(password)) return 'InvalidPassword'
      if (!(await users.checkToken(user.id, 'invite', hashToken(token), true)))
        return 'InvalidInviteToken'
      await setPassword(user, password)
      await users.approve(user.key)
      return 'Success'
    },

    async update(principal, key, input) {
      const user = await users.byKey(key)
      if (!user) return 'UserNotFound'
      const identity = [
        ...(input.email !== user.email ? ['e-mail address'] : []),
        ...(input.userName !== user.userName ? ['user name'] : []),
      ]
      if (identity.length > 0) {
        const refused = await signInRefusal(principal, user, `Change the ${identity.join(' and ')}`)
        if (refused) return refused
      } else if (!(await mayActOn(principal, [user]))) return 'Forbidden'
      const valid = await validateIdentity(input, user)
      if (valid !== 'Success') return valid
      if (input.languageIsoCode && !ISO_CODE.test(input.languageIsoCode)) return 'InvalidIsoCode'
      if (input.groupKeys.length === 0) return 'NoUserGroup'
      if ((await groups.byKeys(input.groupKeys)).length !== new Set(input.groupKeys).size)
        return 'MissingUserGroup'
      if (!(await mayAssignGroups(principal, user, input.groupKeys))) return 'NotGroupOwner'
      if (await leavesNoAdmin([user], input.groupKeys)) return 'AdminGroupCannotBeEmpty'
      // Story 339: where a user works is their groups'; start nodes sent here are not kept.
      const result = await users.update(key, {
        name: input.name,
        userName: input.userName,
        email: input.email,
        languageIsoCode: input.languageIsoCode || null,
        groupKeys: input.groupKeys,
      })
      if (result === 'not-found') return 'UserNotFound'
      if (result === 'missing-group') return 'MissingUserGroup'
      return 'Success'
    },

    async delete(principal, keys) {
      if (keys.map(normaliseUuid).includes(normaliseUuid(principal.id))) return 'CannotDeleteSelf'
      const found = await findAll(keys)
      if (!found) return 'UserNotFound'
      if (!(await mayActOn(principal, found))) return 'Forbidden'
      // The site's own administrator, whom the Users section shows to nobody else.
      if (found.some((u) => normaliseUuid(u.key) === SUPER_USER_KEY)) return 'CannotDelete'
      if (await leavesNoAdmin(found, undefined)) return 'AdminGroupCannotBeEmpty'
      // Story 433: a used service account may go, once nothing the config names needs it.
      if (found.some((u) => u.kind !== 'Api' && u.lastLoginDate))
        return 'CannotDeleteUserWithLoginHistory'
      if ((await usesOf(found)).length > 0) return 'ServiceAccountInUse'
      for (const user of found) {
        await pictures.forget(user.key)
        await users.delete(user.key)
      }
      return 'Success'
    },

    async setApproved(principal, keys, approved) {
      if (!approved && keys.map(normaliseUuid).includes(normaliseUuid(principal.id)))
        return 'CannotDisableSelf'
      const found = await findAll(keys)
      if (!found) return 'UserNotFound'
      if (!(await mayActOn(principal, found))) return 'Forbidden'
      if (!approved && found.some((u) => userState(u) === 'Invited'))
        return 'CannotDisableInvitedUser'
      if (!approved && (await usesOf(found)).length > 0) return 'ServiceAccountInUse'
      await users.setApproved(keys, approved)
      if (!approved) for (const user of found) await options.endSessions(user.id)
      return 'Success'
    },

    async unlock(principal, keys) {
      const found = await findAll(keys)
      if (!found) return 'UserNotFound'
      if (!(await mayActOn(principal, found))) return 'Forbidden'
      await users.unlock(keys)
      return 'Success'
    },

    async setGroups(principal, userKeys, groupKeys) {
      const found = await findAll(userKeys)
      if (!found) return 'UserNotFound'
      if (!(await mayActOn(principal, found))) return 'Forbidden'
      for (const user of found)
        if (!(await mayAssignGroups(principal, user, groupKeys))) return 'NotGroupOwner'
      if (await leavesNoAdmin(found, groupKeys)) return 'AdminGroupCannotBeEmpty'
      return (await users.setGroups(userKeys, groupKeys)) ? 'Success' : 'MissingUserGroup'
    },

    async changePassword(principal, key, newPassword, oldPassword) {
      const user = await users.byKey(key)
      if (!user) return 'UserNotFound'
      const self = user.key === normaliseUuid(principal.id)
      const refused = self
        ? !(await mayActOn(principal, [user])) && ('Forbidden' as const)
        : await signInRefusal(principal, user, 'Set the password')
      if (refused) return refused
      if (self) {
        if (!oldPassword) return 'SelfOldPasswordRequired'
        if (!(await verifyPassword(oldPassword, await users.passwordHash(user.key))))
          return 'InvalidPassword'
      }
      if (!isValidPassword(newPassword)) return 'InvalidPassword'
      await setPassword(user, newPassword)
      if (!self) await options.endSessions(user.id)
      return 'Success'
    },

    async resetPassword(principal, key) {
      const user = await users.byKey(key)
      if (!user) return { status: 'UserNotFound' }
      const refused = await signInRefusal(principal, user, 'Reset the password')
      if (refused) return { status: refused }
      const password = generateUserPassword()
      await setPassword(user, password)
      if (user.key !== normaliseUuid(principal.id)) await options.endSessions(user.id)
      return { status: 'Success', value: password }
    },

    async mayManage(principal, key) {
      const user = await users.byKey(key)
      if (!user) return 'UserNotFound'
      return (await signInRefusal(principal, user, 'Reset two-factor sign-in')) ?? 'Success'
    },

    async mayChangeSignIn(principal, key) {
      const user = await users.byKey(key)
      if (!user || !(await mayActOn(principal, [user]))) return false
      return mayChangeSignIn(principal, user)
    },

    async setAvatar(principal, key, picture) {
      const user = await users.byKey(key)
      if (!user) return 'UserNotFound'
      if (!(await mayActOn(principal, [user]))) return 'Forbidden'
      let bytes = picture
      if (typeof bytes === 'string') {
        const upload = await options.mediaFiles.readTemporary(bytes)
        if (!upload) return 'AvatarFileNotFound'
        await options.mediaFiles.deleteTemporary(bytes)
        bytes = upload.bytes
      }
      try {
        return (await pictures.set(user.key, bytes)) ? 'Success' : 'UserNotFound'
      } catch (error) {
        if (error instanceof PictureRefused) return 'InvalidAvatar'
        throw error
      }
    },

    async removeAvatar(principal, key) {
      const user = await users.byKey(key)
      if (!user) return 'UserNotFound'
      if (!(await mayActOn(principal, [user]))) return 'Forbidden'
      await pictures.remove(user.key)
      return 'Success'
    },

    async setHandle(principal, key, typed) {
      const user = await users.byKey(key)
      if (!user || user.kind === 'Api') return 'UserNotFound'
      if (!principal.isAdmin && user.key !== normaliseUuid(principal.id)) return 'Forbidden'
      const handle = handleTyped(typed)
      if (!isHandle(handle)) return 'InvalidHandle'
      const outcome = await users.setHandle(user.key, handle)
      if (outcome === 'not-found') return 'UserNotFound'
      return outcome === 'taken' ? 'DuplicateHandle' : 'Success'
    },

    async calculateStartNodes(principal, key) {
      const user = await users.byKey(key)
      if (!user) return { status: 'UserNotFound' }
      if (!(await mayActOn(principal, [user]))) return { status: 'Forbidden' }
      const { startNodes } = await loadAccess(db, user.id)
      return {
        status: 'Success',
        value: {
          id: user.key,
          documentStartNodeIds: refs(startNodes.document.keys),
          hasDocumentRootAccess: startNodes.document.root,
          mediaStartNodeIds: refs(startNodes.media.keys),
          hasMediaRootAccess: startNodes.media.root,
          elementStartNodeIds: refs(startNodes.element.keys),
          hasElementRootAccess: startNodes.element.root,
          documentBlueprintStartNodeIds: refs(startNodes.blueprint?.keys ?? []),
          hasDocumentBlueprintRootAccess: startNodes.blueprint?.root ?? false,
        },
      }
    },

    async clientCredentials(principal, key) {
      const user = await users.byKey(key)
      if (!user) return { status: 'UserNotFound' }
      if (!(await mayActOn(principal, [user]))) return { status: 'Forbidden' }
      return { status: 'Success', value: await users.clientCredentials(user.id) }
    },

    async addClientCredential(principal, key, clientId, secret) {
      const user = await users.byKey(key)
      if (!user) return 'UserNotFound'
      if (!(await mayActOn(principal, [user]))) return 'Forbidden'
      // A secret signs in as the API user, with groups the caller may not own.
      if (!principal.isAdmin) return 'AdministratorsOnly'
      if (user.kind !== 'Api') return 'InvalidUserType'
      if (!clientId.startsWith(CLIENT_ID_PREFIX) || clientId.length <= CLIENT_ID_PREFIX.length)
        return 'InvalidClientId'
      if (!isValidPassword(secret)) return 'InvalidPassword'
      return (await users.addClientCredential(user.id, clientId, await hashPassword(secret)))
        ? 'Success'
        : 'DuplicateClientId'
    },

    async removeClientCredential(principal, key, clientId) {
      const user = await users.byKey(key)
      if (!user) return 'UserNotFound'
      if (!(await mayActOn(principal, [user]))) return 'Forbidden'
      if ((options.serviceAccountUses?.() ?? serviceAccountUses(config))(clientId).length > 0)
        return 'ServiceAccountInUse'
      await users.removeClientCredential(user.id, clientId)
      return 'Success'
    },

    async setLanguage(principal, isoCode) {
      if (!ISO_CODE.test(isoCode)) return 'InvalidIsoCode'
      await users.setLanguage(principal.id, isoCode)
      return 'Success'
    },

    async permissions(principal, tree, keys) {
      if (tree !== 'document') {
        // Media and element verbs are the groups' own: neither has per-node permissions
        const prefixes = tree === 'element' ? ['Umb.Element'] : ['Crombolo.Media.']
        const verbs = [
          ...new Set(
            principal.groups.flatMap((g) =>
              g.defaults.filter((p) => prefixes.some((prefix) => p.startsWith(prefix))),
            ),
          ),
        ]
        return keys.map((nodeKey) => ({ nodeKey: normaliseUuid(nodeKey), permissions: verbs }))
      }
      const found = await nodes.documents(keys)
      return keys.flatMap((key) => {
        const node = found.get(normaliseUuid(key))
        if (!node) return []
        return [
          {
            nodeKey: normaliseUuid(key),
            permissions: [...permissionsForPath(principal.groups, node.chain)],
          },
        ]
      })
    },

    async forgotPassword(email) {
      if (!config.allowPasswordReset || !isValidEmail(email)) return
      const user = await users.byEmail(email)
      if (!user?.isApproved || user.isLockedOut) return
      await sendLink(user, 'reset', null)
    },

    async verifyResetCode(key, code) {
      const user = await users.byKey(key)
      if (!user) return 'UserNotFound'
      return (await users.checkToken(user.id, 'reset', hashToken(code), false))
        ? 'Success'
        : 'InvalidResetCode'
    },

    async resetWithCode(key, code, password) {
      const user = await users.byKey(key)
      if (!user) return 'UserNotFound'
      if (!isValidPassword(password)) return 'InvalidPassword'
      if (!(await users.checkToken(user.id, 'reset', hashToken(code), true)))
        return 'InvalidResetCode'
      await setPassword(user, password)
      await options.endSessions(user.id)
      return 'Success'
    },
  }

  const managed = managedUserPorts(
    db,
    {
      users: userPort,
      groups: createUserGroupPort(db, {
        adminKey,
        nodes,
        onPagePermissionsChanged: options.onPagePermissionsChanged,
        // Story 552: a group defined outside the site is a database write only, never a file.
        declared: groupsManaged(config) ? undefined : options.declaredGroups,
        // Story 405: a start node not here yet is held by key until it arrives.
        holdStartNodes: groupsManaged(config),
      }),
    },
    config.users?.managedBy ?? [],
    config.groups?.managedBy ?? [],
  )
  return { ...managed, userData: createUserDataPort(db) }
}

function toPermissions(rows: readonly GranularPermission[]): UserGroupResponse['permissions'] {
  const out: UserGroupResponse['permissions'] = []
  const byKey = new Map<string, Set<string>>()
  const properties = new Map<
    string,
    { documentType: string; propertyType: string; verbs: Set<string> }
  >()
  const unknown = new Map<string, Set<string>>()
  for (const row of rows) {
    if (row.context === 'Document' && row.key) {
      const verbs = byKey.get(row.key) ?? new Set<string>()
      if (row.permission) verbs.add(row.permission)
      byKey.set(row.key, verbs)
    } else if (row.context === 'DocumentTypeProperty' && row.key) {
      const [propertyType, verb = ''] = row.permission.split('|')
      if (!propertyType) continue
      const id = `${row.key}|${propertyType}`
      const entry = properties.get(id) ?? {
        documentType: row.key,
        propertyType: normaliseUuid(propertyType),
        verbs: new Set<string>(),
      }
      if (verb) entry.verbs.add(verb)
      properties.set(id, entry)
    } else if (!row.key) {
      const verbs = unknown.get(row.context) ?? new Set<string>()
      if (row.permission) verbs.add(row.permission)
      unknown.set(row.context, verbs)
    }
  }
  for (const [document, verbs] of byKey)
    out.push({
      $type: 'DocumentPermissionPresentationModel',
      document: { id: document },
      verbs: [...verbs],
    })
  for (const entry of properties.values())
    out.push({
      $type: 'DocumentPropertyValuePermissionPresentationModel',
      documentType: { id: entry.documentType },
      propertyType: { id: entry.propertyType },
      verbs: [...entry.verbs],
    })
  for (const [context, verbs] of unknown)
    out.push({ $type: 'UnknownTypePermissionPresentationModel', context, verbs: [...verbs] })
  return out
}

function fromPermissions(permissions: UserGroupInput['permissions']): GranularPermission[] {
  const rows: GranularPermission[] = []
  for (const raw of permissions as unknown as Array<Record<string, unknown>>) {
    const verbs = Array.isArray(raw.verbs)
      ? [...new Set((raw.verbs as unknown[]).filter((v): v is string => typeof v === 'string'))]
      : []
    const idOf = (ref: unknown) => {
      const id = (ref as { id?: unknown } | null | undefined)?.id
      return typeof id === 'string' ? normaliseUuid(id) : null
    }
    switch (raw.$type) {
      case 'DocumentPermissionPresentationModel': {
        const key = idOf(raw.document)
        // No verbs is an explicit "nothing here", stored as one empty verb, as Umbraco does
        if (key)
          for (const verb of verbs.length ? verbs : [''])
            rows.push({ key, permission: verb, context: 'Document' })
        break
      }
      case 'ElementPermissionPresentationModel': {
        const key = idOf(raw.element)
        if (key)
          for (const verb of verbs.length ? verbs : [''])
            rows.push({ key, permission: verb, context: 'Element' })
        break
      }
      case 'DocumentPropertyValuePermissionPresentationModel': {
        const documentType = idOf(raw.documentType)
        const propertyType = idOf(raw.propertyType)
        if (documentType && propertyType)
          for (const verb of verbs.length ? verbs : [''])
            rows.push({
              key: documentType,
              permission: `${propertyType}|${verb}`,
              context: 'DocumentTypeProperty',
            })
        break
      }
      case 'UnknownTypePermissionPresentationModel':
        if (typeof raw.context === 'string')
          for (const verb of verbs) rows.push({ key: null, permission: verb, context: raw.context })
        break
    }
  }
  return rows
}

/** The user groups the site's files declare (story 228), and whether a save may write one back. */
export interface DeclaredGroups {
  /** By lower-case alias. */
  groups: ReadonlyMap<string, SchemaUserGroup>
  /** Development: a save writes the file. Elsewhere the files' fields are read-only. */
  writable: boolean
  write(group: SchemaUserGroup): void
}

/** What a group's file holds, from what the Users section sent. */
function fileFieldsOf(input: UserGroupInput): SchemaUserGroup {
  return {
    alias: input.alias,
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    ...(input.icon ? { icon: input.icon } : {}),
    sections: input.sections.map(sectionAppAlias),
    permissions: [...input.fallbackPermissions],
    languages: input.hasAccessToAllLanguages ? 'all' : [...input.languages],
  }
}

const sameMembers = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item) => b.includes(item))

/** Whether two groups' file-owned fields agree. */
function sameFileFields(a: SchemaUserGroup, b: SchemaUserGroup): boolean {
  return (
    a.name === b.name &&
    (a.description ?? '') === (b.description ?? '') &&
    (a.icon ?? '') === (b.icon ?? '') &&
    sameMembers(a.sections, b.sections) &&
    sameMembers(a.permissions, b.permissions) &&
    (a.languages === 'all' || b.languages === 'all'
      ? a.languages === b.languages
      : sameMembers(a.languages, b.languages)) &&
    a.sharedFields === b.sharedFields &&
    a.blueprints === b.blueprints &&
    (a.owners === undefined || b.owners === undefined || sameMembers(a.owners, b.owners))
  )
}

function createUserGroupPort(
  db: Db,
  deps: {
    adminKey: () => Promise<string | undefined>
    nodes: NodeLookup
    onPagePermissionsChanged?: UserPortOptions['onPagePermissionsChanged']
    declared?: () => DeclaredGroups
    /** Story 405: a start node naming an item not here is held by key, not refused. */
    holdStartNodes?: boolean
  },
): UserGroupPort {
  const fileOf = (alias: string) => deps.declared?.().groups.get(alias.toLowerCase())
  const groups = new UserGroupRepository(db)
  const users = new UserRepository(db)

  const toResponse = async (group: Awaited<ReturnType<UserGroupRepository['byKey']>> & object) => ({
    id: group.key,
    // A group from the site's files is the files' to rename or remove (story 228).
    isDeletable: !SYSTEM_GROUPS.has(group.alias) && !fileOf(group.alias),
    aliasCanBeChanged: !SYSTEM_GROUPS.has(group.alias) && !fileOf(group.alias),
    name: group.name,
    alias: group.alias,
    description: group.description,
    icon: group.icon,
    sections: group.sections.map(sectionName),
    languages: group.languages,
    hasAccessToAllLanguages: group.hasAccessToAllLanguages,
    hasAccessToInvariantForVariant: group.sharedFields,
    documentStartNode: group.startNodes.document.key ? { id: group.startNodes.document.key } : null,
    documentRootAccess: group.startNodes.document.root,
    mediaStartNode: group.startNodes.media.key ? { id: group.startNodes.media.key } : null,
    mediaRootAccess: group.startNodes.media.root,
    elementStartNode: group.startNodes.element.key ? { id: group.startNodes.element.key } : null,
    elementRootAccess: group.startNodes.element.root,
    documentBlueprintStartNode: group.startNodes.blueprint.key
      ? { id: group.startNodes.blueprint.key }
      : null,
    documentBlueprintRootAccess: group.startNodes.blueprint.root,
    fallbackPermissions: group.permissions,
    permissions: toPermissions(group.granular),
    owners: group.owners.map((id) => ({ id })),
  })

  /** A blueprint start as a group's file names it: every one, a folder's path, or none. */
  const blueprintsOf = async (start: { root: boolean; key: string | null }): Promise<string> => {
    if (start.root) return 'all'
    if (!start.key) return 'none'
    const folders = new FolderRepository(
      db,
      ObjectTypes.DocumentBlueprintContainer,
      ObjectTypes.DocumentBlueprint,
    )
    const folder = await folders.byKey(start.key)
    return folder ? [...(await folders.pathOf(start.key)), folder.name].join('/') : 'none'
  }

  const isMember = (principal: Principal, key: string) =>
    principal.groupKeys.map(normaliseUuid).includes(normaliseUuid(key))
  /** Story 302: the members of any of a group's owners choose who is in it. */
  const owns = async (principal: Principal, key: string) =>
    principal.isAdmin || (await groups.ownedBy(principal.groupKeys)).includes(normaliseUuid(key))
  const maySee = async (principal: Principal, key: string) =>
    isMember(principal, key) || (await owns(principal, key))

  /** Umbraco's `UserGroupService.ValidateAccess` and input rules for create and update. */
  const validate = async (
    principal: Principal,
    input: UserGroupInput,
    existing?: { key: string; alias: string; owners: string[] },
  ): Promise<UserGroupStatus> => {
    if (!input.name) return 'MissingName'
    if (input.name.length > 200) return 'NameTooLong'
    if (input.alias.length > 200) return 'AliasTooLong'
    if (existing && SYSTEM_GROUPS.has(existing.alias) && input.alias !== existing.alias)
      return 'CanNotUpdateAliasIsSystemUserGroup'
    const clash = await groups.byAlias(input.alias)
    if (clash && clash.key !== existing?.key) return 'DuplicateAlias'
    // Story 302: what a group grants is an administrator's to decide.
    if (!principal.isAdmin) return 'AdministratorsOnly'
    const owners = input.owners ?? existing?.owners ?? []
    if (owners.length > 0 && !mayBeOwned(input.alias, input.fallbackPermissions))
      return 'CannotBeOwned'
    const self = normaliseUuid(existing?.key ?? input.key ?? '')
    const others = [...new Set(input.owners?.map(normaliseUuid) ?? [])].filter((k) => k !== self)
    if ((await groups.byKeys(others)).length !== others.length) return 'OwnerNotFound'
    return 'Success'
  }

  /** Each page's verbs for the group, by page key. */
  const pageVerbs = (group: { granular: GranularPermission[] } | undefined) => {
    const out = new Map<string, Set<string>>()
    for (const row of group?.granular ?? [])
      if (row.context === 'Document' && row.key) {
        const verbs = out.get(row.key) ?? new Set<string>()
        verbs.add(row.permission)
        out.set(row.key, verbs)
      }
    return out
  }
  /** The pages whose verbs for the group a save changed. */
  const changedPages = (before: Map<string, Set<string>>, after: Map<string, Set<string>>) =>
    [...new Set([...before.keys(), ...after.keys()])].filter((key) => {
      const a = before.get(key) ?? new Set<string>()
      const b = after.get(key) ?? new Set<string>()
      return a.size !== b.size || [...a].some((verb) => !b.has(verb))
    })
  const announcePermissions = async (
    principal: Principal,
    before: Map<string, Set<string>>,
    key: string,
  ) => {
    if (!deps.onPagePermissionsChanged) return
    const changed = changedPages(before, pageVerbs(await groups.byKey(key)))
    if (changed.length > 0) await deps.onPagePermissionsChanged(principal, changed)
  }

  const save = async (input: UserGroupInput, key: string): Promise<UserGroupStatus> => {
    const result = await groups.save({
      key,
      alias: input.alias,
      name: input.name,
      description: input.description,
      icon: input.icon,
      sections: input.sections.map(sectionAppAlias),
      languages: input.languages,
      hasAccessToAllLanguages: input.hasAccessToAllLanguages,
      sharedFields: input.hasAccessToInvariantForVariant,
      startNodes: {
        document: { root: input.documentRootAccess, key: input.documentStartNode },
        media: { root: input.mediaRootAccess, key: input.mediaStartNode },
        element: { root: input.elementRootAccess, key: input.elementStartNode },
        blueprint: {
          root: input.documentBlueprintRootAccess,
          key: input.documentBlueprintStartNode,
        },
      },
      permissions: input.fallbackPermissions,
      granular: fromPermissions(input.permissions),
      ...(deps.holdStartNodes ? { holdStartNodes: true } : {}),
    })
    if (result === 'saved') return 'Success'
    if (result === 'missing-language') return 'LanguageNotFound'
    return result.missingNode === 'document'
      ? 'DocumentStartNodeKeyNotFound'
      : result.missingNode === 'media'
        ? 'MediaStartNodeKeyNotFound'
        : result.missingNode === 'element'
          ? 'ElementStartNodeKeyNotFound'
          : 'DocumentBlueprintStartNodeKeyNotFound'
  }

  const page = async (
    list: Awaited<ReturnType<UserGroupRepository['all']>>,
    skip: number,
    take: number,
  ) => ({
    total: list.length,
    items: await Promise.all(list.slice(skip, skip + take).map(toResponse)),
  })

  const adminWouldBeEmpty = async (groupKey: string, removing: readonly string[]) => {
    if (normaliseUuid(groupKey) !== (await deps.adminKey())) return false
    const members = (await users.all()).filter((u) => u.groupKeys.includes(normaliseUuid(groupKey)))
    const gone = new Set(removing.map(normaliseUuid))
    return members.every((m) => gone.has(m.key))
  }

  return {
    list: async (skip, take) => page(await groups.all(), skip, take),

    async filter(principal, filter, skip, take) {
      const admin = await deps.adminKey()
      const text = filter.toLowerCase()
      // Story 302: anyone else is offered the groups they own, the ones they may hand out.
      const owned = principal.isAdmin ? [] : await groups.ownedBy(principal.groupKeys)
      const list = (await groups.all())
        .filter((g) => principal.isAdmin || (g.key !== admin && owned.includes(g.key)))
        .filter((g) => !text || g.name.toLowerCase().includes(text))
      return page(list, skip, take)
    },

    async get(principal, key) {
      const group = await groups.byKey(key)
      if (!group) return 'NotFound'
      if (!principal.isAdmin && !(await maySee(principal, group.key))) return 'Forbidden'
      return { ...(await toResponse(group)), canManageMembers: await owns(principal, group.key) }
    },

    async items(keys) {
      return (await groups.byKeys(keys)).map((g) => ({
        id: g.key,
        name: g.name,
        icon: g.icon,
        alias: g.alias,
        flags: [],
      }))
    },

    async create(principal, input) {
      const key = normaliseUuid(input.key ?? crypto.randomUUID())
      const valid = await validate(principal, { ...input, key })
      if (valid !== 'Success') return { status: valid }
      if (await groups.byKey(key)) return { status: 'DuplicateKey' }
      const saved = await save(input, key)
      if (saved !== 'Success') return { status: saved }
      if (input.owners?.length) await groups.setOwners(key, input.owners)
      await announcePermissions(principal, new Map(), key)
      return { status: 'Success', key }
    },

    async update(principal, key, input) {
      const group = await groups.byKey(key)
      if (!group) return 'NotFound'
      const valid = await validate(principal, input, group)
      if (valid !== 'Success') return valid
      // Story 228: its file owns what it is; where it starts is this environment's.
      const file = fileOf(group.alias)
      const owned = fileFieldsOf(input)
      // Owners are the file's only when it names them; otherwise this environment's.
      if (file?.owners !== undefined) {
        const keys = input.owners ?? group.owners
        const byKey = new Map((await groups.byKeys(keys)).map((g) => [g.key, g.alias]))
        owned.owners = keys.map((k) => byKey.get(normaliseUuid(k)) ?? group.alias)
      }
      // Main fields and blueprints likewise, when the file names them.
      if (file?.sharedFields !== undefined)
        owned.sharedFields = input.hasAccessToInvariantForVariant
      if (file?.blueprints !== undefined)
        owned.blueprints = await blueprintsOf({
          root: input.documentBlueprintRootAccess,
          key: input.documentBlueprintStartNode,
        })
      const rewrite = file !== undefined && !sameFileFields(owned, file)
      if (file && (input.alias !== group.alias || (rewrite && !deps.declared?.().writable)))
        return 'DeclaredInFiles'
      const before = pageVerbs(group)
      const saved = await save(input, group.key)
      if (saved === 'Success') {
        if (input.owners) await groups.setOwners(group.key, input.owners)
        if (rewrite) deps.declared?.().write(owned)
        await announcePermissions(principal, before, group.key)
      }
      return saved
    },

    async delete(principal, keys) {
      const found = await groups.byKeys(keys)
      if (found.length !== new Set(keys.map(normaliseUuid)).size) return 'NotFound'
      if (!principal.isAdmin) return 'AdministratorsOnly'
      if (found.some((g) => SYSTEM_GROUPS.has(g.alias))) return 'IsSystemUserGroup'
      if (found.some((g) => fileOf(g.alias))) return 'DeclaredInFiles'
      // Story 1255: the next sync would not follow a file whose owner is gone.
      const owners = [...(deps.declared?.().groups.values() ?? [])].flatMap((g) => g.owners ?? [])
      if (found.some((g) => owners.some((o) => o.toLowerCase() === g.alias.toLowerCase())))
        return 'OwnerInFiles'
      for (const group of found) await groups.delete(group.key)
      return 'Success'
    },

    async addUsers(principal, key, userKeys) {
      const group = await groups.byKey(key)
      if (!group) return 'NotFound'
      if (!(await owns(principal, group.key))) return 'NotGroupOwner'
      if ((await users.byKeys(userKeys)).length !== new Set(userKeys.map(normaliseUuid)).size)
        return 'UserNotFound'
      await users.addToGroup(group.key, userKeys)
      return 'Success'
    },

    async removeUsers(principal, key, userKeys) {
      const group = await groups.byKey(key)
      if (!group) return 'NotFound'
      if (!(await owns(principal, group.key))) return 'NotGroupOwner'
      if ((await users.byKeys(userKeys)).length !== new Set(userKeys.map(normaliseUuid)).size)
        return 'UserNotFound'
      if (await adminWouldBeEmpty(group.key, userKeys)) return 'AdminGroupCannotBeEmpty'
      await users.removeFromGroup(group.key, userKeys)
      return 'Success'
    },
  }
}

function createUserDataPort(db: Db): UserDataPort {
  const repo = new UserDataRepository(db)
  const idOf = async (principal: Principal) =>
    (await new UserRepository(db).byKey(principal.id))?.id ?? -1
  return {
    async list(principal, filter, skip, take) {
      return repo.list(await idOf(principal), filter, skip, take) as Promise<
        Page<{
          key: string
          group: string
          identifier: string
          value: string
        }>
      >
    },
    get: async (principal, key) => repo.get(await idOf(principal), key),
    async create(principal, entry) {
      return (await repo.create(await idOf(principal), entry)) === 'Success'
        ? 'Success'
        : 'AlreadyExists'
    },
    async update(principal, entry) {
      return (await repo.update(await idOf(principal), entry)) === 'Success'
        ? 'Success'
        : 'NotFound'
    },
    async delete(principal, key) {
      return (await repo.delete(await idOf(principal), key)) === 'Success' ? 'Success' : 'NotFound'
    },
  }
}
