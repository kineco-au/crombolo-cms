/**
 * Story 790: workspaces put together in a release, which says what it waits for and is published
 * as one change, or not at all.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  cromboloPlan,
  MIGRATION_STATE_KEY,
  migrate,
  UserGroupRepository,
  WorkspaceReleaseRepository,
} from '@crombolo/data'
import { STATE_SCHEDULED_CLASHES } from '../packages/data/src/schema/scheduled-clashes.ts'
import {
  DEVELOPER_REPORTS_REWIND,
  dialectUnderTest,
  EXTENSION_JOBS_REWIND,
  MEDIA_LANGUAGES_REWIND,
  migratedDb,
  SESSION_SIGNED_IN_WITH_REWIND,
  WORKSPACE_RELEASES_REWIND,
} from './support/db.ts'
import { type Harness, ORIGIN, V1 } from './support/harness.ts'
import { eventsOf, make, RELEASES, releaseCall, runs, show } from './support/releases.ts'
import { API, closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

/** A page no workflow covers and one Legal approves, each changed in a workspace of its own. */
async function two(s: Site) {
  const memo = await s.page('note', 'Memo')
  const terms = await s.page('policy', 'Terms')
  const sale = await s.workspace('Sale', [[memo, 'Memo new']])
  const legal = await s.workspace('Legal terms', [[terms, 'Terms new']])
  return { memo, terms, sale, legal }
}

/** Requests as a service account in the editors' group. */
async function serviceAccount(s: Site) {
  const editors = await new UserGroupRepository(s.db).byAlias('editor')
  const accounts = `${API}/service-accounts`
  const account = (await (
    await s.admin.post(accounts, { name: 'Importer', groupKeys: [editors?.key] })
  ).json()) as { key: string }
  const client = (await (await s.admin.post(`${accounts}/${account.key}/clients`, {})).json()) as {
    clientId: string
    secret: string
  }
  const answer = await s.admin.server.fetch(
    new Request(`${ORIGIN}${V1}/security/back-office/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: client.clientId,
        client_secret: client.secret,
      }).toString(),
    }),
  )
  const { access_token } = (await answer.json()) as { access_token: string }
  return (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    s.admin.server.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${access_token}`,
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
}

const text = async (response: Response, status: number) => {
  const said = await response.text()
  expect(response.status, said).toBe(status)
  return said
}

describe(`a release (${dialectUnderTest}, story 790)`, () => {
  test('is made with workspaces, renamed and deleted, which leaves them as they are', async () => {
    const s = await site()
    const { sale, memo } = await two(s)
    const made = await make(s, s.people.editor, 'January launch', [sale])
    expect(made).toMatchObject({
      name: 'January launch',
      state: 'ready',
      waiting: 0,
      workspaces: [{ key: sale, name: 'Sale', changes: 1, state: 'no-approval' }],
      mayPublish: true,
    })
    expect(
      await (await s.call(s.people.editor, 'GET', `${WORKSPACES}/${sale}`)).json(),
    ).toMatchObject({ release: { name: 'January launch' }, mayPublish: false })
    const renamed = await s.ok(
      await releaseCall(s, s.people.editor, 'PATCH', made.key, { name: 'Early launch' }),
    )
    expect(await renamed.json()).toMatchObject({ name: 'Early launch' })
    await s.ok(await releaseCall(s, s.people.editor, 'DELETE', made.key), 204)
    expect((await releaseCall(s, s.people.editor, 'GET', made.key)).status).toBe(404)
    await s.ok(await s.edit(memo, 'Memo later', sale))
    await s.ok(await s.merge(s.people.editor, sale))
    expect((await s.inMain(memo)).body).toBe('Memo later')
    expect((await eventsOf(s)).map((e) => e.kind)).toEqual([
      'release-made',
      'release-changed',
      'release-changed',
    ])
  })

  test('needs a name no other open one has, and one no longer than a name is', async () => {
    const s = await site()
    const made = await make(s, s.people.editor, 'January launch')
    expect(made).toMatchObject({ state: 'empty', workspaces: [] })
    const again = await releaseCall(s, s.people.other, 'POST', '', { name: ' january LAUNCH ' })
    expect(await text(again, 409)).toContain('is already used')
    for (const name of ['', '  ', 'x'.repeat(256), 5])
      await text(await releaseCall(s, s.people.editor, 'POST', '', { name }), 400)
    const other = await make(s, s.people.editor, 'Spring')
    await text(
      await releaseCall(s, s.people.editor, 'PATCH', other.key, { name: 'January launch' }),
      409,
    )
    await s.ok(await releaseCall(s, s.people.editor, 'DELETE', made.key), 204)
    await make(s, s.people.editor, 'January launch')
  })

  test('says what it waits for, holds each from being published alone, and publishes both at once', async () => {
    const s = await site()
    const { sale, legal, memo, terms } = await two(s)
    const made = await make(s, s.people.editor, 'January launch', [sale, legal])
    expect(made).toMatchObject({ state: 'waiting', waiting: 1 })
    expect(made.says).toEqual(['Legal terms: needs approval'])
    await s.send(legal)
    const waits = await show(s, s.people.editor, made.key)
    expect(waits.says[0]).toBe('Legal terms: waiting for Legal stage')
    const early = await releaseCall(s, s.people.editor, 'POST', `${made.key}/publish`)
    const refused = JSON.parse(await text(early, 409))
    expect(refused.message).toBe('Waiting for 1 workspace')
    expect(refused.blockers).toEqual(['Legal terms: waiting for Legal stage'])
    // Approved whole, it waits: the last approval publishes nothing.
    await s.approve(s.people.legal, legal)
    expect((await s.inMain(terms)).body).toBe('Terms first')
    expect(await s.viewOf(legal)).toMatchObject({ state: 'open', mayPublish: false })
    const at = new Date(Date.now() + 3600_000).toISOString()
    for (const alone of [
      await s.merge(s.people.editor, sale),
      await s.merge(s.people.editor, legal),
      await s.merge(s.admin, legal),
      await s.merge(s.people.editor, sale, { at }),
      await s.remote(s.people.editor, 'POST', `workspaces/${sale}/publish`, {}),
      await s.remote(s.people.editor, 'POST', `workspaces/${sale}/publish`, { at }),
      await s.remote(s.people.editor, 'POST', 'workspaces/publish', { workspaces: [sale, legal] }),
    ])
      expect(await text(alone, 409)).toContain('In release January launch')
    for (const more of [{}, { publishAt: at }]) {
      const asked = { workspace: sale, ...more }
      const byCode = await s.call(s.people.editor, 'POST', `${API}/publishing/workspace`, asked)
      expect(await byCode.text()).toContain('In release January launch')
    }
    expect((await s.inMain(memo)).body).toBe('Memo first')
    expect((await show(s, s.people.editor, made.key)).state).toBe('ready')
    const before = (await runs(s)).length
    await s.ok(await releaseCall(s, s.people.editor, 'POST', `${made.key}/publish`))
    expect((await s.inMain(memo)).body).toBe('Memo new')
    expect((await s.inMain(terms)).body).toBe('Terms new')
    const [change, ...more] = (await runs(s)).slice(before)
    expect(more).toEqual([])
    expect(String(change?.name)).toBe('January launch')
    const published = await show(s, s.people.editor, made.key)
    expect(published).toMatchObject({
      state: 'published',
      publishedBy: { name: 'editor@example.com' },
      change: String(change?.change_key),
    })
    for (const key of [sale, legal]) expect((await s.viewOf(key)).state).toBe('published')
    expect(await s.request(legal)).toMatchObject({ request: null })
    // Published, it is not changed, and its name is free again.
    for (const [method, path, body] of [
      ['PATCH', made.key, { name: 'Other' }],
      ['DELETE', made.key, undefined],
      ['POST', `${made.key}/publish`, {}],
      ['DELETE', `${made.key}/workspaces/${sale}`, undefined],
    ] as const)
      await text(await releaseCall(s, s.people.editor, method, path, body), 409)
    await make(s, s.people.editor, 'January launch')
    const raised = await s.db.q
      .selectFrom('content_event')
      .select(['kind'])
      .where('entity_type', '=', 'Workspace')
      .where('kind', 'like', '%merged%')
      .where('entity_key', 'in', [sale, legal])
      .execute()
    expect(raised).toHaveLength(2)
    expect((await eventsOf(s)).at(-2)?.kind).toBe('release-published')
  })

  test('sent back or withdrawn, one holds the release and leaves the others as they are', async () => {
    const s = await site()
    const { sale, legal, memo } = await two(s)
    const made = await make(s, s.people.editor, 'January launch', [sale, legal])
    await s.send(legal)
    await s.ok(
      await s.remote(s.people.legal, 'POST', `approvals/workspaces/${legal}/send-back`, {
        reason: 'Dates are wrong',
      }),
    )
    const back = await show(s, s.people.editor, made.key)
    expect(back.says).toEqual(['Legal terms: sent back'])
    expect(back.workspaces.find((w) => w.key === sale)?.state).toBe('no-approval')
    // Taken out, the rest goes without it.
    await s.ok(await releaseCall(s, s.people.editor, 'DELETE', `${made.key}/workspaces/${legal}`))
    await s.ok(await releaseCall(s, s.people.editor, 'POST', `${made.key}/publish`))
    expect((await s.inMain(memo)).body).toBe('Memo new')
    expect((await s.viewOf(legal)).state).toBe('open')
  })

  test('something in the way of one publishes none, and says which', async () => {
    const s = await site()
    const { sale, legal, memo, terms } = await two(s)
    const made = await make(s, s.people.editor, 'January launch', [sale, legal])
    await s.send(legal)
    await s.approve(s.people.legal, legal)
    await s.ok(await s.edit(memo, 'Memo main', undefined, s.admin))
    const refused = JSON.parse(
      await text(await releaseCall(s, s.people.editor, 'POST', `${made.key}/publish`), 409),
    )
    expect(refused.blockers.join()).toContain('Sale: ')
    expect((await s.inMain(terms)).body).toBe('Terms first')
    expect((await show(s, s.people.editor, made.key)).state).toBe('ready')
  })

  test('tried out, it says so and publishes nothing', async () => {
    const s = await site()
    const { sale, memo } = await two(s)
    const made = await make(s, s.people.editor, 'January launch', [sale])
    await s.ok(
      await releaseCall(s, s.people.editor, 'POST', `${made.key}/publish`, { rehearse: true }),
    )
    expect((await s.inMain(memo)).body).toBe('Memo first')
    expect((await show(s, s.people.editor, made.key)).state).toBe('ready')
  })

  test('not even an administrator publishes one without its approval while it is in one', async () => {
    const s = await site()
    const { legal, terms } = await two(s)
    await s.send(legal)
    const made = await make(s, s.admin, 'January launch', [legal])
    const held = await s.call(s.admin, 'POST', `${WORKSPACES}/${legal}/without-approval`, {
      reason: 'Urgent',
    })
    expect(await text(held, 409)).toContain('In release January launch')
    await s.ok(await releaseCall(s, s.admin, 'DELETE', `${made.key}/workspaces/${legal}`))
    expect((await s.inMain(terms)).body).toBe('Terms first')
  })
})

describe(`one workspace, one release (${dialectUnderTest}, story 790)`, () => {
  test('one in another is refused, and nothing is made', async () => {
    const s = await site()
    const { sale, legal } = await two(s)
    await make(s, s.people.editor, 'January launch', [sale])
    const refused = await releaseCall(s, s.people.editor, 'POST', '', {
      name: 'Spring',
      workspaces: [legal, sale],
    })
    expect(await text(refused, 409)).toContain('In release January launch')
    const { items } = (await (
      await s.ok(await releaseCall(s, s.people.editor, 'GET', ''))
    ).json()) as { items: Array<{ name: string }> }
    expect(items.map((r) => r.name)).toEqual(['January launch'])
    expect(await s.viewOf(legal)).not.toHaveProperty('release')
  })

  test('two that take it at once: the database gives it to one', async () => {
    const s = await site()
    const { sale } = await two(s)
    const row = await s.db.q
      .selectFrom('workspace')
      .select('id')
      .where('key', '=', sale)
      .executeTakeFirstOrThrow()
    const one = await make(s, s.people.editor, 'One')
    const other = await make(s, s.people.editor, 'Other')
    const releases = new WorkspaceReleaseRepository(s.db)
    const ids = await Promise.all(
      [one, other].map(async (r) => (await releases.byKey(r.key))?.id as number),
    )
    const took = await Promise.all(ids.map((id) => releases.add(id, Number(row.id))))
    expect(took.filter(Boolean)).toHaveLength(1)
    // And through the routes, from both at once.
    await s.db.q.updateTable('workspace').set({ release_id: null }).execute()
    const answers = await Promise.all(
      [one, other].map((r) =>
        releaseCall(s, s.people.editor, 'POST', `${r.key}/workspaces`, { workspaces: [sale] }),
      ),
    )
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409])
  })

  test('two people making one of the same name at once make one', async () => {
    const s = await site()
    const answers = await Promise.all(
      [s.people.editor, s.people.other].map((who) =>
        releaseCall(s, who, 'POST', '', { name: 'January launch' }),
      ),
    )
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409])
  })

  test('published twice at once, it is published once', async () => {
    const s = await site()
    const { sale } = await two(s)
    const made = await make(s, s.people.editor, 'January launch', [sale])
    const before = (await runs(s)).length
    const answers = await Promise.all(
      [1, 2].map(() => releaseCall(s, s.people.editor, 'POST', `${made.key}/publish`)),
    )
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409])
    expect((await runs(s)).length - before).toBe(1)
  })
})

describe(`who sees and does what (${dialectUnderTest}, story 790)`, () => {
  test('someone not in a workspace sees whose it is, never its name or values', async () => {
    const s = await site()
    const { sale, legal, memo } = await two(s)
    const made = await make(s, s.people.editor, 'January launch', [sale, legal])
    const seen = await show(s, s.people.other, made.key)
    expect(seen.workspaces).toEqual([
      expect.objectContaining({ owner: 'editor@example.com', mayTakeOut: false }),
      expect.objectContaining({ owner: 'editor@example.com', mayTakeOut: false }),
    ])
    expect(seen.mayPublish).toBe(false)
    const everything = JSON.stringify(seen)
    for (const hidden of ['Sale', 'Legal terms', sale, legal, 'Memo'])
      expect(everything).not.toContain(hidden)
    expect(seen.says).toEqual(['editor@example.com’s workspace: needs approval'])
    // Nor by any refusal.
    for (const [method, path, body] of [
      ['DELETE', `${made.key}/workspaces/${sale}`, undefined],
      ['POST', `${made.key}/workspaces`, { workspaces: [sale] }],
      ['POST', `${made.key}/publish`, {}],
      ['POST', '', { name: 'Theirs', workspaces: [sale] }],
    ] as const) {
      const response = await releaseCall(s, s.people.other, method, path, body)
      expect(response.status).toBeGreaterThanOrEqual(403)
      expect(await response.text()).not.toMatch(/Sale|Legal terms|Memo/)
    }
    const listed = await (await releaseCall(s, s.people.other, 'GET', '')).text()
    expect(listed).not.toMatch(/Sale|Legal terms/)
    // Events hold keys, no names.
    expect(JSON.stringify(await eventsOf(s))).not.toMatch(/"Sale"|Legal terms/)
    expect((await s.inMain(memo)).body).toBe('Memo first')
  })

  test('someone who may not publish a workspace puts it in none', async () => {
    const s = await site()
    const { sale } = await two(s)
    await s.share(sale, s.people.writer)
    await text(
      await releaseCall(s, s.people.writer, 'POST', '', { name: 'Theirs', workspaces: [sale] }),
      403,
    )
    const made = await make(s, s.people.editor, 'January launch', [sale])
    await text(
      await releaseCall(s, s.people.writer, 'DELETE', `${made.key}/workspaces/${sale}`),
      403,
    )
    await text(await releaseCall(s, s.people.writer, 'POST', `${made.key}/publish`), 403)
    const { items } = (await (
      await s.ok(await releaseCall(s, s.people.writer, 'GET', 'workspaces'))
    ).json()) as { items: unknown[] }
    expect(items).toEqual([])
  })

  test('an administrator puts in one that is not theirs, and takes it out', async () => {
    const s = await site()
    const { sale } = await two(s)
    const made = await make(s, s.admin, 'January launch', [sale])
    expect(made.workspaces[0]).toMatchObject({ name: 'Sale', mayTakeOut: true })
    const left = await s.ok(
      await releaseCall(s, s.admin, 'DELETE', `${made.key}/workspaces/${sale}`),
    )
    expect(await left.json()).toMatchObject({ state: 'empty', workspaces: [] })
  })

  test('the audit log says who made, changed and published it', async () => {
    const s = await site()
    const { sale } = await two(s)
    const made = await make(s, s.people.editor, 'January launch', [sale])
    await s.ok(await releaseCall(s, s.people.editor, 'POST', `${made.key}/publish`))
    const rows = await s.db.q
      .selectFrom('audit_entry')
      .select(['action', 'entity_type'])
      .where('entity_type', '=', 'Release')
      .execute()
    expect(rows.map((r) => r.action).sort()).toEqual(['Made', 'Publish'])
  })
})

/** Two workspaces with the same field of one page changed apart. */
async function apart(s: Site, typeAlias = 'note') {
  const home = await s.page(typeAlias, 'Home')
  const spring = await s.workspace('Spring sale', [[home, 'Home spring']])
  const pricing = await s.workspace('New pricing', [[home, 'Home pricing']])
  return { home, spring, pricing }
}

const inWorkspace = async (s: Site, who: Harness, page: string, workspace: string) => {
  const doc = (await (
    await s.ok(await s.call(who, 'GET', `${V1}/document/${page}`, undefined, workspace))
  ).json()) as { values: Array<{ alias: string; value: unknown }> }
  return doc.values.find((v) => v.alias === 'body')?.value
}

interface Looked {
  conflicts: Array<{
    id: string
    name: string
    what?: string
    sides: Array<{ workspace?: { key: string }; value?: unknown; mayTake: boolean; again: boolean }>
  }>
}

describe(`conflicts between its workspaces (${dialectUnderTest}, story 790)`, () => {
  test('are named before anything is written, and settled as it is made', async () => {
    const s = await site()
    const { home, spring, pricing } = await apart(s)
    const asked = { name: 'January launch', workspaces: [spring, pricing] }
    const { conflicts } = (await (
      await s.ok(await releaseCall(s, s.people.editor, 'POST', '', { ...asked, check: true }))
    ).json()) as Looked
    expect(conflicts).toEqual([expect.objectContaining({ name: 'Home', what: 'Body' })])
    expect(conflicts[0]?.sides.map((side) => side.value)).toEqual(['Home spring', 'Home pricing'])
    expect(await inWorkspace(s, s.people.editor, home, pricing)).toBe('Home pricing')
    const made = (await (
      await s.ok(
        await releaseCall(s, s.people.editor, 'POST', '', {
          ...asked,
          settle: { [conflicts[0]?.id as string]: spring },
        }),
        201,
      )
    ).json()) as { key: string; state: string }
    expect(made.state).toBe('ready')
    expect(await inWorkspace(s, s.people.editor, home, pricing)).toBe('Home spring')
    await s.ok(await releaseCall(s, s.people.editor, 'POST', `${made.key}/publish`))
    expect((await s.inMain(home)).body).toBe('Home spring')
  })

  test('left unsettled, they hold the release until they are', async () => {
    const s = await site()
    const { home, spring, pricing } = await apart(s)
    const made = await make(s, s.people.editor, 'January launch', [spring, pricing])
    expect(made).toMatchObject({ state: 'conflict' })
    expect(made.says).toEqual(['Spring sale and New pricing both change Home: Body'])
    await text(await releaseCall(s, s.people.editor, 'POST', `${made.key}/publish`), 409)
    const settled = await s.ok(
      await releaseCall(s, s.people.editor, 'POST', `${made.key}/settle`, {
        settle: { [made.conflicts[0]?.id as string]: pricing },
      }),
    )
    expect(await settled.json()).toMatchObject({ state: 'ready', conflicts: [] })
    await s.ok(await releaseCall(s, s.people.editor, 'POST', `${made.key}/publish`))
    expect((await s.inMain(home)).body).toBe('Home pricing')
  })

  test('one that comes up later, as a workspace goes on being changed, holds it too', async () => {
    const s = await site()
    const { home, spring } = await apart(s)
    const memo = await s.page('note', 'Memo')
    const other = await s.workspace('Footer', [[memo, 'Memo new']])
    const made = await make(s, s.people.editor, 'January launch', [spring, other])
    expect(made.state).toBe('ready')
    await s.ok(await s.edit(home, 'Home footer', other))
    const later = await show(s, s.people.editor, made.key)
    expect(later.says).toEqual(['Spring sale and Footer both change Home: Body'])
    await text(await releaseCall(s, s.people.editor, 'POST', `${made.key}/publish`), 409)
    const at = new Date(Date.now() + 3600_000).toISOString()
    await text(await releaseCall(s, s.people.editor, 'POST', `${made.key}/publish`, { at }), 409)
    const settle = { [later.conflicts[0]?.id as string]: spring }
    await s.ok(await releaseCall(s, s.people.editor, 'POST', `${made.key}/settle`, { settle }))
    expect((await show(s, s.people.editor, made.key)).state).toBe('ready')
    expect(await inWorkspace(s, s.people.editor, home, other)).toBe('Home spring')
    expect(await inWorkspace(s, s.people.editor, memo, other)).toBe('Memo new')
  })

  test('taking one away from an approved workspace, it needs approval again', async () => {
    const s = await site()
    const { home, spring, pricing } = await apart(s, 'policy')
    const made = await make(s, s.people.editor, 'January launch', [spring, pricing])
    await s.send(pricing)
    await s.approve(s.people.legal, pricing)
    const before = await show(s, s.people.editor, made.key)
    const [conflict] = before.conflicts
    expect(conflict?.sides.map((side) => side.again)).toEqual([true, false])
    const settled = await s.ok(
      await releaseCall(s, s.people.editor, 'POST', `${made.key}/settle`, {
        settle: { [conflict?.id as string]: spring },
      }),
    )
    const after = (await settled.json()) as { workspaces: Array<{ key: string; state: string }> }
    expect(after.workspaces.find((w) => w.key === pricing)?.state).toBe('needs-approval')
    expect(await inWorkspace(s, s.people.editor, home, pricing)).toBe('Home spring')
  })

  test('are settled only by someone who may change the other workspace', async () => {
    const s = await site()
    const { home, spring } = await apart(s)
    const theirs = (
      (await (
        await s.ok(await s.call(s.people.other, 'POST', WORKSPACES, { name: 'Theirs' }), 201)
      ).json()) as { key: string }
    ).key
    await s.ok(await s.edit(home, 'Home theirs', theirs, s.people.other))
    const made = await make(s, s.people.other, 'January launch', [theirs])
    const looked = await releaseCall(s, s.people.editor, 'POST', `${made.key}/workspaces`, {
      workspaces: [spring],
      check: true,
    })
    const { conflicts } = (await looked.json()) as Looked
    // The other's value is not shown, and neither can be given.
    expect(JSON.stringify(conflicts)).not.toContain('Home theirs')
    expect(conflicts[0]?.sides.every((side) => !side.mayTake)).toBe(true)
    const refused = await releaseCall(s, s.people.editor, 'POST', `${made.key}/workspaces`, {
      workspaces: [spring],
      settle: { [conflicts[0]?.id as string]: spring },
    })
    expect(refused.status).toBe(403)
    expect((await show(s, s.people.other, made.key)).workspaces).toHaveLength(1)
    expect(await inWorkspace(s, s.people.other, home, theirs)).toBe('Home theirs')
  })

  test('a service account makes one and publishes it, and is told no name it may not know', async () => {
    const s = await site()
    const { memo, sale } = await two(s)
    const send = await serviceAccount(s)
    const refused = await send('POST', RELEASES, { name: 'Nightly', workspaces: [sale] })
    expect(refused.status).toBeGreaterThanOrEqual(403)
    expect(await refused.text()).not.toContain('Sale')

    const opened = await s.ok(await send('POST', WORKSPACES, { name: 'Imported' }), 201)
    const { key } = (await opened.json()) as { key: string }
    const inIt = { 'crombolo-workspace': key }
    const page = await send('GET', `${V1}/document/${memo}`, undefined, inIt)
    await s.ok(
      await send(
        'PUT',
        `${V1}/document/${memo}`,
        {
          template: null,
          values: [{ alias: 'body', culture: null, segment: null, value: 'Memo imported' }],
          variants: [{ culture: null, segment: null, name: 'Memo' }],
        },
        { ...inIt, 'if-match': page.headers.get('etag') as string },
      ),
    )
    const made = await s.ok(
      await send('POST', RELEASES, { name: 'Nightly', workspaces: [key] }),
      201,
    )
    const release = (await made.json()) as { key: string }
    const terms = await s.page('note', 'Hours')
    const hidden = await s.workspace('Secret hours', [[terms, 'Hours new']])
    await s.ok(
      await releaseCall(s, s.admin, 'POST', `${release.key}/workspaces`, { workspaces: [hidden] }),
    )
    const seen = await (await send('GET', `${RELEASES}/${release.key}`)).text()
    expect(seen).not.toContain('Secret hours')
    // It may publish the release only while it may publish all of it.
    const whole = await send('POST', `${RELEASES}/${release.key}/publish`, {})
    expect(whole.status).toBe(403)
    expect(await whole.text()).not.toContain('Secret hours')
    await s.ok(await releaseCall(s, s.admin, 'DELETE', `${release.key}/workspaces/${hidden}`))
    await s.ok(await send('POST', `${RELEASES}/${release.key}/publish`, {}))
    expect((await s.inMain(memo)).body).toBe('Memo imported')
    expect(await show(s, s.admin, release.key)).toMatchObject({ state: 'published' })
  })
})

describe(`the upgrade to releases (${dialectUnderTest}, story 790)`, () => {
  test('each group with Workspaces has Releases, once, and no other group has', async () => {
    const db = await migratedDb()
    try {
      const saved = new UserGroupRepository(db)
      for (const [alias, sections] of [
        ['editors', ['site', 'pages']],
        ['authors', ['site']],
        ['people', ['users']],
      ] as const)
        expect(
          await saved.save({
            key: crypto.randomUUID(),
            alias,
            name: alias,
            description: null,
            icon: null,
            sections: [...sections],
            languages: [],
            hasAccessToAllLanguages: true,
            sharedFields: false,
            startNodes: {
              document: { root: true, key: null },
              media: { root: false, key: null },
              element: { root: false, key: null },
              blueprint: { root: false, key: null },
            },
            permissions: [],
            granular: [],
          }),
        ).toBe('saved')
      for (const statement of [
        ...MEDIA_LANGUAGES_REWIND,
        ...EXTENSION_JOBS_REWIND,
        ...SESSION_SIGNED_IN_WITH_REWIND,
        ...DEVELOPER_REPORTS_REWIND,
        ...WORKSPACE_RELEASES_REWIND,
      ])
        await db.exec(statement)
      await db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
        STATE_SCHEDULED_CLASHES,
        MIGRATION_STATE_KEY,
      ])
      const holding = async (section: string) =>
        (
          await db.q
            .selectFrom('user_group_section')
            .select('user_group_id')
            .where('app_alias', '=', section)
            .orderBy('user_group_id')
            .execute()
        ).map((row) => Number(row.user_group_id))
      expect(await holding('releases')).toEqual([])
      const groups = await holding('site')
      expect(groups).toHaveLength(2)
      await migrate(db, cromboloPlan)
      expect(await holding('releases')).toEqual(groups)
    } finally {
      await db.close()
    }
  })
})
