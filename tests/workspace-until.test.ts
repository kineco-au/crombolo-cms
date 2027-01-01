/**
 * Story 1117: a workspace that puts a page up can be given a time to take it down. A second change is
 * made as it is published, which takes down what it put up and nothing else. docs/workspaces.md,
 * "Until a time".
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DbDate, type Workspace, WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { DA, EN, languageSite } from './support/language-site.ts'
import {
  API,
  another,
  closeSites,
  type Site,
  site,
  sitesUndamaged,
  WORKSPACES,
  workflow,
} from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
const close: Array<() => Promise<void>> = []
afterEach(async () => {
  await sitesUndamaged()
  await closeSites()
  while (close.length > 0) await close.pop()?.()
}, 30_000)

const HOUR = 3600_000
const inHours = (n: number) => new Date(Date.now() + n * HOUR)
const after = (at: Date) => new Date(at.getTime() + 1000)

interface Listed {
  key: string
  name: string
  changeOnly?: boolean
  until?: string | null
  passedOver?: string[]
  goLive?: { at: string; state: string; reason: string | null; by: { name: string } }
}
const listed = async (who: Harness) => (await who.json<{ items: Listed[] }>(WORKSPACES)).items
const viewOf = (s: Site, key: string, who: Harness = s.people.editor) =>
  who.json<Listed>(`${WORKSPACES}/${key}`)
const secondOf = async (s: Site, name = 'Offer') =>
  (await listed(s.admin)).find((w) => w.name === `${name}, until`)
const theSecond = async (s: Site) => {
  const found = await secondOf(s)
  if (!found) throw new Error('No second change was made.')
  return found
}
const run = (s: Site, now: Date) => s.admin.server.runScheduledWorkspaces(now)
const said = async (response: Response) =>
  [response.status, ((await response.json()) as { message: string }).message] as const

/** A page made in the workspace. */
async function made(s: Site, workspace: string, name: string, type = 'note') {
  const types = await s.db.q
    .selectFrom('content_type as t')
    .innerJoin('node as n', 'n.id', 't.node_id')
    .select('n.unique_id')
    .where('t.alias', '=', type)
    .where('t.workspace_id', 'is', null)
    .executeTakeFirstOrThrow()
  const answer = await s.ok(
    await s.call(
      s.people.editor,
      'POST',
      `${V1}/document`,
      {
        documentType: { id: types.unique_id },
        parent: null,
        values: [{ alias: 'body', culture: null, segment: null, value: `${name} first` }],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    ),
    201,
  )
  return answer.headers.get('umb-generated-resource') as string
}

/** "Offer", which makes a page of that name and edits Memo, live already. */
async function offer(s: Site, type = 'note') {
  const memo = await s.page('note', 'Memo')
  const key = await s.workspace('Offer', [[memo, 'Memo new']])
  return { memo, key, page: await made(s, key, 'Summer', type) }
}

const live = async (s: Site, page: string) => (await s.inMain(page)).state === 'Published'
const binned = (s: Site, page: string) =>
  s.admin.call(`${V1}/document/${page}/move-to-recycle-bin`, { method: 'PUT' })

const covering = {
  files: {
    'components/workflows/legalReview.ts': workflow(
      'legalReview',
      'Legal',
      'policy',
      'legal',
    ).replace('scheduling: true,', 'scheduling: true,\n  unpublish: true,'),
  },
}

describe(`a workspace published with a time to unpublish (${dialectUnderTest})`, () => {
  test('puts its page up now, and a second change takes that page alone down', async () => {
    const s = await site()
    const { memo, key, page } = await offer(s)
    const until = inHours(5)
    await s.ok(await s.merge(s.people.editor, key, { until: until.toISOString() }))
    expect(await live(s, page)).toBe(true)
    const second = await theSecond(s)
    expect(second).toMatchObject({
      changeOnly: true,
      goLive: { at: until.toISOString(), state: 'scheduled', by: { name: expect.any(String) } },
    })
    expect((await run(s, after(until))).published).toEqual([second.key])
    expect(await live(s, page)).toBe(false)
    expect(await s.inMain(memo)).toEqual({ body: 'Memo new', state: 'Published' })
  })

  test('does the same published at its time, whatever was edited between', async () => {
    const s = await site()
    const { key, page } = await offer(s)
    const [at, until] = [inHours(2), inHours(5)]
    await s.ok(
      await s.merge(s.people.editor, key, { at: at.toISOString(), until: until.toISOString() }),
    )
    expect(await viewOf(s, key)).toMatchObject({ until: until.toISOString() })
    expect(await secondOf(s)).toBeUndefined()
    expect((await run(s, after(at))).published).toEqual([key])
    const { key: second } = await theSecond(s)
    const later = await s.workspace('Later', [[page, 'Summer again']])
    await s.ok(await s.merge(s.people.editor, later))
    expect((await run(s, after(until))).published).toEqual([second])
    expect(await s.inMain(page)).toEqual({ body: 'Summer again', state: 'Draft' })
  })

  test('takes down one it brought back', async () => {
    const s = await site()
    const page = await s.page('note', 'Summer')
    await s.ok(await s.call(s.admin, 'PUT', `${V1}/document/${page}/unpublish`, { cultures: null }))
    const key = await s.workspace('Offer', [])
    await s.ok(await s.call(s.people.editor, 'POST', `${API}/publishing/bring-back`, { page }, key))
    const until = inHours(5)
    await s.ok(await s.merge(s.people.editor, key, { until: until.toISOString() }))
    expect(await live(s, page)).toBe(true)
    await run(s, after(until))
    expect(await live(s, page)).toBe(false)
  })

  test('takes down the one language it put up', async () => {
    const s = await languageSite({ varies: true, workspaces: true })
    close.push(s.close)
    const page = await s.page({ [EN]: 'Offer', [DA]: 'Tilbud' }, { [EN]: 'One', [DA]: 'En' })
    await inMain(s.h, (main) => s.writes(main).unpublish(page, [DA]))
    const until = inHours(5)
    const opened = await s.h.post(WORKSPACES, { name: 'Offer' })
    const { key } = (await opened.json()) as { key: string }
    const back = await s.h.call(`${API}/publishing/bring-back`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify({ page, cultures: [DA] }),
    })
    expect(back.status, await back.text()).toBe(200)
    const done = await s.h.post(`${WORKSPACES}/${key}/publish`, { until: until.toISOString() })
    expect(done.status, await done.text()).toBe(200)
    expect((await s.languages(page))[DA]).toEqual(['Tilbud', 'Published'])
    await s.h.server.runScheduledWorkspaces(after(until))
    expect((await s.languages(page))[DA]).toEqual(['Tilbud', 'Draft'])
    expect((await s.languages(page))[EN]).toEqual(['Offer', 'Published'])
  })
})

describe(`the time to unpublish (${dialectUnderTest})`, () => {
  test('comes after now and after the time to publish, for a workspace that puts a page up', async () => {
    const s = await site()
    const { key, memo } = await offer(s)
    const merge = (body: object, workspace = key) => s.merge(s.people.editor, workspace, body)
    expect(await said(await merge({ until: inHours(-1).toISOString() }))).toEqual([
      400,
      'Pick a time to unpublish in the future.',
    ])
    expect(
      await said(await merge({ at: inHours(3).toISOString(), until: inHours(2).toISOString() })),
    ).toEqual([400, 'Pick a time to unpublish after the time to publish.'])
    expect(await said(await merge({ until: 'soon' }))).toEqual([
      400,
      'Give the time as an ISO date and time.',
    ])
    await s.ok(await s.merge(s.people.editor, key))
    const edits = await s.workspace('Edits', [[memo, 'Memo again']])
    expect(await said(await merge({ until: inHours(2).toISOString() }, edits))).toEqual([
      409,
      'It puts no page up, so there is nothing to unpublish.',
    ])
    expect((await s.inMain(memo)).body).toBe('Memo new')
  })

  test('goes with the time to publish when that is taken off', async () => {
    const s = await site()
    const { key, page } = await offer(s)
    await s.ok(
      await s.merge(s.people.editor, key, {
        at: inHours(2).toISOString(),
        until: inHours(5).toISOString(),
      }),
    )
    await s.ok(await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/unschedule`, {}))
    expect((await viewOf(s, key)).until ?? null).toBeNull()
    await s.ok(await s.merge(s.people.editor, key))
    expect(await live(s, page)).toBe(true)
    expect(await secondOf(s)).toBeUndefined()
  })

  test('is kept as the time to publish changes, and taken off alone', async () => {
    const s = await site()
    const { key } = await offer(s)
    const until = inHours(5).toISOString()
    const merge = (body: object) => s.merge(s.people.editor, key, body)
    await s.ok(await merge({ at: inHours(2).toISOString(), until }))
    await s.ok(await merge({ at: inHours(3).toISOString() }))
    expect((await viewOf(s, key)).until).toBe(until)
    expect((await merge({ at: inHours(6).toISOString() })).status).toBe(400)
    await s.ok(await merge({ at: inHours(6).toISOString(), until: null }))
    expect((await viewOf(s, key)).until ?? null).toBeNull()
  })

  test('is not made of a workspace that was not published at its time', async () => {
    const s = await site()
    const { key, page } = await offer(s)
    const at = inHours(2)
    await s.ok(
      await s.merge(s.people.editor, key, {
        at: at.toISOString(),
        until: inHours(5).toISOString(),
      }),
    )
    expect((await run(s, new Date(at.getTime() + 2 * HOUR))).failed).toHaveLength(1)
    await run(s, inHours(6))
    expect(await secondOf(s)).toBeUndefined()
    expect((await s.admin.call(`${V1}/document/${page}`)).status).toBe(404)
  })

  test('goes as the workspace is added to a release', async () => {
    const s = await site()
    const { key } = await offer(s)
    await s.ok(
      await s.merge(s.admin, key, {
        at: inHours(2).toISOString(),
        until: inHours(5).toISOString(),
      }),
    )
    const release = await s.ok(
      await s.call(s.admin, 'POST', `${API}/releases`, {
        name: 'Summer',
        workspaces: [key],
        dropTimes: true,
      }),
      201,
    )
    const { key: summer } = (await release.json()) as { key: string }
    expect((await viewOf(s, key, s.admin)).until ?? null).toBeNull()
    await s.ok(await s.call(s.admin, 'POST', `${API}/releases/${summer}/publish`, {}))
    expect(await secondOf(s)).toBeUndefined()
  })
})

describe(`the change that takes the pages down (${dialectUnderTest})`, () => {
  const published = async (s: Site, more: string[] = []) => {
    const { key, page } = await offer(s)
    const others: string[] = []
    for (const name of more) others.push(await made(s, key, name))
    const until = inHours(5)
    await s.ok(await s.merge(s.people.editor, key, { until: until.toISOString() }))
    return { page, others, until, second: await theSecond(s), first: key }
  }

  test('has its time changed and taken off, and is published early', async () => {
    const s = await site()
    const { page, second } = await published(s)
    const { editor } = s.people
    const at = inHours(9).toISOString()
    await s.ok(await s.merge(editor, second.key, { at }))
    expect((await theSecond(s)).goLive?.at).toBe(at)
    await s.ok(await s.call(editor, 'POST', `${WORKSPACES}/${second.key}/unschedule`, {}))
    expect((await theSecond(s)).goLive).toBeUndefined()
    await s.ok(await s.merge(editor, second.key))
    expect(await live(s, page)).toBe(false)
    await run(s, inHours(10))
    expect(await secondOf(s)).toBeUndefined()
  })

  test('passes over a page that was deleted, for good or not, or is down, and says so', async () => {
    const s = await site()
    const { page, others, until, second } = await published(s, ['Binned', 'Gone', 'Down'])
    const [bin, gone, down] = others as [string, string, string]
    await s.ok(await binned(s, bin))
    await s.ok(await binned(s, gone))
    const deleted = await s.admin.call(`${V1}/recycle-bin/document/${gone}`, { method: 'DELETE' })
    expect(deleted.status, await deleted.text()).toBe(200)
    await s.ok(await s.call(s.admin, 'PUT', `${V1}/document/${down}/unpublish`, { cultures: null }))
    const names = ['Binned', 'Down', 'Gone']
    const waits = await viewOf(s, second.key)
    expect(waits.passedOver?.toSorted()).toEqual(names)
    const ran = await run(s, after(until))
    expect(ran).toMatchObject({ published: [second.key], failed: [] })
    expect(await live(s, page)).toBe(false)
    const over = await viewOf(s, second.key)
    expect(over.passedOver?.toSorted()).toEqual(names)
  })

  test('takes down one deleted for good and brought back by a revert, and no longer passes it over', async () => {
    const s = await site()
    const { page, others, until, second } = await published(s, ['Kept', 'Stays gone'])
    const [kept, gone] = others as [string, string]
    const deleted = async (key: string) => {
      const answer = await s.admin.call(`${V1}/document/${key}`, { method: 'DELETE' })
      expect(answer.status, await answer.text()).toBe(200)
    }
    await deleted(gone)
    await deleted(page)
    const passed = async () => (await viewOf(s, second.key)).passedOver?.toSorted()
    expect(await passed()).toEqual(['Stays gone', 'Summer'])
    const { items } = await s.admin.json<{ items: Array<{ id: string }> }>(`${API}/changes`)
    const undone = await s.admin.call(`${API}/changes/${items[0]?.id}/revert`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    expect(undone.status, await undone.clone().text()).toBe(200)
    const { change } = (await undone.json()) as { change: { key: string } }
    await s.ok(await s.merge(s.admin, change.key))
    expect(await live(s, page)).toBe(true)
    expect(await passed()).toEqual(['Stays gone'])
    expect(await run(s, after(until))).toMatchObject({ published: [second.key], failed: [] })
    expect([await live(s, page), await live(s, kept)]).toEqual([false, false])
    expect((await viewOf(s, second.key)).passedOver).toEqual(['Stays gone'])
  })

  test('is published with nothing left to take down', async () => {
    const s = await site()
    const { page, until, second } = await published(s)
    await s.ok(await binned(s, page))
    expect((await run(s, after(until))).published).toEqual([second.key])
  })

  test('is not published where whoever set the time may not any more', async () => {
    const s = await site()
    const { page, until, second } = await published(s)
    await s.db.q
      .updateTable('user_account')
      .set({ is_locked_out: s.db.dialect.boolValue(true) as boolean })
      .where('key', '=', (await s.keyOf(s.people.editor)).toLowerCase())
      .execute()
    expect((await run(s, after(until))).failed).toEqual([
      { key: second.key, reason: expect.stringContaining('can’t sign in') },
    ])
    expect(await live(s, page)).toBe(true)
  })

  test('is made once by whichever server comes to it, after a stop between the two', async () => {
    const s = await site({ sqliteFile: 'until.sqlite' })
    const { first, second } = await published(s)
    const repo = new WorkspaceRepository(s.db)
    const { id } = (await repo.byKey(second.key)) as Workspace
    await repo.discard(id)
    await run(s, new Date())
    expect(await secondOf(s)).toBeUndefined()
    await s.db.q
      .updateTable('workspace')
      .set({ until_made: null })
      .where('key', '=', first)
      .execute()
    const beside = await another(s.root, `${s.root}/until.sqlite`)
    await Promise.all([run(s, new Date()), beside.server.runScheduledWorkspaces(new Date())])
    await run(s, new Date())
    const made = (await listed(s.admin)).filter((w) => w.name === 'Offer, until')
    expect(made).toHaveLength(1)
  })

  test('is not guessed at where an older server published the first: whoever set it is told', async () => {
    const s = await site()
    const { key, page } = await offer(s)
    const until = inHours(5)
    await s.ok(
      await s.merge(s.people.editor, key, {
        at: inHours(2).toISOString(),
        until: until.toISOString(),
      }),
    )
    const time = await s.db.q
      .selectFrom('workspace')
      .select(['until_by', 'until_with'])
      .where('key', '=', key)
      .executeTakeFirstOrThrow()
    await run(s, after(inHours(2)))
    const { key: made } = await theSecond(s)
    const repo = new WorkspaceRepository(s.db)
    await repo.discard(((await repo.byKey(made)) as Workspace).id)
    await s.db.q
      .updateTable('workspace')
      .set({
        until_at: DbDate.toDb(until),
        until_by: time.until_by,
        until_with: time.until_with,
        until_pages: null,
        until_made: null,
      })
      .where('key', '=', key)
      .execute()
    await run(s, after(until))
    await run(s, after(until))
    const { items } = await s.people.editor.json<{
      items: Array<{ kind: string; reason?: string }>
    }>(`${API}/inbox`)
    expect(items.filter((i) => i.kind === 'cannot-publish')).toHaveLength(1)
    expect(await live(s, page)).toBe(true)
    expect(await secondOf(s)).toBeUndefined()
  })
})

describe(`a time to unpublish where a workflow covers the page (${dialectUnderTest})`, () => {
  test('is approved with the workspace, and the second needs no approval of its own', async () => {
    const s = await site(covering)
    const { key, page } = await offer(s, 'policy')
    const [at, until] = [inHours(2), inHours(5)]
    await s.send(key, { at: at.toISOString(), until: until.toISOString() })
    expect((await s.request(key)).request).toMatchObject({
      publishAt: at.toISOString(),
      until: until.toISOString(),
    })
    await s.approve(s.people.legal, key)
    expect((await viewOf(s, key)).until).toBe(until.toISOString())
    await run(s, after(at))
    const second = await theSecond(s)
    expect(second.goLive).toMatchObject({ state: 'scheduled', reason: null })
    expect((await run(s, after(until))).published).toEqual([second.key])
    expect(await live(s, page)).toBe(false)
  })

  test('lets the second be published early on the same approval, until it is opened to edit', async () => {
    const s = await site(covering)
    const { key, page } = await offer(s, 'policy')
    await s.send(key, { until: inHours(5).toISOString() })
    await s.approve(s.people.legal, key)
    expect(await live(s, page)).toBe(true)
    const second = await theSecond(s)
    await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${second.key}/unschedule`, {}))
    await s.ok(await s.merge(s.admin, second.key))
    expect(await live(s, page)).toBe(false)
  })

  test('is kept while it is held, and refused once passed until it is changed or taken off', async () => {
    const s = await site(covering)
    const { key, page } = await offer(s, 'policy')
    const until = inHours(5)
    await s.send(key, { until: until.toISOString(), hold: true })
    await s.approve(s.people.legal, key)
    const held = await viewOf(s, key, s.admin)
    expect(held.until).toBe(until.toISOString())
    const earlier = await s.merge(s.admin, key, { until: inHours(3).toISOString() })
    expect(await said(earlier)).toEqual([
      409,
      'An earlier time to unpublish needs a new approval: open it to change, and send it again.',
    ])
    await s.db.q
      .updateTable('workspace')
      .set({ until_at: DbDate.toDb(inHours(-1)) })
      .where('key', '=', key)
      .execute()
    expect(await said(await s.merge(s.admin, key))).toEqual([
      400,
      'Pick a time to unpublish in the future.',
    ])
    expect((await s.admin.call(`${V1}/document/${page}`)).status).toBe(404)
    await s.ok(await s.merge(s.admin, key, { until: inHours(4).toISOString() }))
    expect(await live(s, page)).toBe(true)
    expect((await theSecond(s)).goLive).toMatchObject({ state: 'scheduled', reason: null })
  })

  test('taken off, it is published on its approval and stays up', async () => {
    const s = await site(covering)
    const { key, page } = await offer(s, 'policy')
    await s.send(key, { until: inHours(5).toISOString(), hold: true })
    await s.approve(s.people.legal, key)
    await s.ok(await s.merge(s.admin, key, { until: null }))
    expect(await live(s, page)).toBe(true)
    expect(await secondOf(s)).toBeUndefined()
  })
})
