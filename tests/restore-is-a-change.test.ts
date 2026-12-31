/** Story 1151: what is restored from the recycle bin comes back through a change with no workspace. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ChangeRepository, DocumentRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { changesOf, reverted } from './support/operation-site.ts'
import { apart, wholeSite } from './support/whole-site.ts'
import { operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)
const [EN, DA] = ['en-US', 'da-DK']
const VARIED = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const varied = pageType({
  name: 'Varied',
  allowAtRoot: true,
  get allowChildren() {
    return [varied]
  },
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`
const open: Array<{ close(): Promise<unknown> }> = []
afterEach(async () => {
  for (const one of open.splice(0)) await one.close()
})

async function site() {
  const s = await operationsSite({
    files: {
      'components/content-types/varied.type.ts': VARIED,
      'components/content-types/varied.tsx': 'export default () => <main />\n',
    },
  })
  open.push(s as never)
  await s.ok('POST', '/language', {
    isoCode: DA,
    name: 'Danish',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  await s.ok('POST', '/member-group', { name: 'Friends' })
  const type = String(
    (
      await s.db.q
        .selectFrom('content_type as t')
        .innerJoin('node as n', 'n.id', 't.node_id')
        .select('n.unique_id')
        .where('t.alias', '=', 'varied')
        .executeTakeFirstOrThrow()
    ).unique_id,
  )
  const page = async (name: string, parent: string | null, live: readonly string[]) => {
    const key = s.keyOf(
      await s.ok('POST', '/document', {
        documentType: { id: type },
        parent: parent ? { id: parent } : null,
        values: [EN, DA].map((culture) => ({
          alias: 'title',
          culture,
          segment: null,
          value: `${name} ${culture}`,
        })),
        variants: [EN, DA].map((culture) => ({
          culture,
          segment: null,
          name: `${name} ${culture}`,
        })),
      }),
    )
    await s.ok('PUT', `/document/${key}/publish`, {
      publishSchedules: [EN, DA].map((culture) => ({ culture })),
    })
    const down = [EN, DA].filter((culture) => !live.includes(culture))
    if (down.length > 0) await s.ok('PUT', `/document/${key}/unpublish`, { cultures: down })
    return key
  }
  const both = [EN, DA]
  const login = await page('Sign in', null, both)
  const section = await page('Section', null, both)
  const before = await page('Before', section, both)
  const one = await page('One', section, [EN])
  const after = await page('After', section, both)
  const first = await page('First below', one, both)
  const second = await page('Second below', one, [EN])
  const others = [await page('Two', null, both), await page('Three', section, both)]
  await s.ok('POST', `/document/${one}/public-access`, {
    memberGroupNames: ['Friends'],
    memberUserNames: [],
    loginDocument: { id: login },
    errorDocument: { id: login },
  })
  return { ...s, section, before, one, after, first, second, others }
}

describe(`one of several deleted pages comes back (${dialectUnderTest})`, () => {
  test('through a change with no workspace: all but what is live is as it was, and the undo deletes it again', async () => {
    const s = await site()
    const { db, h } = s
    const was = await wholeSite(s)
    const deleting = await s.opened('Delete four')
    for (const key of [s.one, ...s.others, s.after])
      await s.ok('PUT', `/document/${key}/move-to-recycle-bin`, undefined, deleting)
    await s.ok('POST', `${WORKSPACES}/${deleting}/publish`, { accept: ['page-deleted'] })
    const deleted = await wholeSite(s)
    const changes = new ChangeRepository(db)
    const binnedBy = (await changes.binnedBy(s.one)) as string
    const keptAt = (await changes.topKept(binnedBy, s.one))?.sortOrder
    expect(keptAt).toBeNumber()

    const me = await h.json<{ id: string }>('/umbraco/management/api/v1/user/current')
    const { change } = await h.server.inOneStep(
      { name: 'Restore One', owner: { key: me.id, name: 'Admin' } },
      async (workspace) => {
        const own = new DocumentRepository(db, {
          nodeState: h.server.schema.nodeState,
        }).inWorkspace(workspace.id)
        expect(
          await own.move(s.one, s.section, {
            keepNames: true,
            accessChecked: true,
            sortOrder: keptAt,
          }),
        ).toBe('moved')
      },
    )
    expect(apart(deleted, await wholeSite(s))).toEqual([])
    await s.ok('POST', `${WORKSPACES}/${change?.key}/publish`, {})

    const now = await wholeSite(s)
    const others = new Set([...s.others, s.after])
    const differs = apart(was, now).filter(({ thing }) => !others.has(thing.replace('item ', '')))
    expect(differs.filter(({ part }) => !part.startsWith('live '))).toEqual([])
    expect(new Set(differs.map(({ thing }) => thing))).toEqual(
      new Set([s.one, s.first, s.second].map((key) => `item ${key}`)),
    )
    const besides = apart(deleted, now).filter(({ thing }) =>
      others.has(thing.replace('item ', '')),
    )
    expect(besides).toEqual([])

    const [run] = await changesOf(s)
    const undone = await reverted(s, run as string)
    expect(undone.status, await undone.text()).toBe(200)
    expect(apart(deleted, await wholeSite(s))).toEqual([])
  })
})
