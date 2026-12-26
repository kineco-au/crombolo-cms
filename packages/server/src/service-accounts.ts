/**
 * Service accounts (story 433): the API users other systems and the site's own code sign
 * in as, at `<plugin>/api/service-accounts`, for administrators alone. What each is used for
 * comes from the config the server started with; taking away what something depends on is
 * refused unless the caller says they know, naming each use. docs/backoffice-hosting.md,
 * "Service accounts".
 */
import { randomBytes } from 'node:crypto'
import type { Principal } from '@crombolo/api-management/domain'
import { hashPassword } from '@crombolo/auth'
import { normaliseUuid } from '@crombolo/core'
import {
  AuditLog,
  type ClientCredentialDetail,
  type Db,
  UserGroupRepository,
  type UserRecord,
  UserRepository,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { API_CLIENT_ID_PREFIX } from './config.ts'
import { type Gate, type Params, read, routeTable, write } from './route-table.ts'

/** The settings that name an API client, in the words the screen says them in. */
export interface ServiceAccountSettings {
  content?: { actAs?: string }
  members?: { actAs?: string; managedBy?: readonly string[]; actorsFrom?: readonly string[] }
  forms?: { actorsFrom?: readonly string[] }
  users?: { managedBy: readonly string[] }
  groups?: { managedBy: readonly string[] }
}

/** What each client id is used for, from the config. */
export function serviceAccountUses(config: ServiceAccountSettings): (clientId: string) => string[] {
  return (clientId) => [
    ...(config.content?.actAs === clientId ? ["Changes pages for the site's own code"] : []),
    ...(config.members?.actAs === clientId
      ? ['Reads and changes members for background jobs']
      : []),
    ...(config.members?.managedBy?.includes(clientId)
      ? ["Keeps this site's members from a directory up to date"]
      : []),
    ...(config.members?.actorsFrom?.includes(clientId)
      ? ["Manages this site's members from another site, saying who for"]
      : []),
    ...(config.forms?.actorsFrom?.includes(clientId)
      ? ["Reviews this site's form entries from another site, saying who for"]
      : []),
    ...(config.users?.managedBy.includes(clientId) ? ["Keeps this site's users up to date"] : []),
    ...(config.groups?.managedBy.includes(clientId) ? ["Keeps this site's groups up to date"] : []),
  ]
}

/** The uses of all an account's client ids. */
export const accountUses = (uses: (clientId: string) => string[], clientIds: readonly string[]) => [
  ...new Set(clientIds.flatMap(uses)),
]

/** How long a replaced secret keeps working. */
export const OLD_SECRET_STOPS = { now: 0, day: 24 * 60 * 60 * 1000, week: 7 * 24 * 60 * 60 * 1000 }
export type OldSecretStops = keyof typeof OLD_SECRET_STOPS

export interface ServiceAccountView {
  key: string
  name: string
  enabled: boolean
  groups: Array<{ key: string; name: string }>
  clients: Array<{
    clientId: string
    addedAt: string
    lastUsedAt: string | null
    oldSecretUntil: string | null
    usedFor: string[]
  }>
  lastUsedAt: string | null
  usedFor: string[]
}

type Client = { ipAddress: string | null; forwardedFor: string | null }

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
const refused = (message: string, status = 400) => json({ message }, status)

/** A refusal naming what would stop, unless the caller says they know (`?confirm=true`). */
const inUse = (what: string, uses: readonly string[]) =>
  json(
    {
      message: `${what} would stop what it is used for: ${uses.join('; ')}.`,
      uses,
      confirm: true,
    },
    409,
  )

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'account'

/** The login an account is kept under, which nobody signs in with. */
export const serviceAccountLogin = (name: string, key: string) =>
  `service-${slug(name)}-${key.slice(0, 8)}`

/** Why someone may not look after service accounts, or undefined where they may. */
export const serviceAccountRefusal = (principal: Principal): string | undefined =>
  principal.isAdmin ? undefined : 'Only an administrator can look after service accounts.'

export function createServiceAccountsApi(deps: {
  db: Db
  uses: () => (clientId: string) => string[]
  /** Story 543: asked before each write; refuses a content write on a locked site. */
  gate?: Gate
}) {
  const { db } = deps
  const users = new UserRepository(db)
  const groups = new UserGroupRepository(db)

  const view = async (user: UserRecord): Promise<ServiceAccountView> => {
    const uses = deps.uses()
    const clients: ClientCredentialDetail[] = await users.clientCredentialDetails(user.id)
    const names = new Map((await groups.byKeys(user.groupKeys)).map((g) => [g.key, g.name]))
    const last = clients
      .map((c) => c.lastUsedAt?.getTime() ?? 0)
      .reduce((a, b) => Math.max(a, b), user.lastLoginDate?.getTime() ?? 0)
    return {
      key: user.key,
      name: user.name,
      enabled: user.isApproved && !user.isLockedOut,
      groups: user.groupKeys.map((key) => ({ key, name: names.get(key) ?? key })),
      clients: clients.map((c) => ({
        clientId: c.clientId,
        addedAt: c.addedAt.toISOString(),
        lastUsedAt: c.lastUsedAt?.toISOString() ?? null,
        oldSecretUntil: c.oldSecretUntil?.toISOString() ?? null,
        usedFor: uses(c.clientId),
      })),
      lastUsedAt: last > 0 ? new Date(last).toISOString() : null,
      usedFor: accountUses(
        uses,
        clients.map((c) => c.clientId),
      ),
    }
  }

  const account = async (key: string) => {
    const user = /^[0-9a-f-]{32,36}$/i.test(key) ? await users.byKey(key) : undefined
    return user?.kind === 'Api' ? user : undefined
  }

  const groupsExist = async (keys: unknown): Promise<string[] | undefined> => {
    if (!Array.isArray(keys) || keys.some((k) => typeof k !== 'string')) return undefined
    const wanted: string[] = [...new Set((keys as string[]).map((k) => normaliseUuid(k)))]
    return (await groups.byKeys(wanted)).length === wanted.length ? wanted : undefined
  }

  const newSecret = () => randomBytes(32).toString('base64url')

  interface Call {
    request: Request
    principal: Principal
    client: Client
    confirmed: boolean
  }

  const bodyOf = async (request: Request) =>
    (await request.json().catch(() => ({}))) as Record<string, unknown>
  const auditOf =
    ({ principal, client }: Call) =>
    (action: string, who: { key: string; name: string }, detail?: string) =>
      recordAudit(db, {
        category: 'user',
        action,
        source: 'request',
        userKey: principal.id,
        userName: principal.name,
        entityType: 'User',
        entityKey: who.key,
        entityName: who.name,
        detail: detail ?? null,
        ...client,
        ...client,
      })

  /** The account a path names with its client ids and what uses it, or the refusal. */
  const load = async (key: string | undefined, kind?: string, clientId?: string) => {
    const user = key ? await account(key) : undefined
    if (!user) return refused('There is no such service account.', 404)
    const clientIds = (await users.clientCredentials(user.id)) as string[]
    if (kind === 'clients' && clientId && !clientIds.includes(clientId))
      return refused('This account has no such client id.', 404)
    return { user, clientIds, uses: accountUses(deps.uses(), clientIds) }
  }

  const setEnabled =
    (enable: boolean) =>
    async (call: Call, { key }: Params): Promise<Response> => {
      const found = await load(key)
      if (found instanceof Response) return found
      const { user, uses } = found
      if (!enable && uses.length > 0 && !call.confirmed) return inUse('Disabling it', uses)
      await users.setApproved([user.key], enable)
      if (enable) await users.unlock([user.key])
      await auditOf(call)(enable ? 'Enable' : 'Disable', user)
      return json(await view((await users.byKey(user.key)) as UserRecord))
    }

  const routes = routeTable<Call>([
    read('', async () => {
      const all = (await users.all()).filter((u) => u.kind === 'Api')
      all.sort((a, b) => a.name.localeCompare(b.name))
      const choices = (await groups.all()).map((g) => ({ key: g.key, name: g.name }))
      return json({ items: await Promise.all(all.map(view)), groups: choices })
    }),
    write('POST', '', 'allowed', async (call) => {
      const input = await bodyOf(call.request)
      const name = typeof input.name === 'string' ? input.name.trim() : ''
      if (!name) return refused('A service account needs a name.')
      const groupKeys = await groupsExist(input.groupKeys ?? [])
      if (!groupKeys) return refused('One of those groups is not there.')
      const key = crypto.randomUUID()
      const created = await users.create({
        key,
        name,
        userName: serviceAccountLogin(name, key),
        email: '',
        kind: 'Api',
        groupKeys,
        languageIsoCode: null,
      })
      if (!created) return refused('The service account could not be made.')
      await auditOf(call)('Create', created, 'A service account')
      return json(await view(created), 201)
    }),
    read(':key', async (_call, { key }) => {
      const found = await load(key)
      if (found instanceof Response) return found
      const { user } = found
      const entries = await new AuditLog(db).query({ entityKey: user.key }, { skip: 0, take: 50 })
      return json({
        ...(await view(user)),
        activity: entries.items.map((e) => ({
          at: e.occurredAt.toISOString(),
          action: e.action,
          by: e.userName,
          detail: e.detail,
        })),
      })
    }),
    write('PUT', ':key', 'allowed', async (call, { key }) => {
      const found = await load(key)
      if (found instanceof Response) return found
      const { user } = found
      const input = await bodyOf(call.request)
      const name = typeof input.name === 'string' ? input.name.trim() : user.name
      if (!name) return refused('A service account needs a name.')
      const groupKeys =
        input.groupKeys === undefined ? user.groupKeys : await groupsExist(input.groupKeys)
      if (!groupKeys) return refused('One of those groups is not there.')
      const result = await users.update(user.key, {
        name,
        userName: user.userName,
        email: user.email,
        languageIsoCode: user.languageIsoCode,
        groupKeys,
      })
      if (result !== 'updated') return refused('The service account could not be changed.')
      await auditOf(call)('Update', { key: user.key, name })
      return json(await view((await users.byKey(user.key)) as UserRecord))
    }),
    write('DELETE', ':key', 'allowed', async (call, { key }) => {
      const found = await load(key)
      if (found instanceof Response) return found
      const { user, uses } = found
      if (uses.length > 0 && !call.confirmed) return inUse('Deleting it', uses)
      await users.delete(user.key)
      await auditOf(call)(
        'Delete',
        user,
        uses.length > 0 ? `Deleted, though used for: ${uses.join('; ')}` : 'Deleted',
      )
      return json({ deleted: user.key })
    }),
    write('POST', ':key/enable', 'allowed', setEnabled(true)),
    write('POST', ':key/disable', 'allowed', setEnabled(false)),
    write('POST', ':key/clients', 'allowed', async (call, { key }) => {
      const found = await load(key)
      if (found instanceof Response) return found
      const { user } = found
      const clientId = `${API_CLIENT_ID_PREFIX}${slug(user.name)}-${randomBytes(4).toString('hex')}`
      const secret = newSecret()
      if (!(await users.addClientCredential(user.id, clientId, await hashPassword(secret))))
        return refused('That client id is taken; try again.', 409)
      await auditOf(call)('AddClientCredentials', user, `Client id ${clientId} added`)
      return json({ clientId, secret }, 201)
    }),
    // The middle segment is checked only when it says `clients`, as it always was.
    write(
      'POST',
      ':key/:kind/:clientId/secret',
      'allowed',
      async (call, { key, kind, clientId }) => {
        const found = await load(key, kind, clientId)
        if (found instanceof Response) return found
        if (!clientId) return undefined
        const { user } = found
        const input = await bodyOf(call.request)
        const stops = (input.oldStops ?? 'now') as string
        if (!(stops in OLD_SECRET_STOPS))
          return refused('Say when the old secret stops: now, in a day, or in a week.')
        const after = OLD_SECRET_STOPS[stops as OldSecretStops]
        const until = after > 0 ? new Date(Date.now() + after) : undefined
        const secret = newSecret()
        await users.replaceClientSecret(clientId, await hashPassword(secret), until)
        await auditOf(call)(
          'RotateClientSecret',
          user,
          until
            ? `A new secret for ${clientId}; the old one works until ${until.toISOString()}`
            : `A new secret for ${clientId}; the old one stopped`,
        )
        return json({ clientId, secret, oldSecretUntil: until?.toISOString() ?? null })
      },
    ),
    write('DELETE', ':key/:kind/:clientId', 'allowed', async (call, { key, kind, clientId }) => {
      const found = await load(key, kind, clientId)
      if (found instanceof Response) return found
      if (!clientId) return undefined
      const { user } = found
      const clientUses = deps.uses()(clientId)
      if (clientUses.length > 0 && !call.confirmed) return inUse('Removing it', clientUses)
      await users.removeClientCredential(user.id, clientId)
      await auditOf(call)('DeleteClientCredentials', user, `Client id ${clientId} removed`)
      return json(await view(user))
    }),
  ])

  return {
    routes,

    async handle(
      request: Request,
      principal: Principal,
      rest: string,
      client: Client,
    ): Promise<Response> {
      const refusal = serviceAccountRefusal(principal)
      if (refusal) return refused(refusal, 403)
      const confirmed = new URL(request.url).searchParams.get('confirm') === 'true'
      const call = { request, principal, client, confirmed }
      const answer = await routes.handle(request, rest, call, deps.gate)
      if (answer) return answer
      const parts = rest.split('/').filter(Boolean).map(decodeURIComponent)
      const found = await load(parts[0], parts[1], parts[2])
      return found instanceof Response ? found : refused('Not found.', 404)
    },
  }
}
