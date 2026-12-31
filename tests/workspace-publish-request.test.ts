/**
 * Story 1138: someone who may not publish all a workspace holds asks the people who may, choosing
 * the groups told. It is read only until one of them publishes it, sends it back, or its asker
 * withdraws it. docs/workspaces.md, "Request to publish".
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { UserGroupRepository, UserRepository, WorkspaceRepository } from '@crombolo/data'
import { inOne } from './support/change-only.ts'
import { dialectUnderTest } from './support/db.ts'
import { signInAsGroup, V1 } from './support/harness.ts'
import { allWaitingOnLocks, holdRow } from './support/held-row.ts'
import {
  askedView,
  askTo,
  declineAsk,
  groupLike,
  groupsFor,
  madeIn,
  requestsIn,
  theirs,
  withdrawAsk,
} from './support/publish-requests.ts'
import {
  API,
  closeSites,
  cover,
  type Site,
  site,
  sitesUndamaged,
  WORKSPACES,
} from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
afterEach(async () => {
  await sitesUndamaged()
  await closeSites()
}, 30_000)

type Group = NonNullable<Awaited<ReturnType<UserGroupRepository['byAlias']>>>

const inHours = (n: number) => new Date(Date.now() + n * 3600_000)
const after = (at: Date) => new Date(at.getTime() + 1000)
const said = async (response: Response) => {
  const { message, detail } = (await response.json()) as { message?: string; detail?: string }
  return [response.status, message ?? detail] as const
}

/** "Offer", the writer's, which edits Memo: only what a publisher may publish. */
async function offer(s: Site) {
  const memo = await s.page('note', 'Memo')
  return { memo, key: await theirs(s, 'Offer', [[memo, 'Memo new']]) }
}

/** Someone in these groups and no other, from here. */
async function moveTo(s: Site, who: Site['admin'], ...groups: Group[]) {
  const user = await s.keyOf(who)
  const { id: _, ...now } = await s.admin.json<Record<string, unknown>>(`${V1}/user/${user}`)
  await s.ok(
    await s.call(s.admin, 'PUT', `${V1}/user/${user}`, {
      ...now,
      userGroupIds: groups.map((g) => ({ id: g.key })),
    }),
  )
}

const names = async (s: Site, key: string, chosen = false) =>
  (await groupsFor(key, s.people.writer)).filter((g) => !chosen || g.chosen).map((g) => g.name)

const sharedWith = async (key: string, who: Site['admin']) =>
  (await who.json<{ groups: Array<{ name: string }> }>(`${WORKSPACES}/${key}/members`)).groups
    .map((g) => g.name)
    .sort((a, b) => a.localeCompare(b))

const keysOf = async (s: Site, key: string, ...wanted: string[]) =>
  (await groupsFor(key, s.people.writer)).filter((g) => wanted.includes(g.name)).map((g) => g.key)

describe(`a workspace asked to be published (${dialectUnderTest}, story 1138)`, () => {
  test('every group whose rights publish all of it is listed, each ticked, and no other', async () => {
    const s = await site()
    const { key } = await offer(s)
    await groupLike(s, 'editor', 'Web team')
    await groupLike(s, 'editor', 'No content', { sections: ['Umb.Section.Media'] } as never)
    expect(await names(s, key)).toEqual(['Administrators', 'Editors', 'Web team'])
    expect(await names(s, key, true)).toEqual(['Administrators', 'Editors', 'Web team'])
    expect(await askedView(key, s.people.writer)).toMatchObject({ mayAsk: true })
  })

  test('the groups a person took out stay out for them alone, and one made since is ticked', async () => {
    const s = await site()
    const { memo, key } = await offer(s)
    await s.ok(
      await askTo(s, key, s.people.writer, { groups: await keysOf(s, key, 'Editors') }),
      201,
    )
    await s.ok(await withdrawAsk(s, key, s.people.writer))
    await groupLike(s, 'editor', 'Web team')
    expect(await names(s, key, true)).toEqual(['Editors', 'Web team'])
    const second = await signInAsGroup(s.admin, 'writer', 'second@example.com')
    const other = await theirs(s, 'Other', [[memo, 'Memo other']], second)
    expect((await groupsFor(other, second)).every((g) => g.chosen)).toBe(true)
  })

  test('requested, it is read only, and in the inbox of the groups told and no other', async () => {
    const s = await site()
    const { memo, key } = await offer(s)
    await s.ok(
      await askTo(s, key, s.people.writer, {
        groups: await keysOf(s, key, 'Editors'),
        note: 'For Monday',
      }),
      201,
    )
    const shown = await askedView(key, s.people.writer)
    expect(shown).toMatchObject({
      sent: true,
      mayAsk: false,
      asks: {
        note: 'For Monday',
        groups: ['Editors'],
        by: { name: 'writer@example.com' },
        mayWithdraw: true,
        mayPublish: false,
        mayDecline: false,
      },
    })
    expect(await said(await s.edit(memo, 'Memo later', key, s.people.writer))).toEqual([
      409,
      "Requested, so it can't be changed.",
    ])
    for (const who of [s.people.editor, s.people.other])
      expect(await requestsIn(who)).toMatchObject([
        {
          state: 'waiting',
          workspace: { key, name: 'Offer' },
          by: { name: 'writer@example.com' },
          does: '1 page edited',
        },
      ])
    for (const who of [s.admin, s.people.writer, s.people.legal])
      expect(await requestsIn(who)).toEqual([])
  })

  test('someone in two of the groups told has it once; one who joins has it and one who leaves loses it', async () => {
    const s = await site()
    const { key } = await offer(s)
    const web = await groupLike(s, 'editor', 'Web team')
    await s.ok(await askTo(s, key, s.people.writer), 201)
    const editors = (await new UserGroupRepository(s.db).byAlias('editor')) as Group
    await moveTo(s, s.people.editor, editors, web)
    expect(await requestsIn(s.people.editor)).toHaveLength(1)
    await moveTo(s, s.people.legal, web)
    expect(await requestsIn(s.people.legal)).toHaveLength(1)
    const writers = (await new UserGroupRepository(s.db).byAlias('writer')) as Group
    await moveTo(s, s.people.editor, writers)
    expect(await requestsIn(s.people.editor)).toEqual([])
    expect((await s.people.editor.call(`${WORKSPACES}/${key}`)).status).toBe(404)
  })

  test('a request shares it with every group told, from then on', async () => {
    const s = await site()
    const web = await groupLike(s, 'editor', 'Web team')
    await groupLike(s, 'editor', 'Print team')
    const { memo, key } = await offer(s)
    const { editor, writer } = s.people
    const opens = async () => (await editor.call(`${WORKSPACES}/${key}`)).status
    const share = (group: Group) =>
      s.call(writer, 'POST', `${WORKSPACES}/${key}/groups`, { groupKey: group.key })
    await s.ok(await share(web))
    expect([await sharedWith(key, writer), await opens()]).toEqual([['Web team'], 404])

    const groups = await keysOf(s, key, 'Editors', 'Web team')
    await s.ok(await askTo(s, key, writer, { groups }), 201)
    expect(await sharedWith(key, writer)).toEqual(['Editors', 'Web team'])
    expect(await opens()).toBe(200)
    expect((await askedView(key, editor)).asks).toMatchObject({
      mayPublish: true,
      mayDecline: true,
      mayWithdraw: false,
      refusals: [],
    })
    expect((await s.people.legal.call(`${WORKSPACES}/${key}`)).status).toBe(404)
    expect((await s.edit(memo, 'Memo theirs', key, editor)).status).toBe(409)

    await s.ok(await withdrawAsk(s, key, writer))
    expect(await opens()).toBe(200)
    await s.ok(await s.edit(memo, 'Memo theirs', key, editor))
    await s.ok(await askTo(s, key, writer, { groups }), 201)
    await s.ok(await declineAsk(s, key, editor, 'Not yet'))
    expect([await sharedWith(key, writer), await opens()]).toEqual([['Editors', 'Web team'], 200])

    const editors = (await new UserGroupRepository(s.db).byAlias('editor')) as Group
    const audited = await s.db.q
      .selectFrom('audit_entry')
      .select('detail')
      .where('action', '=', 'Share')
      .where('entity_key', '=', key)
      .orderBy('id')
      .execute()
    expect(audited.map((entry) => entry.detail)).toEqual([
      `Shared with the group "Web team" (${web.key})`,
      `Shared with the group "Editors" (${editors.key})`,
    ])
  })

  test('its owner stops sharing it with a group told: they lose it, and its row in their inbox', async () => {
    const s = await site()
    const { key } = await offer(s)
    const { editor, writer } = s.people
    await s.ok(await askTo(s, key, writer), 201)
    expect(await requestsIn(editor)).toHaveLength(1)
    const editors = (await new UserGroupRepository(s.db).byAlias('editor')) as Group
    await s.ok(await s.call(writer, 'DELETE', `${WORKSPACES}/${key}/groups/${editors.key}`), 204)
    expect(await requestsIn(editor)).toEqual([])
    expect((await editor.call(`${WORKSPACES}/${key}`)).status).toBe(404)
    expect((await s.merge(editor, key)).status).toBe(404)
    expect((await askedView(key, writer)).asks?.groups).toContain('Editors')
  })

  test('a change with no workspace is shared with nobody: those told open it while it waits, whatever they may do by then', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const { editor, writer } = s.people
    const key = await inOne(s, 'Prices', [[memo, 'Memo new']], writer)
    const opens = async () =>
      Promise.all(
        ['', '/changes', '/publish', '/marks'].map(
          async (sub) => (await editor.call(`${WORKSPACES}/${key}${sub}`)).status,
        ),
      )
    // Whoever may do all it does opens it anyway (1148), and those told may, as they are asked.
    await s.ok(await askTo(s, key, writer), 201)
    const groups = new UserGroupRepository(s.db)
    const editors = (await groups.byAlias('editor')) as Group
    const { permissions } = (await groups.byAlias('writer')) as Group
    await groups.save({ ...editors, permissions })
    expect(await opens()).toEqual([200, 200, 200, 200])
    const shared = await s.db.q.selectFrom('workspace_group').selectAll().execute()
    expect(shared).toEqual([])
    await s.ok(await withdrawAsk(s, key, writer))
    expect(await opens()).toEqual([404, 404, 404, 404])
  })

  test('one of them publishes it as theirs, and whoever asked is told', async () => {
    const s = await site()
    const { memo, key } = await offer(s)
    await s.ok(await askTo(s, key, s.people.writer), 201)
    await s.ok(await s.merge(s.people.editor, key, { note: 'Looks good' }))
    expect(await s.inMain(memo)).toEqual({ body: 'Memo new', state: 'Published' })
    const { merged_by } = await s.db.q
      .selectFrom('workspace')
      .select('merged_by')
      .where('key', '=', key)
      .executeTakeFirstOrThrow()
    expect(merged_by).toBe(await s.keyOf(s.people.editor))
    for (const who of [s.people.editor, s.people.other, s.admin])
      expect(await requestsIn(who)).toEqual([])
    const [told, ...more] = await requestsIn(s.people.writer)
    expect(more).toEqual([])
    expect(told).toMatchObject({
      state: 'unread',
      outcome: 'published',
      note: 'Looks good',
      workspace: { key, name: 'Offer' },
      by: { name: 'editor@example.com' },
    })
    expect(s.emails.map((e) => [e.to[0]?.email, e.subject])).toContainEqual([
      'writer@example.com',
      'Offer was published',
    ])
    await s.ok(await s.call(s.people.writer, 'POST', `${API}/inbox/request/${told?.key}/read`), 204)
    expect(await requestsIn(s.people.writer)).toEqual([])
  })

  test('the times asked for are kept to, or changed by whoever publishes it', async () => {
    const s = await site()
    const { key } = await offer(s)
    const [at, later] = [inHours(2), inHours(4)]
    await s.ok(await askTo(s, key, s.people.writer, { at: at.toISOString() }), 201)
    expect((await askedView(key, s.people.editor)).asks?.publishAt).toBe(at.toISOString())
    // Asked, not scheduled: nothing goes live until someone who may publishes it.
    expect((await s.admin.server.runScheduledWorkspaces(after(at))).published).toEqual([])
    await s.ok(
      await s.merge(s.people.editor, key, { at: later.toISOString(), note: 'After lunch' }),
    )
    const shown = await askedView(key, s.people.writer)
    expect(shown.asks).toBeUndefined()
    expect(shown.goLive).toMatchObject({
      at: later.toISOString(),
      by: { name: 'editor@example.com' },
    })
    expect(await requestsIn(s.people.writer)).toMatchObject([
      { outcome: 'scheduled', goLiveAt: later.toISOString(), note: 'After lunch' },
    ])
  })

  test('given a time by one of them, it is theirs to change or take off, and published at it as them', async () => {
    const s = await site()
    const { editor, other, writer } = s.people
    const { memo, key } = await offer(s)
    await s.ok(await askTo(s, key, writer), 201)
    const [at, later] = [inHours(2), inHours(4)]
    await s.ok(await s.merge(editor, key, { at: at.toISOString() }))
    for (const who of [editor, other])
      expect((await askedView(key, who)).goLive?.at).toBe(at.toISOString())
    expect((await s.edit(memo, 'Memo later', key, editor)).status).toBe(409)
    await s.ok(await s.merge(editor, key, { at: later.toISOString() }))
    await s.ok(await s.call(editor, 'POST', `${WORKSPACES}/${key}/unschedule`))
    await s.ok(await s.merge(editor, key, { at: later.toISOString() }))
    expect((await s.admin.server.runScheduledWorkspaces(after(later))).published).toEqual([key])
    expect((await s.inMain(memo)).body).toBe('Memo new')
    const { merged_by } = await s.db.q
      .selectFrom('workspace')
      .select('merged_by')
      .where('key', '=', key)
      .executeTakeFirstOrThrow()
    expect(merged_by).toBe(await s.keyOf(editor))
  })

  test('published with no time given, it goes at the one asked for, or now where that has passed', async () => {
    const s = await site()
    const { key } = await offer(s)
    const at = inHours(2)
    await s.ok(await askTo(s, key, s.people.writer, { at: at.toISOString() }), 201)
    await s.ok(await s.merge(s.people.editor, key))
    expect((await askedView(key, s.people.writer)).goLive?.at).toBe(at.toISOString())
    const page = await s.page('note', 'Card')
    const other = await theirs(s, 'Late', [[page, 'Card new']])
    await s.ok(await askTo(s, other, s.people.writer, { at: at.toISOString() }), 201)
    await s.db.q
      .updateTable('workspace_request')
      .set({ publish_at: '2020-01-01 00:00:00' })
      .where('state', '=', 'waiting')
      .execute()
    await s.ok(await s.merge(s.people.editor, other))
    expect((await s.inMain(page)).body).toBe('Card new')
  })

  test('the time to unpublish it was asked with is given as whoever publishes it', async () => {
    const s = await site()
    const key = await theirs(s, 'Sale', [])
    await madeIn(s, key, 'Summer', s.people.writer)
    const until = inHours(5)
    await s.ok(await askTo(s, key, s.people.writer, { until: until.toISOString() }), 201)
    expect((await askedView(key, s.people.editor)).until).toBe(until.toISOString())
    await s.ok(await s.merge(s.people.editor, key))
    const second = await new WorkspaceRepository(s.db).timed()
    expect(second.map((w) => [w.goLive?.at.toISOString(), w.goLive?.by])).toEqual([
      [until.toISOString(), await s.keyOf(s.people.editor)],
    ])
  })

  test('sent back with a note, it is editable again and the note is told to whoever asked', async () => {
    const s = await site()
    const { memo, key } = await offer(s)
    await s.ok(await askTo(s, key, s.people.writer), 201)
    await s.ok(await declineAsk(s, key, s.people.editor, 'Wrong price'))
    await s.ok(await s.edit(memo, 'Memo right', key, s.people.writer))
    expect(await askedView(key, s.people.writer)).toMatchObject({ sent: false, mayAsk: true })
    expect(await requestsIn(s.people.editor)).toEqual([])
    expect(await requestsIn(s.people.writer)).toMatchObject([
      { outcome: 'sent-back', note: 'Wrong price', by: { name: 'editor@example.com' } },
    ])
    expect(s.emails.at(-1)).toMatchObject({ subject: 'Offer was sent back' })
    expect(s.emails.at(-1)?.text).toContain('Wrong price')
  })

  test('withdrawn by whoever asked and nobody else, it leaves every inbox', async () => {
    const s = await site()
    const { memo, key } = await offer(s)
    await s.ok(await askTo(s, key, s.people.writer), 201)
    expect((await withdrawAsk(s, key, s.people.editor)).status).toBe(403)
    await s.ok(await withdrawAsk(s, key, s.people.writer))
    await s.ok(await s.edit(memo, 'Memo again', key, s.people.writer))
    for (const who of [s.people.editor, s.people.writer, s.admin])
      expect(await requestsIn(who)).toEqual([])
    expect((await declineAsk(s, key, s.people.editor, 'Late')).status).toBe(409)
  })

  test('it can’t be asked with no group, one that may not publish it, or by someone who may', async () => {
    const s = await site()
    const { memo, key } = await offer(s)
    expect(await said(await askTo(s, key, s.people.writer, { groups: [] }))).toEqual([
      400,
      'Choose a group.',
    ])
    const legal = (await new UserGroupRepository(s.db).byAlias('legal')) as Group
    expect(await said(await askTo(s, key, s.people.writer, { groups: [legal.key] }))).toEqual([
      409,
      '"legal" may not publish all of it.',
    ])
    const own = await theirs(s, 'Own', [[memo, 'Memo own']], s.people.editor)
    expect(await said(await askTo(s, own, s.people.editor))).toEqual([
      409,
      'You may publish this yourself.',
    ])
    expect((await askedView(own, s.people.editor)).mayAsk).toBe(false)
    await s.ok(await askTo(s, key, s.people.writer), 201)
    expect(await said(await askTo(s, key, s.people.writer))).toEqual([
      409,
      'It was requested already.',
    ])
    expect((await s.call(s.people.writer, 'DELETE', `${WORKSPACES}/${key}`)).status).toBe(409)
  })

  test('where a workflow covers it, it is sent for approval and not asked for', async () => {
    const s = await site()
    const policy = await s.page('policy', 'Privacy')
    const key = await theirs(s, 'Terms', [[policy, 'Privacy new']])
    expect((await askedView(key, s.people.writer)).mayAsk).toBe(false)
    expect((await askTo(s, key, s.people.writer)).status).toBe(409)
  })

  test('someone told whose rights went while it waits can’t publish it, and is told why', async () => {
    const s = await site()
    const { memo, key } = await offer(s)
    await s.ok(await askTo(s, key, s.people.writer), 201)
    const groups = new UserGroupRepository(s.db)
    const editors = (await groups.byAlias('editor')) as Group
    const writers = (await groups.byAlias('writer')) as Group
    await groups.save({ ...editors, permissions: writers.permissions })
    const { asks } = await askedView(key, s.people.editor)
    expect(asks).toMatchObject({ mayPublish: false, mayDecline: false })
    expect(asks?.refusals.length).toBeGreaterThan(0)
    expect((await s.merge(s.people.editor, key)).status).toBe(403)
    expect((await declineAsk(s, key, s.people.editor, 'No')).status).toBe(403)
    expect((await s.inMain(memo)).body).toBe('Memo first')
    await s.ok(await s.merge(s.admin, key))
    expect((await s.inMain(memo)).body).toBe('Memo new')
  })

  test('a workflow made to cover it while it waits stops it being published', async () => {
    const s = await site()
    const { key } = await offer(s)
    await s.ok(await askTo(s, key, s.people.writer), 201)
    await cover(s, 'note', 'Notes review')
    expect((await s.merge(s.people.editor, key)).status).toBe(409)
    await s.ok(await declineAsk(s, key, s.people.editor, 'It needs approval now'))
  })

  test('a change with no workspace is asked for, published and sent back the same', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const key = await inOne(s, 'Prices', [[memo, 'Memo new']], s.people.writer)
    await s.ok(await askTo(s, key, s.people.writer, { note: 'Please' }), 201)
    expect(await requestsIn(s.people.editor)).toMatchObject([
      { workspace: { key, name: 'Prices', changeOnly: true } },
    ])
    await s.ok(await declineAsk(s, key, s.people.editor, 'Not yet'))
    expect(await requestsIn(s.people.writer)).toMatchObject([{ note: 'Not yet' }])
    await s.ok(await askTo(s, key, s.people.writer), 201)
    await s.ok(await s.merge(s.people.editor, key))
    expect((await s.inMain(memo)).body).toBe('Memo new')
  })

  test('someone deleted leaves nothing of the groups they took out', async () => {
    const s = await site()
    const { key } = await offer(s)
    await s.ok(
      await askTo(s, key, s.people.writer, { groups: await keysOf(s, key, 'Editors') }),
      201,
    )
    const kept = () => s.db.q.selectFrom('publish_request_choice').selectAll().execute()
    expect(await kept()).toHaveLength(1)
    await new UserRepository(s.db).delete(await s.keyOf(s.people.writer))
    expect(await kept()).toEqual([])
  })
})

describe(`a request ended by two at once (${dialectUnderTest}, story 1138)`, () => {
  const race = async (
    s: Site,
    key: string,
    ...work: Array<() => Promise<Response>>
  ): Promise<number[]> => {
    const held = await holdRow('SELECT id FROM workspace_request WHERE state = $1 FOR UPDATE', [
      'waiting',
    ])
    try {
      const all = work.map((one) => one())
      await allWaitingOnLocks(s.db, all)
      await held.letGo()
      return (await Promise.all(all)).map((r) => r.status).sort()
    } finally {
      await held.letGo()
      expect((await askedView(key, s.admin)).asks).toBeUndefined()
    }
  }

  test.skipIf(dialectUnderTest !== 'postgres')(
    'two publishers: one publishes it, and it is told once',
    async () => {
      const s = await site()
      const { memo, key } = await offer(s)
      await s.ok(await askTo(s, key, s.people.writer), 201)
      const [first, second] = await race(
        s,
        key,
        () => s.merge(s.people.editor, key),
        () => s.merge(s.people.other, key),
      )
      expect(first).toBe(200)
      expect(second).toBeGreaterThanOrEqual(400)
      expect((await s.inMain(memo)).body).toBe('Memo new')
      expect(await requestsIn(s.people.writer)).toHaveLength(1)
    },
  )

  test.skipIf(dialectUnderTest !== 'postgres')(
    'published against withdrawn: one of the two happens, whole',
    async () => {
      const s = await site()
      const { memo, key } = await offer(s)
      await s.ok(await askTo(s, key, s.people.writer), 201)
      const [first] = await race(
        s,
        key,
        () => s.merge(s.people.editor, key),
        () => withdrawAsk(s, key, s.people.writer),
      )
      expect(first).toBe(200)
      const { state } = await askedView(key, s.people.writer)
      expect((await s.inMain(memo)).body).toBe(state === 'published' ? 'Memo new' : 'Memo first')
      expect(await requestsIn(s.people.writer)).toHaveLength(state === 'published' ? 1 : 0)
    },
  )
})
