/**
 * Story 549: the site's own tables, read in Data on each side. This side's
 * `<backoffice>/crombolo/api/data/…` (personal details hidden, story 855), the live site's
 * `site-tables` routes (hidden columns, count-only tables, the sensitive header honoured only
 * for an account that may, the audit of what was shown), and two sites: the working copy's
 * `live/data/…` passing them through as the person, GET only.
 *
 * The live site in the two-site tests runs on SQLite whatever the suite's dialect, as in
 * received-files.test.ts: two sites cannot share the suite's one Postgres database.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { AuditLog, defineSiteTables, UserGroupRepository } from '@crombolo/data'
import {
  type CromboloConfig,
  closeTables,
  databaseFor,
  openTables,
  REMOTE_API_PATH,
  REMOTE_DISCOVERY_PATH,
  tablesChainsFor,
} from '@crombolo/server'
import { PERSONAL_SHOWN, SITE_TABLES } from '../packages/server/src/site-tables.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const CLIENT = { id: 'crombolo-back-office-549', secret: 'a-working-copy-secret-549' }
const DATA = `${BACKOFFICE}/crombolo/api/data/tables`
const LIVE = `${BACKOFFICE}/crombolo/api/live/data/tables`

const tables = defineSiteTables([
  {
    name: 'shop',
    release: '1.0.0',
    up: (s) => [
      s.createTable('orders', {
        id: s.integer().primaryKey(),
        email: s.text(),
        name: s.text(),
        total: s.integer(),
        placed_at: s.timestamp(),
      }),
      s.createTable('species', { id: s.integer().primaryKey(), name: s.text() }),
      s.createTable('secrets', { id: s.integer().primaryKey(), word: s.text() }),
    ],
  },
])

const RULES = { orders: { email: 'email', name: 'scrub' }, species: 'keep' } as const

const REMOTE = {
  enabled: true,
  environment: 'live',
  protected: false,
  approvals: false,
  maxUploadBytes: 16 * 1024 ** 2,
  access: 'content',
} as const

const open: Harness[] = []
const served: Array<ReturnType<typeof Bun.serve>> = []
const dirs: string[] = []
afterEach(async () => {
  while (served.length > 0) served.pop()?.stop(true)
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}, 30_000)

type Column = { name: string; type: string; primaryKey: boolean; hidden?: true }
type Listed = {
  owners: Array<{
    id: string
    name: string
    tables: Array<{
      name: string
      madeHere: boolean
      shows: 'rows' | 'count'
      total: number | null
      columns: Column[]
    }>
  }>
}
type Rows = {
  total: number
  shows: 'rows' | 'count'
  columns: Column[]
  sort?: { column: string; dir: string }
  items: Array<Record<string, unknown>>
}

const ORDERS = [
  { id: 1, email: 'ana@example.com', name: 'Ana', total: 30, at: '2026-12-01T10:00:00Z' },
  { id: 2, email: 'BEN@example.com', name: 'Ben', total: 12, at: '2026-12-03T10:00:00Z' },
  { id: 3, email: 'cy@example.org', name: 'Cy', total: 12, at: '2026-12-02T10:00:00Z' },
]

async function site(config: Partial<CromboloConfig> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'site-tables-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      database: { tables, anonymise: RULES },
      ...config,
    },
  })
  open.push(h)
  /** The site's rows, written as its own code would. */
  const seed = async () => {
    const chains = tablesChainsFor(h.server.config)
    await openTables(h.server.db, h.server.config, chains, { provision: false })
    try {
      // biome-ignore lint/suspicious/noExplicitAny: the site's tables, known at run time
      const db = databaseFor(chains[0] as never) as any
      for (const order of ORDERS)
        await db
          .insertInto('orders')
          .values({ ...order, at: undefined, placed_at: new Date(order.at) })
          .execute()
      await db.insertInto('species').values({ id: 1, name: 'Wren' }).execute()
      await db.insertInto('secrets').values({ id: 1, word: 'swordfish' }).execute()
    } finally {
      await closeTables(chains)
    }
  }
  const remote = (by: Harness, path: string, headers: Record<string, string> = {}) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/live/${path}`, {
        headers: { cookie: by.cookie(), ...headers },
      }),
    )
  return { h, seed, remote }
}

/** Gives a built-in group the Data grant, and (where asked) its hidden columns. */
async function grantData(h: Harness, alias: string, sensitive = false) {
  const groups = new UserGroupRepository(h.server.db)
  const group = await groups.byAlias(alias)
  if (!group) throw new Error(`no ${alias} group`)
  await groups.save({
    ...group,
    sections: [...new Set([...group.sections, 'tables'])],
    permissions: sensitive
      ? [...new Set([...group.permissions, 'Crombolo.Tables.Personal'])]
      : group.permissions,
  })
}

/** A client in a group of its own, holding these sections and verbs. */
async function asGroup(h: Harness, alias: string, sections: string[], permissions: string[]) {
  const created = await h.post(`${V1}/user-group`, {
    name: alias,
    alias,
    sections,
    languages: [],
    hasAccessToAllLanguages: true,
    documentRootAccess: true,
    documentStartNode: null,
    mediaRootAccess: true,
    mediaStartNode: null,
    elementRootAccess: false,
    elementStartNode: null,
    fallbackPermissions: permissions,
    permissions: [],
  })
  if (created.status !== 201) throw new Error(`group ${created.status}: ${await created.text()}`)
  const signed = await signInAsGroup(h, alias, `${alias}@example.com`)
  open.push(signed)
  return signed
}

const names = (rows: Rows) => rows.items.map((row) => row.name)

const shownAudit = (h: Harness) =>
  new AuditLog(h.server.db).query({ action: PERSONAL_SHOWN }, { skip: 0, take: 10 })

describe(`this side's Data (${dialectUnderTest}, story 549)`, () => {
  test('needs the Data grant, which nobody holds to begin with', async () => {
    const s = await site()
    expect((await s.h.call(DATA)).status).toBe(403)
    expect((await s.h.call(`${DATA}/site/orders/rows`)).status).toBe(403)
    const reader = await asGroup(s.h, 'dataReader', ['Crombolo.Section.Tables'], [])
    expect((await reader.call(DATA)).status).toBe(200)
    // Read only: nothing else is answered.
    expect((await reader.call(`${DATA}/site/orders/rows`, { method: 'DELETE' })).status).not.toBe(
      200,
    )
  }, 60_000)

  test('lists the tables with their counts, and hides the columns the rules name', async () => {
    const s = await site()
    await s.seed()
    const reader = await asGroup(s.h, 'dataReader', ['Crombolo.Section.Tables'], [])
    const listed = await reader.json<Listed>(DATA)
    expect(listed.owners.map((owner) => owner.id)).toEqual(['site'])
    const [owner] = listed.owners
    expect(
      owner?.tables.map((t) => [t.name, t.madeHere, t.shows, t.total, t.columns.length]),
    ).toEqual([
      ['orders', false, 'rows', 3, 5],
      ['species', false, 'rows', 1, 2],
      ['secrets', false, 'rows', 1, 2],
    ])
    expect(owner?.tables.map((t) => t.columns.filter((c) => c.hidden).map((c) => c.name))).toEqual([
      ['email', 'name'],
      [],
      [],
    ])

    // Newest first by when an order was placed; what is hidden is nowhere in the answer.
    const answered = await reader.call(`${DATA}/site/orders/rows`)
    const sent = await answered.text()
    for (const order of ORDERS) {
      expect(sent).not.toContain(order.email)
      expect(sent).not.toContain(`"${order.name}"`)
    }
    const rows = JSON.parse(sent) as Rows
    expect(rows.total).toBe(3)
    expect(rows.sort).toEqual({ column: 'placed_at', dir: 'desc' })
    expect(rows.items.map((row) => row.id)).toEqual([2, 3, 1])
    expect(rows.items[0]).toEqual({
      id: 2,
      email: { hidden: true },
      name: { hidden: true },
      total: 12,
      placed_at: '2026-12-03T10:00:00.000Z',
    })
    // A table with no rule, and a kept one, are read whole on this side.
    const secrets = await reader.json<Rows>(`${DATA}/site/secrets/rows`)
    expect(secrets.items).toEqual([{ id: 1, word: 'swordfish' }])
    const species = await reader.json<Rows>(`${DATA}/site/species/rows`)
    expect(species.items).toEqual([{ id: 1, name: 'Wren' }])
    expect((await shownAudit(s.h)).total).toBe(0)
  }, 60_000)

  test('sorts and filters by nothing it hides, saying no more than of a column not there', async () => {
    const s = await site()
    await s.seed()
    const reader = await asGroup(s.h, 'dataReader', ['Crombolo.Section.Tables'], [])
    for (const query of [
      'sort=email',
      'sort=name&dir=desc',
      'filter=email&value=ana',
      'filter=email&value=nobody',
      'filter=name&value=Ben&sort=id',
    ]) {
      const refused = await reader.call(`${DATA}/site/orders/rows?${query}`)
      expect([query, refused.status]).toEqual([query, 400])
      expect(await refused.json()).not.toHaveProperty('total')
    }
  }, 60_000)

  test('orders by no hidden key, so where a row falls does not tell it', async () => {
    const s = await site({
      database: { tables, anonymise: { orders: { ...RULES.orders, id: 'scrub' } } },
    })
    await s.seed()
    const reader = await asGroup(s.h, 'dataReader', ['Crombolo.Section.Tables'], [])
    const rows = await reader.json<Rows>(`${DATA}/site/orders/rows?sort=total`)
    expect(rows.items[0]?.id).toEqual({ hidden: true })
    // Two totals of 12: by when each was placed, not by the key.
    expect(rows.items.map((row) => row.placed_at)).toEqual([
      '2026-12-03T10:00:00.000Z',
      '2026-12-02T10:00:00.000Z',
      '2026-12-01T10:00:00.000Z',
    ])
  }, 60_000)

  test('shows them to who may see them, and says so in the audit log', async () => {
    const s = await site()
    await s.seed()
    const personal = await asGroup(
      s.h,
      'dataPersonal',
      ['Crombolo.Section.Tables'],
      ['Crombolo.Tables.Personal'],
    )
    const shown = await personal.json<Rows>(`${DATA}/site/orders/rows?filter=email&value=ben`)
    expect(shown.items.map((row) => row.email)).toEqual(['BEN@example.com'])
    const [entry] = (await shownAudit(s.h)).items
    expect(entry).toMatchObject({
      entityType: 'Table',
      entityName: 'site.orders',
      userName: 'dataPersonal@example.com',
      detail: 'dataPersonal@example.com saw email, name of orders (1 row)',
    })
    // A table that hides nothing, a list and a page of no rows are not recorded.
    await personal.json(DATA)
    await personal.json(`${DATA}/site/species/rows`)
    await personal.json(`${DATA}/site/secrets/rows`)
    await personal.json(`${DATA}/site/orders/rows?skip=50`)
    expect((await shownAudit(s.h)).total).toBe(1)

    // The Sensitive data group, and an administrator, as before.
    await grantData(s.h, 'sensitiveData')
    const trusted = await signInAsGroup(s.h, 'sensitiveData', 'trusted-855@example.com')
    open.push(trusted)
    await grantData(s.h, 'admin')
    for (const who of [trusted, s.h]) {
      const rows = await who.json<Rows>(`${DATA}/site/orders/rows?sort=email`)
      expect(rows.items.some((row) => row.email === 'ana@example.com')).toBe(true)
      expect(rows.columns.some((column) => column.hidden)).toBe(false)
    }
    expect((await shownAudit(s.h)).total).toBe(3)
  }, 60_000)

  test('pages, sorts by one column and filters on one, checking each against the table', async () => {
    const s = await site()
    await s.seed()
    await grantData(s.h, 'admin')
    const read = (query: string) => s.h.json<Rows>(`${DATA}/site/orders/rows?${query}`)

    const page = await read('take=2&skip=1')
    expect([page.total, names(page)]).toEqual([3, ['Cy', 'Ana']])
    expect(names(await read('sort=name&dir=desc'))).toEqual(['Cy', 'Ben', 'Ana'])
    // Ties fall back to the primary key, newest first.
    expect(names(await read('sort=total'))).toEqual(['Cy', 'Ben', 'Ana'])
    const contains = await read('filter=email&value=EXAMPLE.COM')
    expect([contains.total, names(contains)]).toEqual([2, ['Ben', 'Ana']])
    expect(names(await read('filter=email&value=%25'))).toEqual([])
    expect(names(await read('filter=total&value=12&sort=id'))).toEqual(['Ben', 'Cy'])

    for (const query of [
      'sort=nothing',
      'sort=name%3B%20drop%20table%20orders',
      'sort=name&dir=sideways',
      'filter=total&value=twelve',
      'filter=placed_at&value=2026',
      'filter=email)%20or%20(1%3D1&value=x',
    ]) {
      const refused = await s.h.call(`${DATA}/site/orders/rows?${query}`)
      expect([query, refused.status]).toEqual([query, 400])
    }
    expect((await read('')).total).toBe(3)
    expect((await s.h.call(`${DATA}/site/nothing/rows`)).status).toBe(404)
    expect((await s.h.call(`${DATA}/other/orders/rows`)).status).toBe(404)
  }, 60_000)
})

describe(`the live site's site-tables routes (${dialectUnderTest}, story 549)`, () => {
  test('are offered by capability, and need the Data grant', async () => {
    const s = await site({ remote: REMOTE })
    const discovery = (await (
      await s.h.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain(SITE_TABLES)
    expect((await s.remote(s.h, 'tables')).status).toBe(403)
    await grantData(s.h, 'admin')
    expect((await s.remote(s.h, 'tables')).status).toBe(200)
  }, 60_000)

  test('hide the columns the rules name, count a table with no rule, and keep a kept one', async () => {
    const s = await site({ remote: REMOTE })
    await s.seed()
    const reader = await asGroup(s.h, 'dataReader', ['Crombolo.Section.Tables'], [])
    const listed = (await (await s.remote(reader, 'tables')).json()) as Listed
    const byName = new Map(listed.owners[0]?.tables.map((t) => [t.name, t]))
    expect(byName.get('orders')?.shows).toBe('rows')
    expect(
      byName
        .get('orders')
        ?.columns.filter((c) => c.hidden)
        .map((c) => c.name),
    ).toEqual(['email', 'name'])
    expect(byName.get('species')?.columns.some((c) => c.hidden)).toBe(false)
    expect([byName.get('secrets')?.shows, byName.get('secrets')?.total]).toEqual(['count', 1])

    const rows = (await (await s.remote(reader, 'tables/site/orders/rows')).json()) as Rows
    expect(rows.items[0]).toEqual({
      id: 2,
      email: { hidden: true },
      name: { hidden: true },
      total: 12,
      placed_at: '2026-12-03T10:00:00.000Z',
    })
    const secrets = (await (await s.remote(reader, 'tables/site/secrets/rows')).json()) as Rows
    expect(secrets).toMatchObject({ total: 1, shows: 'count', items: [] })
    const kept = (await (await s.remote(reader, 'tables/site/species/rows')).json()) as Rows
    expect(kept.items).toEqual([{ id: 1, name: 'Wren' }])

    // A hidden column cannot be sorted or filtered by, which would tell what it holds.
    expect((await s.remote(reader, 'tables/site/orders/rows?sort=email')).status).toBe(400)
    expect((await s.remote(reader, 'tables/site/orders/rows?filter=email&value=ana')).status).toBe(
      400,
    )

    // Asking to see them is not enough without the right here.
    const asking = (await (
      await s.remote(reader, 'tables/site/orders/rows', { 'Crombolo-Sensitive': 'true' })
    ).json()) as Rows
    expect(asking.items[0]?.email).toEqual({ hidden: true })
  }, 60_000)

  test('show them to an account that may and asks, and audit it naming the person', async () => {
    const s = await site({ remote: REMOTE })
    await s.seed()
    const sensitive = await asGroup(
      s.h,
      'dataSensitive',
      ['Crombolo.Section.Tables'],
      ['Crombolo.Tables.Personal'],
    )
    const audit = () =>
      new AuditLog(s.h.server.db).query({ action: PERSONAL_SHOWN }, { skip: 0, take: 10 })

    const plain = (await (await s.remote(sensitive, 'tables/site/orders/rows')).json()) as Rows
    expect(plain.items[0]?.email).toEqual({ hidden: true })
    expect((await audit()).total).toBe(0)

    const shown = (await (
      await s.remote(sensitive, 'tables/site/orders/rows?site=Staging&take=2', {
        'Crombolo-Sensitive': 'true',
      })
    ).json()) as Rows
    expect(shown.items.map((row) => row.email)).toEqual(['BEN@example.com', 'cy@example.org'])
    const [entry] = (await audit()).items
    expect(entry).toMatchObject({
      entityType: 'Table',
      entityName: 'site.orders',
      userName: 'dataSensitive@example.com',
    })
    expect(entry?.detail).toBe(
      'dataSensitive@example.com on Staging saw email, name of orders (2 rows)',
    )
    // A kept table hides nothing, so nothing is audited.
    await s.remote(sensitive, 'tables/site/species/rows', { 'Crombolo-Sensitive': 'true' })
    expect((await audit()).total).toBe(1)
  }, 60_000)
})

/** The live site and its working copy, the copy calling it through a front it can age. */
async function sites() {
  const live = await site({
    dialect: 'sqlite',
    sqliteFile: ':memory:',
    apiClient: CLIENT,
    forms: { actorsFrom: [CLIENT.id] },
    remote: REMOTE,
  })
  await live.seed()
  const front = {
    older: false,
    asked: [] as Array<{
      method: string
      path: string
      acting: string | null
      sensitive: string | null
    }>,
  }
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: async (request) => {
      const url = new URL(request.url)
      front.asked.push({
        method: request.method,
        path: `${url.pathname}${url.search}`,
        acting: request.headers.get('crombolo-acting-for'),
        sensitive: request.headers.get('crombolo-sensitive'),
      })
      const answer = await live.h.server.fetch(request)
      if (!front.older || url.pathname !== REMOTE_DISCOVERY_PATH) return answer
      const found = (await answer.json()) as { capabilities: string[] }
      found.capabilities = found.capabilities.filter((name) => name !== SITE_TABLES)
      return Response.json(found)
    },
  })
  served.push(server)
  const copy = await site({
    siteName: 'Staging',
    liveSite: { address: `http://127.0.0.1:${server.port}`, client: CLIENT },
  })
  return { live, copy, front }
}

describe(`two sites: the live site's tables on its working copy (${dialectUnderTest}, story 549)`, () => {
  test('read as the person, hidden columns shown only where they may see them here and there', async () => {
    const { live, copy, front } = await sites()
    // The live site's account holds Data there; its working copy asks for nothing else.
    await grantData(live.h, 'admin')

    const reader = await asGroup(copy.h, 'dataReader', ['Crombolo.Section.Tables'], [])
    const listed = await reader.json<Listed>(LIVE)
    expect(listed.owners[0]?.tables.map((t) => [t.name, t.shows, t.total])).toEqual([
      ['orders', 'rows', 3],
      ['species', 'rows', 1],
      ['secrets', 'count', 1],
    ])
    const hidden = await reader.json<Rows>(`${LIVE}/site/orders/rows?take=1`)
    expect(hidden.items).toEqual([
      {
        id: 2,
        email: { hidden: true },
        name: { hidden: true },
        total: 12,
        placed_at: '2026-12-03T10:00:00.000Z',
      },
    ])
    expect((await reader.call(`${LIVE}/site/orders/rows?sort=email`)).status).toBe(400)
    // This side's rows are its own: the live side reads none of them.
    expect((await reader.json<Rows>(`${DATA}/site/orders/rows`)).total).toBe(0)

    const sensitive = await asGroup(
      copy.h,
      'dataSensitive',
      ['Crombolo.Section.Tables'],
      ['Crombolo.Tables.Personal'],
    )
    const shown = await sensitive.json<Rows>(`${LIVE}/site/orders/rows?filter=email&value=ben`)
    expect(shown.items.map((row) => row.email)).toEqual(['BEN@example.com'])
    const [entry] = (
      await new AuditLog(live.h.server.db).query({ action: PERSONAL_SHOWN }, { skip: 0, take: 10 })
    ).items
    // The live site's audit adds who acted through its account, as it does for any call.
    expect(entry?.detail).toStartWith(
      'dataSensitive@example.com on Staging saw email, name of orders (1 row)',
    )

    const writer = await signInAsGroup(copy.h, 'writer', 'writer-549@example.com')
    open.push(writer)
    expect((await writer.call(LIVE)).status).toBe(403)

    // Every call named the person, said whether they may see hidden columns, and only read.
    const calls = front.asked.filter((call) => call.path.includes('/tables'))
    expect(calls.length).toBeGreaterThan(0)
    expect(calls.every((call) => call.method === 'GET' && call.acting !== null)).toBe(true)
    expect(calls.filter((call) => call.sensitive === 'true').length).toBe(1)
  }, 120_000)

  test('a live site on an older release needs a newer one, and one whose account lacks Data refuses', async () => {
    const { copy, front } = await sites()
    await grantData(copy.h, 'admin')
    front.older = true
    const older = await copy.h.call(LIVE)
    expect(older.status).toBe(409)
    expect(((await older.json()) as { code: string }).code).toBe('needs-newer-release')
    front.older = false
    expect((await copy.h.call(LIVE)).status).toBe(403)
  }, 120_000)
})
