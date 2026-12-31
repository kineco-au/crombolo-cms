/**
 * The remote protocol's routes for back-office users (story 356): a user found,
 * changed and removed, open sign-ins listed and ended, and where a group starts
 * and who owns it. Each answers as the signed-in person through the core the
 * command line uses; CI is refused, since these act for a person. A write is
 * audited as the Management API audits the same change, by key.
 */
import {
  hasSection,
  NewOwnerRefused,
  type Principal,
  WorkspacesNeedNewOwner,
} from '@crombolo/api-management/domain'
import { AuthStore } from '@crombolo/auth'
import type { Db } from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import {
  type ApiClientCaller,
  listApiClients,
  newApiClient,
  removeApiClient,
  rotateApiClient,
} from './api-clients.ts'
import type { CromboloConfig } from './config.ts'
import { groupPageAccess, setGroupPageAccess } from './group-page-access.ts'
import type { HostedGroups } from './hosted-groups.ts'
import type { RemoteContext } from './remote-context.ts'
import { changesDefinition, type GroupRequest, groupDefinition } from './remote-groups.ts'
import { any, type Gate, routeTable } from './route-table.ts'
import {
  changePicture,
  changeUser,
  endSignIn,
  findUser,
  type GroupPlaceChange,
  listUsers,
  type NewUser,
  newUser,
  placeGroup,
  removeUser,
  signIns,
  UserAdminError,
  type UserChange,
  type UserPorts,
} from './user-admin.ts'

interface Problem {
  code: string
  title: string
  detail?: string
  items?: string[]
  owners?: WorkspacesNeedNewOwner['owners']
}

export interface UserRouteOptions {
  db: Db
  config: CromboloConfig
  ports: () => Promise<UserPorts> | UserPorts
  problem(status: number, body: Problem): Response
  /** A refusal when the site's remote access level takes no changes. */
  levelRefusal(): Response | undefined
  /** Story 1255: the groups' definitions; absent, those routes are not offered. */
  groups?: HostedGroups
  /** Asked before a route that may write runs (story 543). */
  gate?: Gate
}

/** A picture is sent as the square the command line made of it. */
const MAX_PICTURE_BYTES = 5 * 1024 * 1024

const KEY = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

const STATUS: Record<UserAdminError['kind'], [number, string]> = {
  not_found: [404, 'not-found'],
  refused: [403, 'forbidden'],
  usage: [400, 'bad-request'],
  conflict: [409, 'conflict'],
}

const body = async (request: Request): Promise<Record<string, unknown>> => {
  const read = await request.json().catch(() => ({}))
  return read && typeof read === 'object' ? (read as Record<string, unknown>) : {}
}

/** An answer that holds what is shown once. */
const once = (answer: unknown, status = 200) =>
  Response.json(answer, { status, headers: { 'cache-control': 'no-store' } })

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)
const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []

/** A user change as a request names it: only the fields it gives. */
function userChangeOf(asked: Record<string, unknown>): UserChange {
  const change: UserChange = {}
  if (text(asked.name) !== undefined) change.name = text(asked.name)
  if (text(asked.email) !== undefined) change.email = text(asked.email)
  if (text(asked.handle) !== undefined) change.handle = text(asked.handle)
  if (text(asked.uiLanguage) !== undefined) change.uiLanguage = text(asked.uiLanguage)
  if (Array.isArray(asked.addGroups)) change.addGroups = texts(asked.addGroups)
  if (Array.isArray(asked.removeGroups)) change.removeGroups = texts(asked.removeGroups)
  return change
}

function placeChangeOf(asked: Record<string, unknown>): GroupPlaceChange {
  const change: GroupPlaceChange = {}
  for (const tree of ['content', 'media', 'library', 'blueprints'] as const)
    if (text(asked[tree]) !== undefined) change[tree] = text(asked[tree])
  if (typeof asked.sharedFields === 'boolean') change.sharedFields = asked.sharedFields
  if (Array.isArray(asked.addOwners)) change.addOwners = texts(asked.addOwners)
  if (Array.isArray(asked.removeOwners)) change.removeOwners = texts(asked.removeOwners)
  return change
}

/** Story 682: who takes the open workspaces the change would strand. */
const newOwnerOf = (asked: Record<string, unknown>) =>
  text(asked.newOwner)?.trim() ? { newOwner: text(asked.newOwner)?.trim() } : undefined

/** The session a request's bearer token belongs to, so its own sign-in is marked. */
async function sessionOf(db: Db, request: Request): Promise<string | undefined> {
  const header = request.headers.get('authorization')
  if (!header?.toLowerCase().startsWith('bearer ')) return undefined
  return (await new AuthStore(db).findToken(header.slice(7).trim(), 'access'))?.sessionId
}

export function createUserRoutes(options: UserRouteOptions) {
  const { db, problem } = options
  const refused = (error: unknown): Response => {
    // Story 682: each person's open workspaces, and who could take them all over.
    if (error instanceof WorkspacesNeedNewOwner)
      return problem(409, {
        code: 'needs-new-owner',
        title: error.message,
        items: error.owners.flatMap((o) => o.workspaces.map((w) => `${o.owner.name}: ${w.name}`)),
        owners: error.owners,
      })
    if (error instanceof NewOwnerRefused)
      return problem(409, { code: 'new-owner-refused', title: error.message })
    if (!(error instanceof UserAdminError)) throw error
    const [status, code] = STATUS[error.kind]
    return problem(status, {
      code,
      title: error.message,
      ...(error.hint ? { detail: error.hint } : {}),
    })
  }
  const audited = (
    principal: Principal,
    request: Request,
    entry: {
      category: 'user' | 'permission'
      action: string
      entityType: string
      key: string
      name?: string
    },
  ) =>
    recordAudit(db, {
      category: entry.category,
      action: entry.action,
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: entry.entityType,
      entityKey: entry.key,
      ...(entry.name ? { entityName: entry.name } : {}),
      forwardedFor: request.headers.get('x-forwarded-for'),
      detail: 'Through the remote protocol',
    })

  async function users(request: Request, url: URL, principal: Principal, key?: string) {
    const ports = await options.ports()
    const method = request.method
    if (method === 'POST' && !key) {
      const level = options.levelRefusal()
      if (level) return level
      const asked = await body(request)
      const password = text(asked.password)
      const signIn: NewUser['signIn'] =
        asked.invite === true ? 'link' : password !== undefined ? { password } : undefined
      const dryRun = asked.dryRun === true
      const made = await newUser(
        ports,
        principal,
        {
          email: text(asked.email) ?? '',
          name: text(asked.name),
          handle: text(asked.handle),
          groups: texts(asked.groups),
          signIn,
        },
        { dryRun, providers: options.config.backofficeIdentityProviders.length > 0 },
      )
      if (!dryRun)
        await audited(principal, request, {
          category: 'user',
          action: signIn === 'link' ? 'Invite' : 'Create',
          entityType: 'User',
          key: made.user.key,
        })
      return once(made, dryRun ? 200 : 201)
    }
    if (method === 'GET') {
      const find = key ?? url.searchParams.get('find')
      if (find) return Response.json(await findUser(ports, principal, find))
      const asked = url.searchParams
      const count = (name: string, fallback: number) => {
        const value = asked.get(name)
        return value !== null && /^\d+$/.test(value) ? Number(value) : fallback
      }
      return Response.json(
        await listUsers(ports, principal, {
          group: asked.get('group') ?? undefined,
          search: asked.get('search') ?? undefined,
          states: asked.getAll('state'),
          skip: count('skip', 0),
          take: Math.min(count('take', 100), 500),
        }),
      )
    }
    if (!key || !KEY.test(key))
      return problem(400, { code: 'bad-key', title: 'A user is changed by their key' })
    const level = options.levelRefusal()
    if (level) return level
    if (method === 'PATCH') {
      const asked = await body(request)
      const done = await changeUser(ports, principal, key, userChangeOf(asked), newOwnerOf(asked))
      if (done.changed.length > 0)
        await audited(principal, request, {
          category: 'user',
          action: 'Save',
          entityType: 'User',
          key: done.user.key,
        })
      return Response.json(done)
    }
    if (method === 'DELETE') {
      const gone = await removeUser(ports, principal, key)
      await audited(principal, request, {
        category: 'user',
        action: 'Delete',
        entityType: 'User',
        key: gone.key,
      })
      return Response.json(gone)
    }
    return new Response(null, { status: 405 })
  }

  async function picture({ request, principal }: RemoteContext, key: string) {
    if (request.method !== 'PUT' && request.method !== 'DELETE')
      return new Response(null, { status: 405 })
    if (!KEY.test(key))
      return problem(400, { code: 'bad-key', title: 'A user is changed by their key' })
    const level = options.levelRefusal()
    if (level) return level
    const setting = request.method === 'PUT'
    const tooBig = () => problem(413, { code: 'too-large', title: 'The picture is too large.' })
    if (setting && Number(request.headers.get('content-length')) > MAX_PICTURE_BYTES)
      return tooBig()
    const bytes = setting ? new Uint8Array(await request.arrayBuffer()) : null
    if (bytes && bytes.byteLength > MAX_PICTURE_BYTES) return tooBig()
    const changed = await changePicture(await options.ports(), principal, key, bytes)
    if (changed)
      await audited(principal, request, {
        category: 'user',
        action: setting ? 'SetAvatar' : 'RemoveAvatar',
        entityType: 'User',
        key: key.toLowerCase(),
      })
    return Response.json({ changed })
  }

  async function sessions(request: Request, url: URL, principal: Principal, id?: string) {
    const current = await sessionOf(db, request)
    if (request.method === 'GET' && !id) {
      const user = url.searchParams.get('user') ?? undefined
      return Response.json({ items: await signIns(db, principal, { user, current }) })
    }
    if (request.method === 'DELETE' && id) {
      const level = options.levelRefusal()
      if (level) return level
      const ended = await endSignIn(db, principal, id, { current })
      await audited(principal, request, {
        category: 'user',
        action: 'EndSession',
        entityType: 'User',
        key: ended.user.key,
      })
      return Response.json(ended)
    }
    return new Response(null, { status: 405 })
  }

  const definition = (from: GroupRequest) =>
    options.groups
      ? groupDefinition(
          {
            groups: options.groups,
            problem,
            levelRefusal: options.levelRefusal,
            placeOf: placeChangeOf,
            audited: ({ request, principal }, entry) =>
              audited(principal, request, {
                category: 'permission',
                entityType: 'UserGroup',
                ...entry,
              }),
          },
          from,
        )
      : new Response(null, { status: 405 })

  async function group(context: RemoteContext, alias?: string, exporting = false) {
    const { request, url, principal } = context
    const asked = request.method === 'GET' ? {} : await body(request)
    if (!alias || exporting || request.method !== 'PATCH' || changesDefinition(asked))
      return definition({ request, url, principal, alias, exporting, asked })
    const dryRun = url.searchParams.get('dryRun') === 'true'
    if (!dryRun) {
      const level = options.levelRefusal()
      if (level) return level
    }
    const placed = await placeGroup(await options.ports(), principal, alias, placeChangeOf(asked), {
      dryRun,
      asked: newOwnerOf(asked),
    })
    if (!dryRun && placed.changed.length > 0)
      await audited(principal, request, {
        category: 'permission',
        action: 'Save',
        entityType: 'UserGroup',
        key: placed.group.key,
      })
    return Response.json(placed)
  }

  async function pageAccess(request: Request, url: URL, principal: Principal, alias: string) {
    const ports = await options.ports()
    if (request.method === 'GET') {
      const page = url.searchParams.get('page') ?? ''
      return Response.json(await groupPageAccess(ports, principal, alias, page))
    }
    if (request.method !== 'PUT' && request.method !== 'DELETE')
      return new Response(null, { status: 405 })
    const asked = await body(request)
    const dryRun = asked.dryRun === true
    if (!dryRun) {
      const level = options.levelRefusal()
      if (level) return level
    }
    const done = await setGroupPageAccess(
      ports,
      principal,
      alias,
      text(asked.page) ?? '',
      request.method === 'PUT' ? texts(asked.permissions) : null,
      { dryRun, asked: newOwnerOf(asked) },
    )
    if (!dryRun && done.changed)
      await audited(principal, request, {
        category: 'permission',
        action: 'Save',
        entityType: 'UserGroup',
        key: done.access.group.key,
      })
    return Response.json(done)
  }

  async function clients(request: Request, principal: Principal, id?: string, secret = false) {
    const site = { db, config: options.config }
    if (request.method === 'GET' && !id)
      return Response.json({ items: await listApiClients(site, principal) })
    const making = request.method === 'POST' && (!id || secret)
    if (!making && !(request.method === 'DELETE' && id && !secret))
      return new Response(null, { status: 405 })
    const asked = await body(request)
    const dryRun = asked.dryRun === true
    if (!dryRun) {
      const level = options.levelRefusal()
      if (level) return level
    }
    const caller: ApiClientCaller = {
      principal,
      by: { key: principal.id, name: principal.name },
      source: 'request',
      forwardedFor: request.headers.get('x-forwarded-for'),
      detail: 'Through the remote protocol',
    }
    if (request.method === 'DELETE')
      return Response.json(await removeApiClient(site, caller, id as string, { dryRun }))
    if (id)
      return once(
        await rotateApiClient(site, caller, id, { oldStops: text(asked.oldStops), dryRun }),
      )
    return once(
      await newApiClient(
        site,
        caller,
        { id: text(asked.id) ?? '', groups: texts(asked.groups) },
        { dryRun },
      ),
      dryRun ? 200 : 201,
    )
  }

  const person =
    (
      kind:
        | 'user'
        | 'picture'
        | 'sign-in'
        | 'group'
        | 'group-export'
        | 'page-access'
        | 'client'
        | 'client-secret',
    ) =>
    async (context: RemoteContext, named?: string) => {
      const { request, url, principal } = context
      if (principal.ci)
        return problem(403, {
          code: 'ci-cannot-change-people',
          title: 'Changing people needs a person',
          detail: 'Sign in as yourself: CI cannot do this.',
        })
      // Story 364: a sign-in through another service lasts minutes; a way in it made would not.
      if (
        principal.viaExchange &&
        request.method === 'POST' &&
        (kind === 'user' || kind === 'client' || kind === 'client-secret')
      )
        return problem(403, {
          code: 'exchange-cannot-make-sign-in',
          title: 'A sign-in through another service cannot make another way to sign in',
          detail: 'Do it signed in as yourself.',
        })
      try {
        if (kind === 'sign-in') return await sessions(request, url, principal, named)
        if (!hasSection(principal, 'users'))
          return problem(403, { code: 'forbidden', title: 'You may not look after users here' })
        if (kind === 'user') return await users(request, url, principal, named)
        if (kind === 'picture') return await picture(context, named as string)
        if (kind === 'page-access')
          return await pageAccess(request, url, principal, named as string)
        if (kind === 'client' || kind === 'client-secret')
          return await clients(request, principal, named, kind === 'client-secret')
        return await group(context, named, kind === 'group-export')
      } catch (error) {
        return refused(error)
      }
    }

  const routes = routeTable<RemoteContext>([
    any('users', 'allowed', (context) => person('user')(context)),
    any('users/:key', 'allowed', (context, { key }) => person('user')(context, key)),
    any('users/:key/picture', 'allowed', (context, { key }) => person('picture')(context, key)),
    any('sign-ins', 'allowed', (context) => person('sign-in')(context)),
    any('sign-ins/:key', 'allowed', (context, { key }) => person('sign-in')(context, key)),
    any('user-groups', 'allowed', (context) => person('group')(context)),
    any('user-groups/:alias/export', 'allowed', (context, { alias }) =>
      person('group-export')(context, alias),
    ),
    any('user-groups/:alias/access', 'allowed', (context, { alias }) =>
      person('page-access')(context, alias),
    ),
    any('api-clients', 'allowed', (context) => person('client')(context)),
    any('api-clients/:id', 'allowed', (context, { id }) => person('client')(context, id)),
    any('api-clients/:id/secret', 'allowed', (context, { id }) =>
      person('client-secret')(context, id),
    ),
    any('user-groups/:alias', 'allowed', (context, { alias }) => person('group')(context, alias)),
  ])

  return {
    /** The capability these routes add to discovery. */
    capabilities: [
      'users',
      'users-list',
      'users-new',
      'users-picture',
      'users-handle',
      'user-groups-access',
      'api-clients',
      ...(options.groups ? ['user-group-edits'] : []),
    ],

    routes,

    /** Answers one of these routes, or undefined when `what` is none of them. */
    handle(
      request: Request,
      url: URL,
      principal: Principal,
      what: string,
    ): Promise<Response | undefined> {
      return routes.handle(request, what, { request, url, principal }, options.gate)
    },
  }
}
