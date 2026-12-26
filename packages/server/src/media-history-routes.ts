/**
 * Story 846: the answers behind a media item's history, for the back office's History tab and
 * the remote protocol, each under its own addresses: the history, a comparison, what restoring
 * a version does and restoring it, and one earlier version deleted for good.
 */
import type { MediaActor, MediaOperations, Refusal } from '@crombolo/content'
import type { Db, NodeRow } from '@crombolo/data'
import type { MediaFileStore } from './media-files.ts'
import { compareMedia, mediaHistory } from './media-history.ts'
import type { Params } from './route-table.ts'

export interface MediaHistoryAnswerOptions {
  db: Db
  media: MediaOperations
  files(): Promise<MediaFileStore>
  problem(status: number, body: { code: string; title: string }): Response
  /** The workspace the request works in, by its id; undefined for Main. */
  workspace?(): number | undefined
}

const CODES: Partial<Record<Refusal['kind'], string>> = {
  notFound: 'not-found',
  forbidden: 'forbidden',
  needsApproval: 'needs-approval',
  invalid: 'bad-request',
  conflict: 'conflict',
}

type Answer = (
  call: { request: Request; url: URL },
  actor: MediaActor,
  node: NodeRow,
  params: Params,
) => Promise<Response>

export function createMediaHistoryAnswers(options: MediaHistoryAnswerOptions) {
  const { db, media, problem } = options
  const refused = (refusal: Refusal) =>
    problem(refusal.kind === 'needsApproval' ? 409 : refusal.status || 400, {
      code: CODES[refusal.kind] ?? 'refused',
      title: refusal.reason,
    })
  const notAllowed = () => new Response(null, { status: 405 })
  const noVersion = () => problem(404, { code: 'not-found', title: 'There is no such version' })
  const isVersion = (id: string | undefined): id is string => /^\d+$/.test(id ?? '')
  const scopeOf = (cultures: readonly unknown[]) =>
    cultures.length > 0 ? { cultures: cultures.map(String) } : {}

  const history: Answer = async ({ request, url }, actor, node) => {
    if (request.method !== 'GET') return notAllowed()
    const asked = url.searchParams
    const found = await mediaHistory(db, await options.files(), node.key, {
      workspace: options.workspace?.(),
      show: asked.get('show') ?? 'all',
      skip: Math.max(0, Number(asked.get('skip')) || 0),
      ...(asked.has('take')
        ? { take: Math.min(500, Math.max(1, Number(asked.get('take')) || 50)) }
        : {}),
    })
    return found
      ? Response.json({ ...found, may: await media.may(actor, node.key) })
      : problem(404, { code: 'not-found', title: 'There is no such media item' })
  }

  const compare: Answer = async ({ request, url }, _actor, node) => {
    if (request.method !== 'GET') return notAllowed()
    const from = url.searchParams.get('from') ?? ''
    const to = url.searchParams.get('to') ?? undefined
    if (!/^(\d+|none)$/.test(from) || (to !== undefined && !isVersion(to)))
      return problem(400, { code: 'bad-query', title: 'from and to are versions, by number' })
    const compared = await compareMedia(
      db,
      await options.files(),
      node.key,
      from === 'none' ? undefined : from,
      to,
      url.searchParams.get('show') ?? 'all',
      options.workspace?.(),
    )
    return compared ? Response.json(compared) : noVersion()
  }

  /** `GET`: the files that would go with it; `DELETE`: it deleted for good. */
  const version: Answer = async ({ request }, actor, node, { id }) => {
    if (!isVersion(id)) return noVersion()
    if (request.method === 'GET') {
      const files = await media.versionFiles(node.key, id)
      return files ? Response.json({ version: id, files }) : noVersion()
    }
    if (request.method !== 'DELETE') return notAllowed()
    const done = await media.deleteVersion(actor, node.key, id)
    return done.ok ? Response.json({ version: id, removed: done.removed }) : refused(done)
  }

  const plan: Answer = async ({ request, url }, actor, node, { id }) => {
    if (!isVersion(id)) return noVersion()
    if (request.method !== 'GET') return notAllowed()
    const planned = await media.rollbackPlan(
      actor,
      node.key,
      id,
      scopeOf(url.searchParams.getAll('culture')),
    )
    return planned.ok ? Response.json(planned.plan) : refused(planned)
  }

  const rollback: Answer = async ({ request }, actor, node, { id }) => {
    if (!isVersion(id)) return noVersion()
    if (request.method !== 'POST') return notAllowed()
    const body = (await request.json().catch(() => ({}))) as { cultures?: unknown } | null
    const cultures = body?.cultures ?? []
    if (!Array.isArray(cultures) || cultures.some((c) => typeof c !== 'string'))
      return problem(400, { code: 'bad-request', title: 'cultures is a list of language codes' })
    const done = await media.rollback(actor, node.key, id, scopeOf(cultures))
    return done.ok ? Response.json({ version: id, ...done.plan }) : refused(done)
  }

  return { history, compare, version, plan, rollback }
}
