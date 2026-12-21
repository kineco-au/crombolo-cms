/**
 * Story 708: the environment's webhooks on the remote protocol, for `crombolo webhooks`: list,
 * show, make, change and delete. A webhook is the environment's own, so no workspace holds one
 * and no workflow covers it; a typed-in secret never comes back. docs/webhooks.md.
 */
import type { Principal } from '@crombolo/api-management/domain'
import { hasSection } from '@crombolo/api-management/domain'
import { type AuditEntryInput, ContentTypeRepository, type Db } from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { read, routeTable, write } from './route-table.ts'
import { envReference, type WebhookDefinition } from './webhook-files.ts'
import { MASKED, type WebhookService, type WebhookWriteResult } from './webhooks.ts'

/** What a site offers its webhooks to the command line under. */
export const WEBHOOKS = 'webhooks'

const NO_STORE = { 'cache-control': 'no-store' }

const refuse = (status: number, code: string, title: string, problems?: string[]) =>
  Response.json(
    {
      title,
      code,
      status,
      ...(problems?.length ? { detail: problems.join(' '), problems } : {}),
    },
    { status, headers: NO_STORE },
  )

/** A webhook as the command line reads it: content types by alias, a typed-in secret masked. */
export interface RemoteWebhook {
  key: string
  name: string | null
  description: string | null
  url: string
  enabled: boolean
  events: string[]
  contentTypes: string[]
  workflows: string[]
  headers: Record<string, string>
  payload: 'minimal' | 'crombolo'
}

interface Call {
  request: Request
  principal: Principal
}

export interface RemoteWebhooksHost {
  handle(request: Request, rest: string, principal: Principal): Promise<Response>
}

const strings = (value: unknown): string[] | undefined =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : undefined

export function createRemoteWebhooks(options: {
  db: Db
  webhooks: WebhookService
  clientAddress(request: Request): Partial<Pick<AuditEntryInput, 'ipAddress' | 'forwardedFor'>>
}): RemoteWebhooksHost {
  const { db, webhooks } = options
  const types = () => new ContentTypeRepository(db)

  const shown = async (webhook: WebhookDefinition): Promise<RemoteWebhook> => {
    const aliases: string[] = []
    for (const key of webhook.contentTypeKeys)
      aliases.push(
        key.startsWith('unknown:')
          ? key.slice('unknown:'.length)
          : ((await types().byKey(key))?.alias ?? key),
      )
    return {
      key: webhook.key,
      name: webhook.name,
      description: webhook.description,
      url: webhook.url,
      enabled: webhook.enabled,
      events: webhook.events,
      contentTypes: aliases,
      workflows: webhook.workflows ?? [],
      headers: Object.fromEntries(
        Object.entries(webhook.headers).map(([name, value]) => [
          name,
          envReference(value) ? value : MASKED,
        ]),
      ),
      payload: webhook.payload === 'crombolo' ? 'crombolo' : 'minimal',
    }
  }

  /** The webhook the request asks for, over `was`, or why it is refused. */
  const asked = async (
    request: Request,
    was?: WebhookDefinition,
  ): Promise<WebhookDefinition | Response> => {
    const body = (await request.json().catch(() => undefined)) as
      | Record<string, unknown>
      | undefined
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return refuse(400, 'bad-query', 'Give the webhook.')
    const text = (name: string, before: string | null): string | null =>
      body[name] === undefined
        ? before
        : typeof body[name] === 'string'
          ? (body[name] as string) || null
          : null
    const contentTypeKeys: string[] = []
    const unknown: string[] = []
    const typesAsked = strings(body.contentTypes)
    if (typesAsked)
      for (const alias of typesAsked) {
        const found = (await types().byAlias(alias)) ?? (await types().byKey(alias))
        if (found) contentTypeKeys.push(found.key.toLowerCase())
        else unknown.push(`There is no content type "${alias}".`)
      }
    if (unknown.length > 0) return refuse(400, 'bad-query', 'The webhook is not valid.', unknown)
    const headers: Record<string, string> = {}
    if (body.headers && typeof body.headers === 'object' && !Array.isArray(body.headers))
      for (const [name, value] of Object.entries(body.headers as Record<string, unknown>))
        if (typeof value === 'string') headers[name] = value
    const payload = body.payload === undefined ? was?.payload : body.payload
    if (payload !== undefined && payload !== 'minimal' && payload !== 'crombolo')
      return refuse(400, 'bad-query', 'The payload is minimal or crombolo.')
    const workflows = strings(body.workflows) ?? was?.workflows ?? []
    return {
      key: was?.key ?? crypto.randomUUID(),
      name: text('name', was?.name ?? null),
      description: text('description', was?.description ?? null),
      url: typeof body.url === 'string' ? body.url : (was?.url ?? ''),
      enabled: typeof body.enabled === 'boolean' ? body.enabled : (was?.enabled ?? true),
      events: strings(body.events) ?? was?.events ?? [],
      contentTypeKeys: typesAsked ? contentTypeKeys : (was?.contentTypeKeys ?? []),
      workflows,
      headers: body.headers === undefined ? (was?.headers ?? {}) : headers,
      ...(payload === 'crombolo' ? { payload } : { payload: 'minimal' as const }),
    }
  }

  const audit = ({ request, principal }: Call, action: string, webhook: WebhookDefinition) =>
    recordAudit(db, {
      category: 'settings',
      action,
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'Webhook',
      entityKey: webhook.key,
      entityName: webhook.name ?? webhook.url,
      ...options.clientAddress(request),
    })

  const answer = async (
    call: Call,
    action: string,
    result: WebhookWriteResult,
    webhook: WebhookDefinition,
    status = 200,
  ): Promise<Response> => {
    if (!result.ok)
      return refuse(
        result.status,
        result.status === 404 ? 'not-found' : result.status === 409 ? 'conflict' : 'refused',
        result.reason,
        result.problems,
      )
    await audit(call, action, webhook)
    const saved = await webhooks.get(result.key)
    return Response.json(saved ? await shown(saved) : { key: result.key }, {
      status,
      headers: NO_STORE,
    })
  }

  const gone = () => refuse(404, 'not-found', 'The webhook could not be found.')

  const routes = routeTable<Call>([
    read('', async () =>
      Response.json(
        { items: await Promise.all((await webhooks.list()).map(shown)) },
        { headers: NO_STORE },
      ),
    ),
    read(':key', async (_call, { key }) => {
      const webhook = await webhooks.get(key ?? '')
      return webhook ? Response.json(await shown(webhook), { headers: NO_STORE }) : gone()
    }),
    write('POST', '', 'allowed', async (call) => {
      const webhook = await asked(call.request)
      if (webhook instanceof Response) return webhook
      return answer(call, 'Create', await webhooks.create(webhook), webhook, 201)
    }),
    write('PUT', ':key', 'allowed', async (call, { key }) => {
      const was = await webhooks.get(key ?? '')
      if (!was) return gone()
      const webhook = await asked(call.request, was)
      if (webhook instanceof Response) return webhook
      return answer(call, 'Save', await webhooks.update(was.key, webhook), webhook)
    }),
    write('DELETE', ':key', 'allowed', async (call, { key }) => {
      const was = await webhooks.get(key ?? '')
      if (!was) return gone()
      const result = await webhooks.remove(was.key)
      if (!result.ok) return refuse(result.status, 'refused', result.reason)
      await audit(call, 'Delete', was)
      return new Response(null, { status: 204 })
    }),
  ])

  return {
    async handle(request, rest, principal) {
      if (!hasSection(principal, 'settings'))
        return refuse(403, 'forbidden', 'You may not see or change webhooks here')
      return (
        (await routes.handle(request, rest, { request, principal })) ??
        refuse(404, 'not-found', 'Nothing here')
      )
    },
  }
}
