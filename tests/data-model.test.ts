/**
 * Story 549: the Data section's pure parts. What a table shows of itself on each side, the
 * sort and filter a read asks for (each column checked against the declared ones, never a
 * hidden one), newest first, who may look; and the back office's addresses, groups and cells.
 */
import { describe, expect, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management'
import { KNOWN_PERMISSIONS, permissionVerb, SECTION_ALIASES } from '@crombolo/core'
import { compileTables, defineSiteTables, type ResolvedTable } from '@crombolo/data'
import {
  rowsQuery as askedQuery,
  cell,
  dataAddress,
  filterable,
  groupTables,
  nextSort,
  pageWords,
  rowsPath,
  rowsWords,
  tableAt,
  tablePath,
} from '../packages/backoffice-host/plugin/data-model.js'
import {
  AREAS,
  OWNED_VERBS,
  TABLES_PERSONAL,
} from '../packages/backoffice-host/plugin/group-editor-words.js'
import { mayOpenLiveSide } from '../packages/server/src/live-site.ts'
import {
  dataAccess,
  madeHereOf,
  newestFirst,
  rowsQuery,
  tableView,
  withHidden,
} from '../packages/server/src/site-tables.ts'

const compiled = compileTables(
  defineSiteTables([
    {
      name: 'shop',
      release: '1.0.0',
      up: (s) => [
        s.createTable('orders', {
          id: s.integer().primaryKey(),
          email: s.text(),
          total: s.integer(),
          price: s.decimal(8, 2),
          paid: s.boolean(),
          member: s.uuid().nullable(),
          detail: s.json().nullable(),
          updated_at: s.timestamp(),
          placed_at: s.timestamp(),
        }),
        s.createTable('species', { id: s.integer().primaryKey(), name: s.text() }),
      ],
    },
  ]),
)
const orders = compiled.schema.tables.get('orders') as ResolvedTable
const species = compiled.schema.tables.get('species') as ResolvedTable
const COLUMNS = [...orders.columns.keys()]

const asked = (query: string, hidden: string[] = []) =>
  rowsQuery(orders, new URLSearchParams(query), new Set(hidden))

const principal = (over: Partial<Principal>): Principal =>
  ({
    id: 'u',
    name: 'Jo',
    isAdmin: false,
    allowedSections: [],
    permissions: [],
    groups: [],
    ...over,
  }) as Principal

describe('what a table shows (549)', () => {
  test('each side hides what the rules name; with no rule, this side shows all and the live site counts', () => {
    const rule = { email: 'email', member: 'member' } as const
    for (const live of [false, true]) {
      const hidden = tableView(rule, COLUMNS, { live, sensitive: false })
      expect(hidden.shows).toBe('rows')
      expect([...hidden.hidden]).toEqual(['email', 'member'])
      expect(hidden.revealed).toEqual([])
      expect(tableView(rule, COLUMNS, { live, sensitive: true })).toEqual({
        shows: 'rows',
        hidden: new Set(),
        revealed: ['email', 'member'],
      })
      expect(tableView('keep', COLUMNS, { live, sensitive: false }).hidden.size).toBe(0)
    }
    expect(tableView(undefined, COLUMNS, { live: true, sensitive: true }).shows).toBe('count')
    expect(tableView(undefined, COLUMNS, { live: false, sensitive: false }).shows).toBe('rows')
  })

  test('a hidden column’s values say so, the rest are as read', () => {
    expect(withHidden({ id: 1, email: 'a@b.c' }, new Set(['email']))).toEqual({
      id: 1,
      email: { hidden: true },
    })
    const row = { id: 1 }
    expect(withHidden(row, new Set())).toBe(row)
  })

  test('a table is made here only where it says so', () => {
    expect(madeHereOf(species)).toBe(false)
    expect(madeHereOf({ ...species, madeHere: true } as ResolvedTable)).toBe(true)
  })
})

describe('a rows read (549)', () => {
  test('newest first: a made-at time, else the first time, else the primary key', () => {
    expect(newestFirst(orders)).toEqual({ column: 'placed_at', dir: 'desc' })
    expect(newestFirst(orders, new Set(['placed_at']))).toEqual({
      column: 'updated_at',
      dir: 'desc',
    })
    expect(newestFirst(species)).toEqual({ column: 'id', dir: 'desc' })
  })

  test('paged 50, 100 at most', () => {
    expect(asked('')).toMatchObject({ skip: 0, take: 50, sort: { column: 'placed_at' } })
    expect(asked('skip=20&take=500')).toMatchObject({ skip: 20, take: 100 })
    expect(asked('skip=-3&take=0')).toMatchObject({ skip: 0, take: 50 })
  })

  test('sorted by a declared column only, up or down', () => {
    expect(asked('sort=total')).toMatchObject({ sort: { column: 'total', dir: 'asc' } })
    expect(asked('sort=total&dir=desc')).toMatchObject({ sort: { column: 'total', dir: 'desc' } })
    expect(asked('dir=asc')).toMatchObject({ sort: { column: 'placed_at', dir: 'asc' } })
    expect(asked('sort=nothing')).toBe('orders has no column nothing to sort by')
    expect(asked('sort=id;drop table orders')).toBeTypeOf('string')
    expect(asked('sort=total&dir=sideways')).toBe('Sort up (asc) or down (desc)')
    expect(asked('sort=email', ['email'])).toBeTypeOf('string')
  })

  test('filtered on one declared column: text contains, others equal, by type', () => {
    expect(asked('filter=email&value=JO')).toMatchObject({
      filter: { column: 'email', match: 'contains', value: 'JO' },
    })
    expect(asked('filter=total&value=12')).toMatchObject({
      filter: { column: 'total', match: 'equals', value: 12 },
    })
    expect(asked('filter=price&value=3.50')).toMatchObject({
      filter: { match: 'equals', value: '3.50' },
    })
    expect(asked('filter=paid&value=true')).toMatchObject({
      filter: { match: 'equals', value: true },
    })
    const key = 'AAAAAAAA-0000-4000-8000-000000000001'
    expect(asked(`filter=member&value=${key}`)).toMatchObject({
      filter: { match: 'equals', value: key.toLowerCase() },
    })
    expect(asked('filter=total&value=twelve')).toBe('Give a whole number')
    expect(asked('filter=paid&value=yes')).toBe('Give true or false')
    expect(asked('filter=member&value=abc')).toBe('Give a whole key')
    expect(asked('filter=detail&value=x')).toBe('That column can’t be filtered')
    expect(asked('filter=placed_at&value=2026')).toBe('That column can’t be filtered')
    expect(asked('filter=nothing&value=x')).toBe('orders has no column nothing to filter by')
    expect(asked('filter=email&value=x', ['email'])).toBeTypeOf('string')
    expect(asked('filter=email&value=')).not.toHaveProperty('filter')
  })
})

describe('who may look (549)', () => {
  test('the Custom tables grant, and personal details by its toggle, the Sensitive data group or being an administrator', () => {
    expect(dataAccess(principal({}))).toEqual({ read: false, sensitive: false })
    expect(dataAccess(principal({ allowedSections: ['Crombolo.Section.Tables'] })).read).toBe(true)
    expect(dataAccess(principal({ permissions: ['Crombolo.Tables.Personal'] })).sensitive).toBe(
      true,
    )
    expect(
      dataAccess(principal({ groups: [{ alias: 'sensitiveData' }] as Principal['groups'] }))
        .sensitive,
    ).toBe(true)
    expect(dataAccess(principal({ isAdmin: true })).sensitive).toBe(true)
  })

  test('a grant of its own, with its toggle beside it in the group editor', () => {
    expect(SECTION_ALIASES.tables).toBe('Crombolo.Section.Tables')
    expect(AREAS.find((area) => area.section === 'Crombolo.Section.Tables')).toMatchObject({
      label: 'Custom tables',
    })
    expect(KNOWN_PERMISSIONS.has(TABLES_PERSONAL)).toBe(true)
    expect(OWNED_VERBS.has(TABLES_PERSONAL)).toBe(true)
    expect(permissionVerb('tables:personal')).toEqual({ ok: true, verb: TABLES_PERSONAL })
  })

  test('Custom tables open the live side', () => {
    expect(mayOpenLiveSide(principal({ allowedSections: ['Crombolo.Section.Tables'] }), [])).toBe(
      true,
    )
    expect(mayOpenLiveSide(principal({}), [])).toBe(false)
  })
})

describe('Custom tables in the back office (549)', () => {
  test('each table’s address on each side, and the table an address opens', () => {
    expect(tablePath('here', 'site', 'orders')).toBe('section/tables/table/site/orders')
    expect(tablePath('live', 'acme.tasks', 'a b')).toBe(
      'live/section/tables/table/acme.tasks/a%20b',
    )
    expect(tableAt('live', 'live/section/tables/table/acme.tasks/a%20b')).toEqual({
      owner: 'acme.tasks',
      table: 'a b',
    })
    expect(tableAt('here', 'section/tables/table/site/orders?x=1')).toEqual({
      owner: 'site',
      table: 'orders',
    })
    expect(tableAt('here', 'section/tables')).toBeUndefined()
    expect(tableAt('here', 'live/section/tables/table/site/orders')).toBeUndefined()
  })

  test('reads go to this site’s data, or the live site’s through it', () => {
    expect(dataAddress('here', 'tables', {}, '/b/crombolo/api')).toBe('/b/crombolo/api/data/tables')
    expect(
      dataAddress('live', rowsPath('site', 'orders'), { skip: 0, sort: '', value: 'x' }, '/b/api'),
    ).toBe('/b/api/live/data/tables/site/orders/rows?skip=0&value=x')
    expect(askedQuery({})).toEqual({ skip: 0, take: 50 })
    expect(
      askedQuery({
        skip: 50,
        sort: { column: 'total', dir: 'desc' },
        filter: { column: 'email', value: ' jo ' },
      }),
    ).toEqual({ skip: 50, take: 50, sort: 'total', dir: 'desc', filter: 'email', value: 'jo' })
    expect(askedQuery({ filter: { column: 'email', value: ' ' } })).toEqual({ skip: 0, take: 50 })
  })

  test('tables grouped by owner, made here before written on the live site', () => {
    const table = (name: string, madeHere: boolean) => ({
      name,
      madeHere,
      shows: 'rows' as const,
      total: 0,
      columns: [],
    })
    expect(
      groupTables([
        { id: 'site', name: 'Birds', tables: [table('sightings', false), table('species', true)] },
        { id: 'tasks', name: 'Tasks', tables: [table('task', false)] },
      ]).map((owner) => [
        owner.name,
        owner.groups.map((group) => [group.label, group.tables.map((t) => t.name)]),
      ]),
    ).toEqual([
      [
        'Birds',
        [
          ['Made here', ['species']],
          ['Written on the live site', ['sightings']],
        ],
      ],
      ['Tasks', [['Written on the live site', ['task']]]],
    ])
  })

  test('sorting by a heading, the filterable columns and the words', () => {
    expect(nextSort(undefined, 'total')).toEqual({ column: 'total', dir: 'asc' })
    expect(nextSort({ column: 'total', dir: 'asc' }, 'total')).toEqual({
      column: 'total',
      dir: 'desc',
    })
    expect(nextSort({ column: 'total', dir: 'desc' }, 'email')).toEqual({
      column: 'email',
      dir: 'asc',
    })
    expect(
      filterable([
        { name: 'email', type: 'text', primaryKey: false },
        { name: 'member', type: 'uuid', primaryKey: false, hidden: true },
        { name: 'detail', type: 'json', primaryKey: false },
        { name: 'at', type: 'timestamp', primaryKey: false },
        { name: 'id', type: 'integer', primaryKey: true },
      ]).map((c) => c.name),
    ).toEqual(['email', 'id'])
    expect(rowsWords(1)).toBe('1 row')
    expect(rowsWords(0)).toBe('0 rows')
    expect(rowsWords(null)).toBe('')
    expect(pageWords(50, 50, 120)).toBe('51–100 of 120')
    expect(pageWords(0, 0, 0)).toBe('0 of 0')
  })

  test('a cell: hidden, empty, yes or no, a time, JSON, or the value', () => {
    expect(cell({ hidden: true })).toEqual({ text: 'Hidden', hidden: true })
    expect(cell(null)).toEqual({ text: '', empty: true })
    expect(cell(false).text).toBe('No')
    expect(
      cell('2026-12-08T10:00:00.000Z', { name: 'at', type: 'timestamp', primaryKey: false }, (d) =>
        d.toISOString().slice(0, 10),
      ).text,
    ).toBe('2026-12-08')
    expect(cell({ a: 1 }).text).toBe('{"a":1}')
    expect(cell(12).text).toBe('12')
  })
})
