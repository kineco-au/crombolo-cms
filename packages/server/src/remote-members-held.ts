/**
 * Story 542: the remote protocol's routes for a site that holds members for another (story
 * 444). They answer the member and member group ports as this site's own back office uses
 * them, so the other site's remote ports reach them unchanged: members found, read, made,
 * changed and removed, the lookups pickers use, the groups, the member types, a member's sign-ins, a reset
 * link and `crombolo members link`. Each is for whoever holds Members here.
 */
import {
  checkMemberSave,
  memberFailure,
  type Principal,
  toSaveMember,
} from '@crombolo/api-management'
import { hasSection, type MemberGroupStatus } from '@crombolo/api-management/domain'
import { hasAccessToSensitiveData, normaliseUuid, paged, parseSkipTake } from '@crombolo/core'
import type { Db } from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import type { MemberPorts } from './member-admin.ts'
import { linkMembersByProperty } from './member-links.ts'
import { MEMBER_TYPES_HELD, memberTypesHere } from './member-types-held.ts'
import { MEMBER_GROUPS_FOLLOWED, MEMBERS_HELD } from './members-remote.ts'
import type { RemoteContext } from './remote-context.ts'
import { any, type Gate, type Params, routeTable } from './route-table.ts'

interface Problem {
  code: string
  title: string
  detail?: string
}

export interface MembersHeldOptions {
  db: Db
  /** The site's own member ports; never those of a site it keeps its members at. */
  ports: () => Promise<MemberPorts>
  /** The identity providers members sign in with here, for `members link`. */
  declaredProviders: () => readonly string[]
  problem(status: number, body: Problem): Response
  /** A refusal when the site's remote access level takes no changes. */
  levelRefusal(): Response | undefined
  /** Asked before a route that may write runs (story 543). */
  gate?: Gate
}

const KEY = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const READING = new Set(['GET', 'HEAD'])

const bodyOf = async (request: Request): Promise<Record<string, unknown>> => {
  const read = await request.json().catch(() => ({}))
  return read && typeof read === 'object' ? (read as Record<string, unknown>) : {}
}

const created = (key: string) =>
  new Response(JSON.stringify({ id: key }), {
    status: 201,
    headers: { 'content-type': 'application/json', 'umb-generated-resource': key },
  })

const ok = () => new Response(null, { status: 200 })

function groupAnswer(status: MemberGroupStatus, problem: MembersHeldOptions['problem']): Response {
  if (status === 'ok') return ok()
  if (status === 'not-found')
    return problem(404, { code: 'not-found', title: 'The member group could not be found' })
  return Response.json(
    {
      status: 400,
      code: 'duplicate-name',
      title: 'Duplicate member group name',
      detail: 'Another member group already uses this name.',
      operationStatus: 'DuplicateName',
    },
    { status: 400, headers: { 'content-type': 'application/problem+json' } },
  )
}

export function createMembersHeldRoutes(options: MembersHeldOptions) {
  const { problem } = options
  /** A write, audited by the member's or group's key, as the Management API audits it. */
  const audited = async (
    response: Response,
    principal: Principal,
    request: Request,
    action: string,
    entityType: 'Member' | 'MemberGroup',
    key: string | null,
  ) => {
    const entityKey = key ?? response.headers.get('umb-generated-resource')
    if (response.ok && entityKey)
      await recordAudit(options.db, {
        category: 'member',
        action,
        source: 'request',
        userKey: principal.id,
        userName: principal.name,
        entityType,
        entityKey,
        forwardedFor: request.headers.get('x-forwarded-for'),
      })
    return response
  }
  const notFound = (title: string) => problem(404, { code: 'not-found', title })
  const flag = (value: string | null) => (value === null ? undefined : value === 'true')

  async function members(request: Request, url: URL, principal: Principal, rest: string[]) {
    const ports = await options.ports()
    const port = ports.members
    const query = url.searchParams
    const [first, second] = rest
    if (first === undefined) {
      if (request.method === 'GET') {
        const page = parseSkipTake(query)
        if (!page.ok) return problem(400, { code: 'bad-request', title: 'Skip and take are wrong' })
        const result = await port.filter(
          {
            ...page.value,
            memberTypeKey: query.get('memberTypeId'),
            memberGroupName: query.get('memberGroupName'),
            isApproved: flag(query.get('isApproved')),
            isLockedOut: flag(query.get('isLockedOut')),
            filter: query.get('filter') ?? undefined,
            orderBy: query.get('orderBy') ?? undefined,
            orderDirection:
              query.get('orderDirection') === 'Descending' ? 'Descending' : 'Ascending',
          },
          principal,
        )
        return Response.json(paged(result.items, result.total))
      }
      if (request.method === 'POST') {
        const body = await bodyOf(request)
        const key = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID()
        const input = toSaveMember(key, body)
        const invalid = await checkMemberSave(port, input, true)
        if (invalid) return invalid
        const result = await port.create(input, principal)
        if (!result.ok) return memberFailure('Could not create the member', result)
        return audited(created(result.key), principal, request, 'Create', 'Member', null)
      }
      return new Response(null, { status: 405 })
    }
    if (first === 'items' && request.method === 'GET')
      return Response.json(await port.items(query.getAll('id')))
    if (first === 'search' && request.method === 'GET') {
      const page = parseSkipTake(query)
      if (!page.ok) return problem(400, { code: 'bad-request', title: 'Skip and take are wrong' })
      const result = await port.search(query.get('query') ?? '', {
        ...page.value,
        allowedMemberTypeKeys: query.getAll('allowedMemberTypes'),
      })
      return Response.json(paged(result.items, result.total))
    }
    if (first === 'link' && request.method === 'POST') {
      const asked = await bodyOf(request)
      const provider = typeof asked.provider === 'string' ? asked.provider.trim() : ''
      const property = typeof asked.property === 'string' ? asked.property.trim() : ''
      if (!provider || !property)
        return problem(400, {
          code: 'bad-request',
          title: 'Name the member identity provider and the property holding their id.',
        })
      return Response.json(
        await linkMembersByProperty(options.db, {
          provider,
          property,
          declared: [...options.declaredProviders()],
          source: 'request',
          dryRun: asked.dryRun === true,
          user: { key: principal.id, name: principal.name },
        }),
      )
    }
    if (!KEY.test(first)) return notFound('The member could not be found')
    const key = normaliseUuid(first)
    if (second === 'sign-ins' && request.method === 'GET') {
      const sensitive = hasAccessToSensitiveData(principal.groups ?? [])
      const items = (await ports.memberLookup.signIns(key)).map(({ subject, ...login }) => ({
        ...login,
        ...(sensitive && subject !== undefined ? { subject } : {}),
      }))
      return Response.json({ items })
    }
    if (second === 'reset-link' && request.method === 'POST') {
      const member = await port.byKey(key, principal)
      if (!member) return notFound('There is no such member.')
      const outcome = await ports.memberLookup.resetLink(
        {
          key,
          name: member.variants[0]?.name || member.username,
          email: member.email,
          username: member.username,
        },
        principal,
        url.origin,
      )
      if ('refused' in outcome)
        return outcome.refused === 'provider'
          ? problem(403, {
              code: 'signs-in-through-provider',
              title:
                'They sign in only through an identity provider, so have no password to reset.',
            })
          : problem(409, {
              code: 'unavailable',
              title:
                'This site has no page for setting a password: set members.resetPasswordPage there.',
            })
      await recordAudit(options.db, {
        category: 'member',
        action: 'SendPasswordReset',
        source: 'request',
        userKey: principal.id,
        userName: principal.name,
        entityType: 'Member',
        entityKey: key,
      })
      return Response.json({ sent: outcome.sent, ...(outcome.sent ? {} : { link: outcome.link }) })
    }
    if (second !== undefined) return notFound('There is nothing here')
    if (request.method === 'GET') {
      const member = await port.byKey(key, principal)
      return member ? Response.json(member) : notFound('The member could not be found')
    }
    if (request.method === 'PUT') {
      if (!(await port.byKey(key, principal))) return notFound('The member could not be found')
      const input = toSaveMember(key, await bodyOf(request))
      const invalid = await checkMemberSave(port, input, false)
      if (invalid) return invalid
      const result = await port.update(key, input, principal)
      if (!result.ok) return memberFailure('Could not save the member', result)
      return audited(ok(), principal, request, 'Save', 'Member', key)
    }
    if (request.method === 'DELETE') {
      const result = await port.remove(key, principal)
      if (typeof result === 'object') return memberFailure('Could not delete the member', result)
      if (!result) return notFound('The member could not be found')
      return audited(ok(), principal, request, 'Delete', 'Member', key)
    }
    return new Response(null, { status: 405 })
  }

  async function groups(request: Request, url: URL, principal: Principal, rest: string[]) {
    const port = (await options.ports()).groups
    const query = url.searchParams
    const [first] = rest
    const nameOf = async () => {
      const body = await bodyOf(request)
      return typeof body.name === 'string' ? body.name.trim() : ''
    }
    const paging = () => parseSkipTake(query)
    if (first === undefined || first === 'tree') {
      if (request.method === 'GET') {
        const page = paging()
        if (!page.ok) return problem(400, { code: 'bad-request', title: 'Skip and take are wrong' })
        const result = first === 'tree' ? await port.tree(page.value) : await port.list(page.value)
        return Response.json(paged(result.items, result.total))
      }
      if (request.method === 'POST' && first === undefined) {
        const body = await bodyOf(request)
        const name = typeof body.name === 'string' ? body.name.trim() : ''
        if (!name) return problem(400, { code: 'bad-request', title: 'A name is required' })
        const result = await port.create(
          { key: typeof body.id === 'string' && body.id ? body.id : undefined, name },
          principal,
        )
        if (result.status !== 'ok' || !result.key) return groupAnswer(result.status, problem)
        return audited(created(result.key), principal, request, 'Create', 'MemberGroup', null)
      }
      return new Response(null, { status: 405 })
    }
    if (first === 'items' && request.method === 'GET')
      return Response.json(await port.items(query.getAll('id')))
    if (!KEY.test(first) || rest.length > 1) return notFound('The member group could not be found')
    const key = normaliseUuid(first)
    if (request.method === 'GET') {
      const group = await port.byKey(key)
      return group ? Response.json(group) : notFound('The member group could not be found')
    }
    if (request.method === 'PUT') {
      const name = await nameOf()
      if (!name) return problem(400, { code: 'bad-request', title: 'A name is required' })
      const answer = groupAnswer(await port.rename(key, name, principal), problem)
      return audited(answer, principal, request, 'Save', 'MemberGroup', key)
    }
    if (request.method === 'DELETE') {
      const answer = groupAnswer(await port.remove(key, principal), problem)
      return audited(answer, principal, request, 'Delete', 'MemberGroup', key)
    }
    return new Response(null, { status: 405 })
  }

  /** Story 1282: the member types here, and the aliases of their fields. */
  async function memberTypes(request: Request) {
    if (request.method !== 'GET') return new Response(null, { status: 405 })
    const items = (await memberTypesHere(options.db).all()).map(({ key, fields }) => ({
      key,
      properties: [...fields.keys()].sort(),
    }))
    return Response.json({ items }, { headers: { 'cache-control': 'no-store' } })
  }

  const held =
    (kind: 'members' | 'member-groups' | 'member-types') =>
    ({ request, url, principal }: RemoteContext, params: Params) => {
      if (principal.ci)
        return problem(403, {
          code: 'ci-cannot-change-people',
          title: 'Members need a person or a service account',
        })
      if (!hasSection(principal, 'members'))
        return problem(403, { code: 'forbidden', title: 'You may not look after members here' })
      if (!READING.has(request.method)) {
        const level = options.levelRefusal()
        if (level) return level
      }
      if (kind === 'member-types') return memberTypes(request)
      const rest = (params.rest ?? '').split('/').filter(Boolean).map(decodeURIComponent)
      return kind === 'members'
        ? members(request, url, principal, rest)
        : groups(request, url, principal, rest)
    }

  const routes = routeTable<RemoteContext>([
    any('members-held/member-types', 'allowed', held('member-types')),
    any('members-held/members/*rest', 'allowed', held('members')),
    any('members-held/member-groups/*rest', 'allowed', held('member-groups')),
  ])

  return {
    capabilities: [MEMBERS_HELD, MEMBER_GROUPS_FOLLOWED, MEMBER_TYPES_HELD],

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
