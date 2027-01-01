/**
 * The audit log's ports: where the router writes, what an item's Info tab reads,
 * and the Settings dashboard's endpoint. docs/audit-log.md.
 */
import type { AuditHistoryPort, AuditSink } from '@crombolo/api-management/domain'
import {
  AUDIT_CATEGORIES,
  type AuditCategory,
  type AuditCursor,
  type AuditEntryInput,
  type AuditFilter,
  AuditLog,
  auditRecord,
  type Db,
} from '@crombolo/data'
import { callingExtensionName } from '../bundle-api.ts'
import { logger } from '../logging.ts'
import { currentWorkspace } from '../workspaces.ts'
import type { ItemNames } from './audit-names.ts'

const log = logger('Audit')

/** The oldest moment the log still keeps, or undefined when it keeps everything. */
export function auditRetainedSince(retentionDays: number, now = new Date()): Date | undefined {
  return retentionDays > 0 ? new Date(now.getTime() - retentionDays * 86_400_000) : undefined
}

/**
 * Writes an entry without ever failing what it records: the change has already
 * been made by the time it is written, so a failure here is logged, not raised.
 */
export async function recordAudit(
  db: Db,
  entries: AuditEntryInput | readonly AuditEntryInput[],
): Promise<void> {
  try {
    await new AuditLog(db).record(entries)
  } catch (error) {
    log.error('Could not write to the audit log: {error}', { error })
  }
}

/** An entry's detail when an extension did it for a person: "Redirects, for Adam". */
export function attributed(
  extension: string,
  person: string | null | undefined,
  detail: string | null | undefined,
): string {
  const by = `${extension}, for ${person ?? 'someone'}`
  return detail ? `${by}: ${detail}` : by
}

export function createAuditSink(db: Db, names?: ItemNames): AuditSink {
  const audit = new AuditLog(db)
  return {
    async describe(entityType, key) {
      try {
        const entityName = await names?.(entityType, key)
        if (entityName !== undefined) return { entityType, entityKey: key, entityName }
        const here = currentWorkspace()
        return here
          ? await audit.describeIn(here.id, entityType, key)
          : await audit.describe(entityType, key)
      } catch (error) {
        log.warning('Could not name {entityType} {key} for the audit log: {error}', {
          entityType,
          key,
          error,
        })
        return { entityType, entityKey: key, entityName: null }
      }
    },
    record: (entries) => {
      // An extension acting for a person is told apart from them (story 325).
      const extension = callingExtensionName()
      return recordAudit(
        db,
        entries.map((entry) => ({
          ...entry,
          source: 'request' as const,
          ...(extension && !String(entry.userKey ?? '').startsWith('extension:')
            ? { detail: attributed(extension, entry.userName, entry.detail) }
            : {}),
        })),
      )
    },
  }
}

export function createAuditHistory(db: Db, retentionDays: number): AuditHistoryPort {
  const audit = new AuditLog(db)
  let started: Date | undefined
  return {
    async forItem(key, kinds) {
      const { items } = await audit.query({ entityKey: key }, { skip: 0, take: 10_000 })
      return items.filter(({ entityType }) => entityType !== null && kinds.includes(entityType))
    },
    async startedAt() {
      started ??= await audit.startedAt()
      return started
    },
    retainedSince: () => auditRetainedSince(retentionDays),
  }
}

/**
 * A page of the log as the remote protocol asks for it (story 156):
 * `before` or `after`, `limit` (1–500, default 100), and the filters `since`,
 * `until`, `user`, `category`, `action` and `entity`. Answers the reason when
 * the query is not one.
 */
export function readAuditPageQuery(
  search: URLSearchParams,
): { filter: AuditFilter; cursor: AuditCursor } | string {
  const limit = Number(search.get('limit') ?? 100)
  if (!Number.isInteger(limit) || limit < 1 || limit > 500)
    return 'limit must be between 1 and 500.'
  const id = (name: string) => {
    const raw = search.get(name)
    if (raw === null) return undefined
    const value = Number(raw)
    return Number.isInteger(value) && value >= 0 ? value : null
  }
  const before = id('before')
  const after = id('after')
  if (before === null || after === null) return 'before and after must be entry ids.'
  if (before !== undefined && after !== undefined) return 'Give before or after, not both.'
  const category = search.get('category') ?? undefined
  if (category && !AUDIT_CATEGORIES.includes(category as AuditCategory))
    return `There is no category "${category}".`
  const since = dateParam(search.get('since'))
  const until = dateParam(search.get('until'))
  if (since === null || until === null) return 'since and until must be dates.'
  return {
    filter: {
      user: search.get('user') ?? undefined,
      entityKey: search.get('entity') ?? undefined,
      category: category as AuditCategory | undefined,
      action: search.get('action') ?? undefined,
      since,
      until,
    },
    cursor: { before, after, limit },
  }
}

function dateParam(value: string | null): Date | undefined | null {
  if (!value) return undefined
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

const badRequest = (detail: string) =>
  Response.json({ title: 'Invalid request', status: 400, detail }, { status: 400 })

/**
 * The Settings dashboard's reads: `GET /` lists entries, newest first, filtered
 * by user, item, category, action, date and text; `GET /users` names everyone in
 * the log. Nothing here writes, so an entry cannot be changed through it.
 */
export function createAuditHost(db: Db, retentionDays: number) {
  const audit = new AuditLog(db)
  return {
    async handle(request: Request, pathname: string): Promise<Response | undefined> {
      if (pathname !== '' && pathname !== '/' && pathname !== '/users') return undefined
      if (request.method !== 'GET')
        return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET' } })
      if (pathname === '/users') return Response.json({ items: await audit.users() })

      const search = new URL(request.url).searchParams
      const skip = Number(search.get('skip') ?? 0)
      const take = Number(search.get('take') ?? 50)
      if (!Number.isInteger(skip) || skip < 0 || !Number.isInteger(take) || take < 1 || take > 500)
        return badRequest('skip must be 0 or more, and take between 1 and 500.')
      const category = search.get('category') ?? undefined
      if (category && !AUDIT_CATEGORIES.includes(category as AuditCategory))
        return badRequest(`There is no category "${category}".`)
      const since = dateParam(search.get('since'))
      const until = dateParam(search.get('until'))
      if (since === null || until === null) return badRequest('since and until must be dates.')
      const result = await audit.query(
        {
          userKey: search.get('user') ?? undefined,
          entityKey: search.get('item') ?? undefined,
          category: category as AuditCategory | undefined,
          action: search.get('action') ?? undefined,
          since,
          until,
          text: search.get('text') ?? undefined,
        },
        { skip, take },
      )
      return Response.json({
        total: result.total,
        retentionDays,
        items: result.items.map(auditRecord),
      })
    },
  }
}

const VERB: Record<string, string> = {
  POST: 'Create',
  PUT: 'Save',
  PATCH: 'Save',
  DELETE: 'Delete',
}

/** Crombolo's own endpoints that change something, by their first segment. */
const PLUGIN_AREAS: Record<string, { category: AuditCategory; entityType: string }> = {
  'schema-import': { category: 'schema', entityType: 'Schema' },
  git: { category: 'schema', entityType: 'Schema' },
  seo: { category: 'settings', entityType: 'SeoSettings' },
  bundles: { category: 'system', entityType: 'Bundle' },
  forms: { category: 'content', entityType: 'Form' },
  actions: { category: 'schema', entityType: 'PartialViewFolder' },
  middleware: { category: 'schema', entityType: 'PartialView' },
  'media-access': { category: 'media', entityType: 'MediaAccess' },
}

const PLUGIN_ACTIONS: Record<string, string> = {
  'schema-import': 'Import',
  'git/commit': 'Commit',
  'bundles/install': 'Install',
  'bundles/uninstall': 'Uninstall',
}

/** The entry for a write to `<plugin>/api/<subpath>`: the area it is in, and what it did there. */
export function pluginAuditPlan(
  method: string,
  subpath: string,
): Pick<AuditEntryInput, 'category' | 'action' | 'entityType' | 'entityKey' | 'detail'> {
  const [area = '', ...rest] = subpath.split('/')
  const known = PLUGIN_AREAS[area]
  return {
    category: known?.category ?? 'settings',
    entityType: known?.entityType ?? area,
    action: PLUGIN_ACTIONS[subpath] ?? VERB[method] ?? method,
    entityKey: rest.length > 0 ? rest.join('/') : null,
    detail: `${method} ${subpath}`,
  }
}
