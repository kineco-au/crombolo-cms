/** Ports for backoffice users, user groups and user data. */
import type { ResponseOf } from '@crombolo/contracts'
import type { Page } from '@crombolo/core'
import type { Principal } from './router.ts'

export type UserResponse = ResponseOf<'GetUserById'>
/** Crombolo adds the groups that own it (story 302), which Umbraco's contract does not have. */
export type UserGroupResponse = ResponseOf<'GetUserGroupById'> & { owners: Array<{ id: string }> }

/** Umbraco's `UserOperationStatus` names, as its problem details report them. */
export type UserStatus =
  | 'Success'
  | 'UserNotFound'
  | 'MissingUserGroup'
  | 'NoUserGroup'
  | 'DuplicateUserName'
  | 'DuplicateEmail'
  | 'InvalidEmail'
  | 'InvalidUserName'
  | 'UserNameIsNotEmail'
  | 'Unauthorized'
  | 'Forbidden'
  | 'CannotDeleteSelf'
  | 'CannotDisableSelf'
  | 'CannotDeleteUserWithLoginHistory'
  | 'CannotDisableInvitedUser'
  | 'CannotInvite'
  | 'InvalidPassword'
  | 'SelfOldPasswordRequired'
  | 'InvalidIsoCode'
  | 'ContentStartNodeNotFound'
  | 'MediaStartNodeNotFound'
  | 'ElementStartNodeNotFound'
  | 'InvalidInviteToken'
  | 'NotInInviteState'
  | 'AvatarFileNotFound'
  | 'InvalidAvatar'
  /** Crombolo: what someone is mentioned by (story 869). */
  | 'InvalidHandle'
  | 'DuplicateHandle'
  | 'InvalidUserType'
  | 'DuplicateClientId'
  | 'InvalidClientId'
  | 'AdministratorsOnly'
  | 'InvalidResetCode'
  /** Crombolo: a group added or removed is not one the caller owns (story 302). */
  | 'NotGroupOwner'
  /** Crombolo: the change would leave the admin group with nobody in it. */
  | 'AdminGroupCannotBeEmpty'
  /** The site's built-in administrator, who is never deleted. */
  | 'CannotDelete'
  /** Crombolo: the site's people come from a directory outside it (story 389). */
  | 'ManagedOutside'
  /** Crombolo: the config names the service account, so taking it away stops something (story 433). */
  | 'ServiceAccountInUse'
  /** Crombolo: how they sign in, asked by someone without everything they have (story 857). */
  | 'HasMoreAccess'

export type UserOrder =
  | 'UserName'
  | 'Language'
  | 'Name'
  | 'Email'
  | 'Id'
  | 'CreateDate'
  | 'UpdateDate'
  | 'IsApproved'
  | 'IsLockedOut'
  | 'LastLoginDate'

export interface UserFilter {
  filter?: string
  groupKeys: string[]
  states: string[]
  kinds: string[]
  orderBy: UserOrder
  direction: 'Ascending' | 'Descending'
  skip: number
  take: number
}

export interface UserInput {
  key?: string
  kind: 'Default' | 'Api'
  email: string
  userName: string
  name: string
  groupKeys: string[]
  /** What they are mentioned by; made from their name when left out. */
  handle?: string
}

export interface UserUpdateInput {
  email: string
  userName: string
  name: string
  languageIsoCode: string
  groupKeys: string[]
  documentStartNodeKeys: string[]
  hasDocumentRootAccess: boolean
  mediaStartNodeKeys: string[]
  hasMediaRootAccess: boolean
  elementStartNodeKeys: string[]
  hasElementRootAccess: boolean
}

export type Result<T> = { status: 'Success'; value: T } | { status: Exclude<UserStatus, 'Success'> }

/** Two-factor sign-in for users (story 032): the one authenticator provider. */
export interface UserTwoFactorPort {
  providerName: string
  list(userKey: string): Promise<Array<{ providerName: string; isEnabledOnUser: boolean }>>
  setup(
    account: string,
  ): { ok: true; secret: string; qrCodeSetupImageUrl: string } | { ok: false; message: string }
  enable(
    userKey: string,
    code: string,
    secret: string,
  ): Promise<
    { ok: true; recoveryCodes: string[] } | { ok: false; message: string; alreadyEnabled?: boolean }
  >
  disable(userKey: string, code: string): Promise<{ ok: true } | { ok: false; message: string }>
  /** An administrator turning it off for someone who lost their phone. */
  reset(userKey: string): Promise<void>
}

/**
 * Story 682: who takes the open workspaces of the people a change to rights takes rights
 * from: one person for everyone's (a key, e-mail address or username), or `owner=person`
 * pairs, comma separated, one for each owner.
 */
export interface HandoverAsked {
  newOwner?: string
}

/** Story 682: the header a save names who takes the open workspaces it would strand with. */
export const NEW_OWNER_HEADER = 'Crombolo-New-Owner'

/** One person's open workspaces a change would strand, and who could take them all over. */
export interface StrandedOwner {
  owner: { key: string; name: string }
  workspaces: Array<{
    key: string
    name: string
    state: 'open' | 'waiting' | 'approved' | 'sent-back'
  }>
  candidates: Array<{ key: string; name: string; email: string }>
}

/** Story 682: the change would strand open workspaces, and nobody was given to take them. */
export class WorkspacesNeedNewOwner extends Error {
  constructor(readonly owners: StrandedOwner[]) {
    super(owners.map((o) => `${o.owner.name}'s workspaces need a new owner`).join('. '))
  }
}

/** Story 682: the person given could not finish them, or is not someone who could. */
export class NewOwnerRefused extends Error {}

export interface UserPort {
  /** Two-factor sign-in, when the server offers it. */
  twoFactor?: UserTwoFactorPort
  list(principal: Principal, skip: number, take: number): Promise<Page<UserResponse>>
  filter(principal: Principal, query: UserFilter): Promise<Page<UserResponse>>
  get(principal: Principal, key: string): Promise<Result<UserResponse>>
  batch(principal: Principal, keys: readonly string[]): Promise<UserResponse[]>
  create(principal: Principal, input: UserInput): Promise<Result<string>>
  invite(principal: Principal, input: UserInput, message: string | null): Promise<Result<string>>
  /**
   * A new user, and how they first sign in (story 166): with a password, through the link an
   * invitation sends, or only through a provider. The first two are in the caller's hands, so are
   * refused, with nobody made, where the caller could not then change how they sign in. A dry
   * run makes nobody.
   */
  createWithSignIn?(
    principal: Principal,
    input: UserInput,
    signIn: { password: string } | 'link' | 'provider',
    options?: { dryRun?: boolean },
  ): Promise<Result<{ key: string; link?: string }>>
  resendInvite(principal: Principal, key: string, message: string | null): Promise<UserStatus>
  /** Anonymous: whether an invitation token is still good. */
  verifyInvite(key: string, token: string): Promise<UserStatus>
  /** Anonymous: accepts an invitation by setting the first password. */
  createInitialPassword(key: string, token: string, password: string): Promise<UserStatus>
  update(
    principal: Principal,
    key: string,
    input: UserUpdateInput,
    asked?: HandoverAsked,
  ): Promise<UserStatus>
  delete(principal: Principal, keys: readonly string[]): Promise<UserStatus>
  setApproved(
    principal: Principal,
    keys: readonly string[],
    approved: boolean,
    asked?: HandoverAsked,
  ): Promise<UserStatus>
  unlock(principal: Principal, keys: readonly string[]): Promise<UserStatus>
  setGroups(
    principal: Principal,
    userKeys: readonly string[],
    groupKeys: readonly string[],
    asked?: HandoverAsked,
  ): Promise<UserStatus>
  changePassword(
    principal: Principal,
    key: string,
    newPassword: string,
    oldPassword: string | null,
  ): Promise<UserStatus>
  /** Whether the caller may manage this user's sign-in, such as resetting their two-factor (story 389). */
  mayManage?(principal: Principal, key: string): Promise<UserStatus>
  /** Whether the caller has the access to change how this user signs in; asking is not audited (story 857). */
  mayChangeSignIn?(principal: Principal, key: string): Promise<boolean>
  /** A generated password, which the backoffice shows once. */
  resetPassword(principal: Principal, key: string): Promise<Result<string>>
  /** `picture`: a temporary file's id, or the picture itself. */
  setAvatar(principal: Principal, key: string, picture: string | Uint8Array): Promise<UserStatus>
  removeAvatar(principal: Principal, key: string): Promise<UserStatus>
  /** Changes what a person is mentioned by: their own, or for an administrator anyone's. */
  setHandle?(principal: Principal, key: string, handle: string): Promise<UserStatus>
  calculateStartNodes(
    principal: Principal,
    key: string,
  ): Promise<Result<ResponseOf<'GetUserByIdCalculateStartNodes'>>>
  clientCredentials(principal: Principal, key: string): Promise<Result<string[]>>
  addClientCredential(
    principal: Principal,
    key: string,
    clientId: string,
    secret: string,
  ): Promise<UserStatus>
  removeClientCredential(principal: Principal, key: string, clientId: string): Promise<UserStatus>
  setLanguage(principal: Principal, isoCode: string): Promise<UserStatus>
  /** The caller's verbs on each node, as the permission rules calculate them. */
  permissions(
    principal: Principal,
    tree: 'document' | 'media' | 'element',
    keys: readonly string[],
  ): Promise<Array<{ nodeKey: string; permissions: string[] }>>
  configuration(): ResponseOf<'GetUserConfiguration'>
  /** What the caller's own sign-in allows, and when the session asking ends. */
  currentConfiguration(request: Request): ResponseOf<'GetUserCurrentConfiguration'>
  /** The backoffice identity providers, and which the caller has signed in with (story 031). */
  loginProviders?(principal: Principal): Promise<ResponseOf<'GetUserCurrentLoginProviders'>>
  passwordConfiguration(): ResponseOf<'GetSecurityConfiguration'>['passwordConfiguration']
  /** Anonymous: sends a reset link when the address belongs to a user; says nothing either way. */
  forgotPassword(email: string): Promise<void>
  verifyResetCode(key: string, code: string): Promise<UserStatus>
  resetWithCode(key: string, code: string, password: string): Promise<UserStatus>
}

export interface UserGroupInput {
  key?: string
  name: string
  alias: string
  description: string | null
  icon: string | null
  sections: string[]
  languages: string[]
  hasAccessToAllLanguages: boolean
  hasAccessToInvariantForVariant: boolean
  documentStartNode: string | null
  documentRootAccess: boolean
  mediaStartNode: string | null
  mediaRootAccess: boolean
  elementStartNode: string | null
  elementRootAccess: boolean
  documentBlueprintStartNode: string | null
  documentBlueprintRootAccess: boolean
  fallbackPermissions: string[]
  permissions: UserGroupResponse['permissions']
  /** Crombolo: the keys of the groups that own it; absent keeps what it has (story 302). */
  owners?: string[]
}

/** Umbraco's `UserGroupOperationStatus` names. */
export type UserGroupStatus =
  | 'Success'
  | 'NotFound'
  | 'Unauthorized'
  | 'Forbidden'
  | 'DuplicateAlias'
  | 'DuplicateKey'
  | 'DuplicateName'
  | 'MissingName'
  | 'NameTooLong'
  | 'AliasTooLong'
  | 'IsSystemUserGroup'
  | 'CanNotUpdateAliasIsSystemUserGroup'
  | 'DocumentStartNodeKeyNotFound'
  | 'MediaStartNodeKeyNotFound'
  | 'ElementStartNodeKeyNotFound'
  | 'DocumentBlueprintStartNodeKeyNotFound'
  | 'LanguageNotFound'
  | 'AdminGroupCannotBeEmpty'
  | 'UserNotFound'
  /** Crombolo: the group comes from the site's files, and this change is the files' to make (story 228). */
  | 'DeclaredInFiles'
  /** Crombolo: a group in the site's files names it as an owner (story 1255). */
  | 'OwnerInFiles'
  /** Crombolo: only an administrator creates, changes or deletes a group (story 302). */
  | 'AdministratorsOnly'
  /** Crombolo: the caller is not in any of the group's owners (story 302). */
  | 'NotGroupOwner'
  /** Crombolo: the admin group, or one holding a remote permission, has no owners (story 302). */
  | 'CannotBeOwned'
  | 'OwnerNotFound'
  /** Crombolo: whom a group holds comes from a directory outside the site (story 389). */
  | 'ManagedOutside'
  /** Crombolo: a group's definition comes from outside the site (stories 405, 552). */
  | 'DefinedOutside'

/** What a refused change to a group's definition says (stories 405, 552). */
export const GROUPS_DEFINED_OUTSIDE =
  "This site's user groups are defined outside it: create, change or remove them there."

export interface UserGroupPort {
  list(skip: number, take: number): Promise<Page<UserGroupResponse>>
  filter(
    principal: Principal,
    filter: string,
    skip: number,
    take: number,
  ): Promise<Page<UserGroupResponse>>
  get(
    principal: Principal,
    key: string,
  ): Promise<(UserGroupResponse & { canManageMembers: boolean }) | 'NotFound' | 'Forbidden'>
  items(keys: readonly string[]): Promise<ResponseOf<'GetItemUserGroup'>>
  create(
    principal: Principal,
    input: UserGroupInput,
  ): Promise<{ status: UserGroupStatus; key?: string }>
  update(
    principal: Principal,
    key: string,
    input: UserGroupInput,
    asked?: HandoverAsked,
  ): Promise<UserGroupStatus>
  delete(
    principal: Principal,
    keys: readonly string[],
    asked?: HandoverAsked,
  ): Promise<UserGroupStatus>
  addUsers(principal: Principal, key: string, userKeys: readonly string[]): Promise<UserGroupStatus>
  removeUsers(
    principal: Principal,
    key: string,
    userKeys: readonly string[],
    asked?: HandoverAsked,
  ): Promise<UserGroupStatus>
}

export interface UserDataEntryModel {
  key: string
  group: string
  identifier: string
  value: string
}

/** The current user's key/value data. */
export interface UserDataPort {
  list(
    principal: Principal,
    filter: { groups: string[]; identifiers: string[] },
    skip: number,
    take: number,
  ): Promise<Page<UserDataEntryModel>>
  get(principal: Principal, key: string): Promise<UserDataEntryModel | undefined>
  create(principal: Principal, entry: UserDataEntryModel): Promise<'Success' | 'AlreadyExists'>
  update(principal: Principal, entry: UserDataEntryModel): Promise<'Success' | 'NotFound'>
  delete(principal: Principal, key: string): Promise<'Success' | 'NotFound'>
}
