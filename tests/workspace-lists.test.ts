/**
 * Lists and searches read in a workspace (story 1120): each finds what it would find in Main once the
 * workspace was published, in the same order, and Main's own answer is as it was.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { operatorActor } from '@crombolo/content'
import { type Db, parseContentQuery, queryDocuments, WorkspaceRepository } from '@crombolo/data'
import { findMedia, listMedia, OPERATOR_SCOPE } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const TYPE = `import { datePicker, numeric, pageType, textstring, trueFalse } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    price: { type: numeric, name: 'Price' },
    featured: { type: trueFalse, name: 'Featured' },
    day: { type: datePicker, name: 'Day' },
  },
})
`

const PAGES: Array<Record<string, unknown>> = [
  {},
  { take: 3 },
  { skip: 3, take: 4 },
  { sort: { by: 'name', dir: 'desc' }, take: 5 },
  { sort: { by: 'createDate', dir: 'asc' } },
  { sort: { by: 'path', dir: 'asc' }, skip: 1, take: 6 },
  { sort: { by: 'sortOrder', dir: 'asc' }, parent: 'shop' },
  { contentTypes: ['contentPage'] },
  { name: { op: 'contains', value: 'BREAD' } },
  { name: { op: 'startsWith', value: 'rye' } },
  { name: { op: 'equals', value: 'rye bread' } },
  { text: 'sourdough' },
  { text: 'bread sour' },
  { under: 'shop' },
  { under: 'news' },
  { parent: 'news' },
  { under: 'shop', maxDepth: 1 },
  { state: ['trashed'] },
  { properties: [{ alias: 'title', op: 'eq', value: 'SOURDOUGH loaf' }] },
  { properties: [{ alias: 'title', op: 'ne', value: 'sourdough loaf' }] },
  { properties: [{ alias: 'title', op: 'contains', value: 'loaf' }] },
  { properties: [{ alias: 'price', op: 'gte', value: 10 }] },
  { properties: [{ alias: 'price', op: 'lt', value: '10' }] },
  { properties: [{ alias: 'price', op: 'empty' }] },
  { properties: [{ alias: 'price', op: 'exists' }] },
  { properties: [{ alias: 'featured', op: 'eq', value: true }] },
  { properties: [{ alias: 'day', op: 'gt', value: '2026-06-01' }] },
  { properties: [{ alias: 'day', op: 'eq', value: '2026-03-01' }] },
]

let s: OperationsSite
let db: Db
let workspace: { id: number; key: string }
const at: Record<string, string> = {}

const values = (given: Record<string, unknown>) =>
  Object.entries(given).map(([alias, value]) => ({ alias, culture: null, segment: null, value }))
const made = async (
  as: string,
  name: string,
  parent: string | null,
  given: Record<string, unknown> = {},
  where?: string,
) => {
  const body = { ...s.body('document', name, parent), values: values(given) }
  at[as] = s.keyOf(await s.ok('POST', '/document', body, where))
}
const saved = async (as: string, name: string, given: Record<string, unknown>) =>
  s.ok(
    'PUT',
    `/document/${at[as]}`,
    { values: values(given), variants: [{ culture: null, segment: null, name }] },
    workspace.key,
  )

const asked = async (query: Record<string, unknown>, where?: number) => {
  const place = (named: unknown) => (named === undefined ? undefined : at[named as string])
  const parsed = parseContentQuery({
    entity: 'document',
    ...query,
    under: place(query.under),
    parent: place(query.parent),
  })
  if (!parsed.ok) throw new Error(parsed.problems.join(' '))
  const { total, exact, items } = await queryDocuments(db, parsed.query, OPERATOR_SCOPE, {
    workspace: where,
  })
  return {
    total,
    exact,
    items: items.map(({ id, name, path, contentType }) => ({ id, name, path, contentType })),
  }
}
const media = async (where?: number) => {
  const actor = operatorActor('test')
  const all = [
    await listMedia(db, actor, {}, where),
    await listMedia(db, actor, { skip: 1, take: 2 }, where),
    await listMedia(db, actor, { type: 'Folder' }, where),
    await listMedia(db, actor, { under: at.album }, where),
    await findMedia(db, actor, { name: 'PHOTO' }, where),
    await findMedia(db, actor, { name: 'photo', under: at.album }, where),
  ]
  return all
}
const everything = async (where?: number) => ({
  pages: await Promise.all(PAGES.map(async (query) => [query, await asked(query, where)])),
  media: await media(where),
})

beforeAll(async () => {
  s = await operationsSite({ files: { 'components/content-types/contentPage.type.ts': TYPE } })
  db = s.db
  await made('shop', 'Shop', null, { title: 'What we sell' })
  await made('news', 'News', null, { title: 'What is new' })
  await made('rye', 'Rye bread', at.shop as string, { title: 'Sourdough loaf', price: 12 })
  await made('white', 'White bread', at.shop as string, { title: 'Tin loaf', price: 4 })
  await made('cake', 'Cake', at.shop as string, { title: 'Bread of sour cherries', price: 9 })
  await made('slice', 'Slice', at.cake as string, { day: '2026-03-01', featured: true })
  await made('gone', 'Old bread', at.shop as string, { title: 'Sourdough of old' })
  await made('crumb', 'Crumb', at.gone as string, { price: 1 })
  await made('binned', 'Stale bread', at.shop as string, { price: 2 })
  await made('zebra', 'zebra', null, { featured: false })
  at.album = await s.make('media', 'Album')
  at.photo = await s.make('media', 'Photo one', at.album)
  at.other = await s.make('media', 'Other photo')
  at.lost = await s.make('media', 'Lost photo')

  const key = await s.opened('Lists')
  workspace = (await new WorkspaceRepository(db).byKey(key)) as typeof workspace
  await saved('white', 'Rye bread', { title: 'SOURDOUGH LOAF', price: 11, day: '2026-07-01' })
  await saved('news', 'Baking news', { title: 'What is new', featured: true })
  await made('fresh', 'Fresh bread', at.shop as string, { title: 'A sourdough', price: 20 }, key)
  await made('under', 'Under fresh', at.fresh as string, { day: '2026-03-01' }, key)
  const to = (as: string) => ({ target: { id: at[as] } })
  await s.ok('PUT', `/document/${at.cake}/move`, to('news'), key)
  await s.ok('PUT', `/document/${at.binned}/move-to-recycle-bin`, undefined, key)
  await s.ok('PUT', `/document/${at.gone}/move-to-recycle-bin`, undefined, key)
  await s.change('media', at.other, 'Another photo', key)
  at.new = await s.make('media', 'New photo', at.album, key)
  await s.ok('PUT', `/media/${at.photo}/move`, { target: null }, key)
  await s.ok('PUT', `/media/${at.lost}/move-to-recycle-bin`, undefined, key)
}, 120_000)
afterAll(() => s.close())

describe(`lists and searches in a workspace (${dialectUnderTest}, story 1120)`, () => {
  test('a page says how it stands there', async () => {
    const parsed = parseContentQuery({
      entity: 'document',
      state: ['published', 'draft', 'changed', 'trashed'],
      take: 100,
    })
    if (!parsed.ok) throw new Error('The query is not one.')
    const where = { workspace: workspace.id }
    const found = await queryDocuments(db, parsed.query, OPERATOR_SCOPE, where)
    const state = (as: string) => found.items.find((item) => item.id === at[as])?.state
    expect(state('white')).toBe('changed')
    expect(state('rye')).toBe('published')
    expect(state('binned')).toBe('trashed')
    expect(state('gone')).toBe('trashed')
    expect(found.items.map((item) => item.id)).toContain(at.fresh as string)
  })

  test('an item moved there is named by its place there', async () => {
    const actor = operatorActor('test')
    const { items } = await findMedia(db, actor, { name: 'photo one' }, workspace.id)
    expect(items.map(({ path }) => path)).toEqual(['/Photo one'])
    expect(
      (await findMedia(db, actor, { name: 'photo one' })).items.map(({ path }) => path),
    ).toEqual(['/Album/Photo one'])
  })

  test('someone who may not see a page there isn’t told of it', async () => {
    const parsed = parseContentQuery({
      entity: 'document',
      name: { op: 'contains', value: 'bread' },
    })
    if (!parsed.ok) throw new Error('The query is not one.')
    const where = { workspace: workspace.id }
    const within = { ...OPERATOR_SCOPE, start: { root: false, keys: [at.news as string] } }
    expect((await queryDocuments(db, parsed.query, within, where)).total).toBe(0)
    const hidden = {
      ...OPERATOR_SCOPE,
      browses: (chain: readonly string[]) => chain.at(-1) !== at.fresh,
    }
    const seen = await queryDocuments(db, parsed.query, hidden, where)
    expect(seen.items.map((item) => item.id).sort()).toEqual(
      [at.rye as string, at.white as string].sort(),
    )
  })

  test('each finds what Main’s would once it is published, and Main’s is as it was', async () => {
    await s.h.server.jobs.runSearchIndexing()
    const before = await everything()
    const there = await everything(workspace.id)
    expect(there).not.toEqual(before)
    expect(await everything()).toEqual(before)
    await s.publishing(workspace.key, ['publishes-shared-draft'])
    await s.h.server.jobs.runSearchIndexing()
    const after = await everything()
    for (const [n, [query, found]] of there.pages.entries())
      expect({ query, found }).toEqual({ query, found: after.pages[n]?.[1] } as never)
    expect(there.media).toEqual(after.media)
  }, 120_000)
})
