/**
 * Story 549: Custom tables' reads. `data/…` lists this site's own tables and its
 * extensions' and reads a table's rows, hiding what the person may not see (story 855) and
 * recording what they were shown; `live/data/…` asks the live site's
 * `site-tables` routes as the person, saying whether they may see personal details here. GET
 * only, under the Custom tables grant on each site; nothing writes a row. docs/backoffice-hosting.md,
 * "The two sides".
 */
import type { Principal } from '@crombolo/api-management/domain'
import type { Db } from '@crombolo/data'
import { liveFailure } from './live-published.ts'
import type { LiveSiteReach } from './live-site.ts'
import { actingForPrincipal, type ClientWords } from './members-remote.ts'
import { type Params, read, routeTable } from './route-table.ts'
import {
  dataAccess,
  listTables,
  problemCode,
  recordShown,
  rowsBody,
  SENSITIVE_HEADER,
  SITE_TABLES,
  type TablesSource,
  tableRows,
} from './site-tables.ts'

const NO_STORE = { 'cache-control': 'no-store' }
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE })

const WORDS: ClientWords = {
  what: 'tables',
  setting: 'liveSite.client',
  notAnswering: (source) => `${source} isn't answering.`,
}

/** What a rows read passes on to the live site. */
const ROW_PARAMS = ['skip', 'take', 'sort', 'dir', 'filter', 'value'] as const

export interface DataApiOptions {
  db: Db
  source: TablesSource
  /** The live site, where one is named. */
  reach?: Pick<LiveSiteReach, 'client' | 'site'>
  /** This site's own name, which the live site's audit gives. */
  siteName: string
}

type Call = { request: Request; url: URL; principal: Principal }

export function createDataApi(options: DataApiOptions) {
  const { db, source, reach } = options
  const forbidden = () => json({ code: 'forbidden', title: 'You may not see custom tables' }, 403)
  const here = (principal: Principal) => ({
    live: false,
    sensitive: dataAccess(principal).sensitive,
  })

  async function list({ principal }: Call) {
    if (!dataAccess(principal).read) return forbidden()
    return json({ owners: await listTables(source, here(principal)) })
  }

  async function rows({ url, principal }: Call, { owner, table }: Params) {
    if (!dataAccess(principal).read) return forbidden()
    const answer = await tableRows(
      source,
      owner ?? '',
      table ?? '',
      url.searchParams,
      here(principal),
    )
    if (!answer.ok)
      return json({ code: problemCode(answer.status), title: answer.title }, answer.status)
    if (answer.revealed.length > 0)
      await recordShown(db, principal, {
        owner: owner ?? '',
        table: table ?? '',
        columns: answer.revealed,
        rows: answer.items.length,
      })
    return json(rowsBody(answer))
  }

  const live = reach?.site.names.live ?? 'The live site'
  const newerRelease = `${live} needs a newer release to show its tables here`

  /** One read of the live site, as the person, its refusal in this side's shape. */
  async function ask(principal: Principal, path: string, query: Record<string, string>) {
    if (!reach) return json({ code: 'not-found', title: 'There is no live site' }, 404)
    const response = await reach.client.speaking(WORDS).remote(SITE_TABLES, 'GET', path, {
      query: { ...query, site: options.siteName },
      actingFor: actingForPrincipal(principal),
      ...(dataAccess(principal).sensitive ? { headers: { [SENSITIVE_HEADER]: 'true' } } : {}),
    })
    const body = (await response.json().catch(() => undefined)) as
      | Record<string, unknown>
      | undefined
    if (response.ok && body) return json(body)
    const title = typeof body?.title === 'string' ? body.title : `${live} refused that`
    if (response.status === 404) return json({ code: 'not-found', title }, 404)
    if (response.status === 400) return json({ code: 'invalid', title }, 400)
    if (response.status === 409) return json({ code: 'not-ready', title }, 409)
    if (response.status === 403) return json({ code: 'refused', title }, 403)
    return json({ code: 'refused', title }, 502)
  }

  const guarded =
    (answer: (call: Call, params: Params) => Promise<Response>) =>
    async (call: Call, params: Params) => {
      if (!dataAccess(call.principal).read) return forbidden()
      try {
        return await answer(call, params)
      } catch (error) {
        const failed = liveFailure(error, newerRelease)
        if (failed) return failed
        throw error
      }
    }

  const liveList = guarded(({ principal }) => ask(principal, 'tables', {}))

  const liveRows = guarded(({ url, principal }, { owner, table }) => {
    const query: Record<string, string> = {}
    for (const name of ROW_PARAMS) {
      const value = url.searchParams.get(name)
      if (value !== null) query[name] = value
    }
    return ask(
      principal,
      `tables/${encodeURIComponent(owner ?? '')}/${encodeURIComponent(table ?? '')}/rows`,
      query,
    )
  })

  const routes = routeTable<Call>([
    read('data/tables', list),
    read('data/tables/:owner/:table/rows', rows),
    read('live/data/tables', liveList),
    read('live/data/tables/:owner/:table/rows', liveRows),
  ])

  return {
    routes,
    /** Answers `rest`, the path below the plugin's API, for a signed-in person. */
    async handle(request: Request, url: URL, principal: Principal, rest: string) {
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return new Response(null, { status: 405, headers: { allow: 'GET' } })
      return (
        (await routes.handle(request, rest, { request, url, principal })) ??
        json({ code: 'not-found', title: 'There is nothing here' }, 404)
      )
    },
  }
}
