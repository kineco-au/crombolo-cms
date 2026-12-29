/**
 * Story 968: a workspace's last activity counts every kind of work it holds, and an
 * administrator's clear-out of the idle leaves those in use, saying which and why.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { DbDate, writeKeyValue } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import type { Harness } from './support/harness.ts'
import { timeHeldInWorkspace } from './support/page-times.ts'
import { make } from './support/releases.ts'
import { closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'
import { makeData, makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const DAY = 86_400_000

interface Pending {
  key: string
  name: string
  lastActivity: string
}
type Database = Harness['server']['db']

/** The workspace as it would be had nobody been in it for 40 days. */
const age = async (db: Database, key: string) => {
  const then = DbDate.toDb(new Date(Date.now() - 40 * DAY))
  const { id } = await db.q
    .selectFrom('workspace')
    .select('id')
    .where('key', '=', key)
    .executeTakeFirstOrThrow()
  await db.q
    .updateTable('workspace')
    .set({ updated_at: then, created_at: then })
    .where('id', '=', id)
    .execute()
  await db.q
    .updateTable('content_version')
    .set({ version_date: then })
    .where('workspace_id', '=', id)
    .execute()
  await db.q
    .updateTable('workspace_pending')
    .set({ recorded_at: then })
    .where('workspace_id', '=', id)
    .execute()
  await datedSince(db, 41)
}

/** The site as upgraded to this release so many days ago. */
const datedSince = (db: Database, days: number) =>
  writeKeyValue(
    db,
    'Crombolo.WorkspaceWorkDatedSince',
    new Date(Date.now() - days * DAY).toISOString(),
  )

const daysSince = (at: string) => (Date.now() - new Date(at).getTime()) / DAY
const pending = async (h: Harness, key: string) =>
  (await h.json<{ items: Pending[] }>(`${WORKSPACES}/pending`)).items.find((w) => w.key === key)
const clearOut = async (h: Harness, olderThanDays = 30) => {
  const answer = await h.post(`${WORKSPACES}/pending/discard`, { olderThanDays })
  expect(answer.status).toBe(200)
  return (await answer.json()) as {
    discarded: string[]
    left: Array<{ key: string; name: string; why: string }>
  }
}

describe(`a workspace worked in today (${dialectUnderTest}, story 968)`, () => {
  let s: OperationsSite
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  const page = async (parent: string | null = null) =>
    s.item('document', 'untouched', '', parent, s.fresh('Page'))
  const style = () => ({
    name: `${s.fresh('style').replace(' ', '')}.css`,
    parent: null,
    content: 'p { color: red; }\n',
  })

  /** Each kind of work: what is there before the workspace is left, and the work done today. */
  const WORK: Record<string, () => Promise<(workspace: string) => Promise<unknown>>> = {
    'a page changed': async () => {
      const key = await page()
      return (at) => s.change('document', key, s.fresh('Changed'), at)
    },
    'a page made': async () => (at) => s.make('document', s.fresh('Made'), null, at),
    'a page moved': async () => {
      const [key, to] = [await page(), await page()]
      return (at) => s.ok('PUT', `/document/${key}/move`, { target: { id: to } }, at)
    },
    'pages put in order': async () => {
      const parent = await page()
      const [first, second] = [await page(parent), await page(parent)]
      return (at) =>
        s.ok(
          'PUT',
          '/document/sort',
          {
            parent: { id: parent },
            sorting: [second, first].map((id, sortOrder) => ({ id, sortOrder })),
          },
          at,
        )
    },
    'a page put in the recycle bin': async () => {
      const key = await page()
      return (at) => s.ok('PUT', `/document/${key}/move-to-recycle-bin`, undefined, at)
    },
    'a page deleted': async () => {
      const key = await page()
      return (at) => s.ok('DELETE', `/document/${key}`, undefined, at)
    },
    'a page taken down': async () => {
      const key = await page()
      return (at) => s.ok('PUT', `/document/${key}/unpublish`, { cultures: null }, at)
    },
    'a page given a time': async () => {
      const key = await page()
      return (at) => timeHeldInWorkspace(s.db, at, key, new Date(Date.now() + 9 * DAY))
    },
    'a page kept to members': async () => {
      const [key, login, group] = [await page(), await page(), s.fresh('Members')]
      await s.ok('POST', '/member-group', { name: group })
      return (at) =>
        s.ok(
          'POST',
          `/document/${key}/public-access`,
          {
            loginDocument: { id: login },
            errorDocument: { id: login },
            memberUserNames: [],
            memberGroupNames: [group],
          },
          at,
        )
    },
    'a media folder renamed': async () => {
      const key = await s.make('media', s.fresh('Folder'))
      return (at) => s.change('media', key, s.fresh('Renamed'), at)
    },
    'a Library item deleted': async () => {
      const key = await s.item('element', 'untouched', '')
      return (at) => s.ok('DELETE', `/element/${key}`, undefined, at)
    },
    'a type made': async () => (at) => makeType(s, PAGE, at, { properties: [property('t', 'T')] }),
    'a data type made': async () => (at) => makeData(s, at),
    'a stylesheet made': async () => (at) => s.ok('POST', '/stylesheet', style(), at),
    'a word of the dictionary': async () => (at) =>
      s.ok(
        'POST',
        '/dictionary',
        {
          name: s.fresh('Word'),
          parent: null,
          translations: [{ isoCode: 'en-US', translation: 'Said' }],
        },
        at,
      ),
    'a language added': async () => (at) =>
      s.ok(
        'POST',
        '/language',
        {
          name: 'Danish',
          isoCode: 'da-DK',
          isDefault: false,
          isMandatory: false,
          fallbackIsoCode: null,
        },
        at,
      ),
  }

  for (const [what, before] of Object.entries(WORK))
    test(`${what}: said to be in use today, and left by the clear-out`, async () => {
      const work = await before()
      const here = await s.opened()
      const idle = await s.opened()
      for (const key of [here, idle]) await age(s.db, key)
      expect(daysSince((await pending(s.h, here))?.lastActivity as string)).toBeGreaterThan(39)
      await work(here)
      expect(daysSince((await pending(s.h, here))?.lastActivity as string)).toBeLessThan(1)
      // What the workspace list and the command line read.
      const { updatedAt } = await s.read<{ updatedAt: string }>(`${WORKSPACES}/${here}`)
      expect(daysSince(updatedAt)).toBeLessThan(1)
      expect((await clearOut(s.h)).discarded).toEqual([idle])
      await s.ok('DELETE', `${WORKSPACES}/${here}`)
    })

  test('a change dropped there counts as work', async () => {
    const [moved, to, changed] = [await page(), await page(), await page()]
    const here = await s.opened()
    await s.ok('PUT', `/document/${moved}/move`, { target: { id: to } }, here)
    await s.change('document', changed, s.fresh('Changed'), here)
    for (const key of [moved, changed]) {
      await age(s.db, here)
      await s.ok('DELETE', `${WORKSPACES}/${here}/changes/${key}`)
      expect(daysSince((await pending(s.h, here))?.lastActivity as string)).toBeLessThan(1)
    }
    await s.ok('DELETE', `${WORKSPACES}/${here}`)
  })

  test('changed before the upgrade, with nothing saying when, it counts as worked in until then', async () => {
    const here = await s.opened()
    const untouched = await s.opened()
    await s.ok('POST', '/stylesheet', style(), here)
    for (const key of [here, untouched]) await age(s.db, key)
    await datedSince(s.db, 5)
    expect(daysSince((await pending(s.h, here))?.lastActivity as string)).toBeCloseTo(5, 1)
    expect((await clearOut(s.h)).discarded).toEqual([untouched])
    expect((await clearOut(s.h, 4)).discarded).toEqual([here])
  })

  test('looking round in it, or a change in Main, is no work there', async () => {
    const key = await page()
    const here = await s.opened()
    await s.change('document', key, s.fresh('Changed'), here)
    await age(s.db, here)
    await s.read(`/document/${key}`, here)
    await s.read(`${WORKSPACES}/${here}/publish`)
    await s.read(`${WORKSPACES}/${here}/files`)
    await s.change('document', key, s.fresh('In Main'))
    await s.ok('DELETE', `/document/${key}`)
    expect(daysSince((await pending(s.h, here))?.lastActivity as string)).toBeGreaterThan(39)
    expect((await clearOut(s.h)).discarded).toEqual([here])
  })
})

describe(`the clear-out of idle workspaces (${dialectUnderTest}, story 968)`, () => {
  afterEach(closeSites)

  const idle = async (s: Site, name: string, type: 'note' | 'policy' = 'note') => {
    const key = await s.workspace(name, [[await s.page(type, name.split(' ')[0] as string), name]])
    await age(s.db, key)
    return key
  }

  test('leaves one sent, approved, in a release or scheduled, and says why', async () => {
    const s = await site()
    const sent = await idle(s, 'Sent work', 'policy')
    await s.send(sent)
    const approved = await idle(s, 'Approved work', 'policy')
    await s.send(approved, { hold: true })
    await s.approve(s.people.legal, approved)
    const released = await idle(s, 'Released work')
    await make(s, s.people.editor, 'Launch', [released])
    const scheduled = await idle(s, 'Scheduled work')
    await s.ok(
      await s.merge(s.people.editor, scheduled, { at: new Date(Date.now() + DAY).toISOString() }),
    )
    const left = await idle(s, 'Left behind')
    const recent = await s.workspace('Recent work', [])
    for (const key of [sent, approved, released, scheduled]) await age(s.db, key)
    const cleared = await clearOut(s.admin)
    expect(cleared.discarded).toEqual([left])
    expect(cleared.left.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { key: approved, name: 'Approved work', why: 'It is approved and not published yet.' },
      { key: released, name: 'Released work', why: 'It is in the release “Launch”.' },
      { key: scheduled, name: 'Scheduled work', why: 'It is scheduled.' },
      { key: sent, name: 'Sent work', why: 'It is waiting for approval.' },
    ])
    for (const key of [sent, approved, released, scheduled, recent])
      expect((await s.viewOf(key)).state).toBe('open')
    expect((await s.request(sent)).request?.state).toBe('waiting')
    // Its owner may not delete it either.
    expect((await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${sent}`)).status).toBe(409)
  })
})
