/**
 * The API clients other systems sign in as (story 166), from the command line and over the remote
 * protocol, under the service accounts screen's rules. A secret is answered once, by what made it,
 * and is in no log. docs/operations.md, "API clients".
 */
import { randomBytes } from 'node:crypto'
import type { Principal } from '@crombolo/api-management/domain'
import { hashPassword } from '@crombolo/auth'
import { ADMIN_GROUP_ALIAS } from '@crombolo/core'
import {
  type AuditSource,
  type Db,
  UserGroupRepository,
  type UserRecord,
  UserRepository,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { API_CLIENT_ID_PREFIX, type CromboloConfig } from './config.ts'
import {
  OLD_SECRET_STOPS,
  type OldSecretStops,
  serviceAccountLogin,
  serviceAccountRefusal,
  serviceAccountUses,
} from './service-accounts.ts'
import { groupAliases, groupKeyOf, UserAdminError } from './user-admin.ts'

export interface ApiClient {
  /** The client id. */
  id: string
  /** The account it signs in as, by key. */
  account: string
  name: string
  enabled: boolean
  /** By alias. */
  groups: string[]
  added: string
  lastUsed: string | null
  /** Until when the secret before this one works, where it still does. */
  oldSecretUntil: string | null
  usedFor: string[]
}

export interface ApiClientRemoved {
  client: ApiClient
  /** Whether its account was disabled, having no other client. */
  accountDisabled: boolean
}

/** Who changes the clients, and how the audit log says so. */
export interface ApiClientCaller {
  principal: Principal
  /** Named in the audit log; nobody's key where nobody is signed in. */
  by: { key?: string; name: string }
  source: AuditSource
  forwardedFor?: string | null
  detail?: string
}

type Site = { db: Db; config: CromboloConfig }

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

/** A client's whole id, from it or from what follows the prefix every one has. */
export const wholeClientId = (id: string): string =>
  id.trim().startsWith(API_CLIENT_ID_PREFIX) ? id.trim() : `${API_CLIENT_ID_PREFIX}${id.trim()}`

const newSecret = () => randomBytes(32).toString('base64url')

function mayChange(principal: Principal): void {
  const refusal = serviceAccountRefusal(principal)
  if (refusal) throw new UserAdminError('refused', refusal)
}

const usesOf = (config: CromboloConfig, id: string): string[] => [
  ...serviceAccountUses(config)(id),
  ...(config.apiClient?.id === id ? ['Is the client CROMBOLO_API_CLIENT_ID names'] : []),
]

async function clientsOf(
  { db, config }: Site,
  user: UserRecord,
  aliases: Map<string, string>,
): Promise<ApiClient[]> {
  return (await new UserRepository(db).clientCredentialDetails(user.id)).map((c) => ({
    id: c.clientId,
    account: user.key,
    name: user.name,
    enabled: user.isApproved && !user.isLockedOut,
    groups: user.groupKeys.map((key) => aliases.get(key) ?? key),
    added: c.addedAt.toISOString(),
    lastUsed: c.lastUsedAt?.toISOString() ?? null,
    oldSecretUntil: c.oldSecretUntil?.toISOString() ?? null,
    usedFor: usesOf(config, c.clientId),
  }))
}

export async function listApiClients(site: Site, principal: Principal): Promise<ApiClient[]> {
  mayChange(principal)
  const aliases = await groupAliases(site.db)
  const accounts = (await new UserRepository(site.db).all()).filter((u) => u.kind === 'Api')
  const clients = await Promise.all(accounts.map((user) => clientsOf(site, user, aliases)))
  return clients.flat().sort((a, b) => a.id.localeCompare(b.id))
}

async function clientNamed(
  site: Site,
  id: string,
): Promise<{ client: ApiClient; user: UserRecord }> {
  const users = new UserRepository(site.db)
  const wanted = id.trim()
  const aliases = await groupAliases(site.db)
  for (const candidate of new Set([wanted, wholeClientId(wanted)])) {
    const owner = await users.clientCredentialOwner(candidate)
    const user = owner && (await users.all()).find((u) => u.id === owner.userId)
    const client = user && (await clientsOf(site, user, aliases)).find((c) => c.id === candidate)
    if (client) return { client, user }
  }
  throw new UserAdminError(
    'not_found',
    `There is no API client "${wanted}".`,
    '`crombolo api-client list` lists them.',
  )
}

const auditing =
  (db: Db, caller: ApiClientCaller) =>
  (action: string, account: { key: string; name: string }, detail: string) =>
    recordAudit(db, {
      category: 'user',
      action,
      source: caller.source,
      ...(caller.by.key ? { userKey: caller.by.key } : {}),
      userName: caller.by.name,
      entityType: 'User',
      entityKey: account.key,
      entityName: account.name,
      forwardedFor: caller.forwardedFor ?? null,
      detail: caller.detail ? `${detail}. ${caller.detail}` : detail,
    })

/** Makes an account for a client, in these groups, with its id and first secret. */
export async function newApiClient(
  site: Site,
  caller: ApiClientCaller,
  asked: { id: string; groups: readonly string[] },
  options: { dryRun?: boolean } = {},
): Promise<{ client: ApiClient; secret: string | null }> {
  mayChange(caller.principal)
  const id = wholeClientId(asked.id)
  const name = id.slice(API_CLIENT_ID_PREFIX.length)
  if (!ID.test(name))
    throw new UserAdminError(
      'usage',
      'A client id is letters, numbers, dots, dashes and underscores, 100 at most.',
    )
  if (asked.groups.length === 0)
    throw new UserAdminError('usage', 'An API client needs at least one group.')
  const groupKeys: string[] = []
  for (const alias of new Set(asked.groups)) groupKeys.push(await groupKeyOf(site.db, alias))
  const taken = () => new UserAdminError('conflict', `There is already an API client "${id}".`)
  if (await new UserRepository(site.db).clientCredentialOwner(id)) throw taken()
  const aliases = await groupAliases(site.db)
  if (options.dryRun)
    return {
      client: {
        id,
        account: '',
        name,
        enabled: true,
        groups: groupKeys.map((k) => aliases.get(k) ?? k),
        added: new Date().toISOString(),
        lastUsed: null,
        oldSecretUntil: null,
        usedFor: usesOf(site.config, id),
      },
      secret: null,
    }
  const secret = newSecret()
  const hash = await hashPassword(secret)
  const user = await site.db.transaction(async (tx) => {
    const users = new UserRepository(tx)
    const key = crypto.randomUUID()
    const made = await users.create({
      key,
      name,
      userName: serviceAccountLogin(name, key),
      email: '',
      kind: 'Api',
      groupKeys,
      languageIsoCode: null,
    })
    if (!made || !(await users.addClientCredential(made.id, id, hash))) throw taken()
    return made
  })
  const audit = auditing(site.db, caller)
  await audit('Create', user, 'A service account')
  await audit('AddClientCredentials', user, `Client id ${id} added`)
  return { client: (await clientsOf(site, user, aliases))[0] as ApiClient, secret }
}

/** A new secret for a client; the one before it works until `oldStops`. */
export async function rotateApiClient(
  site: Site,
  caller: ApiClientCaller,
  id: string,
  options: { oldStops?: string; dryRun?: boolean } = {},
): Promise<{ client: ApiClient; secret: string | null }> {
  mayChange(caller.principal)
  const stops = options.oldStops ?? 'now'
  if (!Object.hasOwn(OLD_SECRET_STOPS, stops))
    throw new UserAdminError('usage', 'Say when the old secret stops: now, day or week.')
  const { client, user } = await clientNamed(site, id)
  const after = OLD_SECRET_STOPS[stops as OldSecretStops]
  const until = after > 0 ? new Date(Date.now() + after) : undefined
  const now = { ...client, oldSecretUntil: until?.toISOString() ?? null }
  if (options.dryRun) return { client: now, secret: null }
  const secret = newSecret()
  await new UserRepository(site.db).replaceClientSecret(
    client.id,
    await hashPassword(secret),
    until,
  )
  await auditing(site.db, caller)(
    'RotateClientSecret',
    user,
    until
      ? `A new secret for ${client.id}; the old one works until ${until.toISOString()}`
      : `A new secret for ${client.id}; the old one stopped`,
  )
  return { client: now, secret }
}

/**
 * Removes a client's id and secret, ending its sign-ins. The account goes on where it has
 * another client, and is disabled where it has none, staying for the audit log.
 */
export async function removeApiClient(
  site: Site,
  caller: ApiClientCaller,
  id: string,
  options: { dryRun?: boolean } = {},
): Promise<ApiClientRemoved> {
  mayChange(caller.principal)
  const { client, user } = await clientNamed(site, id)
  if (client.usedFor.length > 0)
    throw new UserAdminError(
      'refused',
      `The site's settings use ${client.id}, so it can't be removed: ${client.usedFor.join('; ')}.`,
      'Take it out of the settings first.',
    )
  const removed = await site.db.transaction(async (tx) => {
    const users = new UserRepository(tx)
    const last = (await users.clientCredentials(user.id)).every((other) => other === client.id)
    const accountDisabled = last && user.kind === 'Api'
    if (accountDisabled) {
      const admin = (await new UserGroupRepository(tx).byAlias(ADMIN_GROUP_ALIAS))?.key
      const holds = (u: UserRecord) => admin !== undefined && u.groupKeys.includes(admin)
      if (
        holds(user) &&
        !(await users.all()).some((u) => u.id !== user.id && holds(u) && u.isApproved)
      )
        throw new UserAdminError('refused', 'That would leave the site with no administrator.')
    }
    if (!options.dryRun) {
      await users.removeClientCredential(user.id, client.id)
      if (accountDisabled) await users.setApproved([user.key], false)
    }
    return { client: { ...client, enabled: client.enabled && !accountDisabled }, accountDisabled }
  })
  if (options.dryRun) return removed
  const audit = auditing(site.db, caller)
  await audit('DeleteClientCredentials', user, `Client id ${client.id} removed`)
  if (removed.accountDisabled) await audit('Disable', user, 'It has no client left')
  return removed
}
