/**
 * Story 850: a member group renamed while workspaces wait. What each holds follows the name, and
 * none looks changed, in conflict or in need of approval again.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { MediaAccessRepository, PublicAccessRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { make, releaseCall } from './support/releases.ts'
import { undone } from './support/undone.ts'
import { API, closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

const inHours = (n: number) => new Date(Date.now() + n * 3600_000)
const after = (at: Date) => new Date(at.getTime() + 1000)
const run = (s: Site, now: Date) => s.admin.server.runScheduledWorkspaces(now)

/** A page for Subscribers in Main, and what the tests ask of it. */
async function ruled(typeAlias = 'note') {
  const s = await site()
  const groups = new Map<string, string>()
  for (const name of ['Subscribers', 'Gold', 'Staff']) {
    const made = await s.ok(await s.call(s.admin, 'POST', `${V1}/member-group`, { name }), 201)
    groups.set(name, made.headers.get('umb-generated-resource') as string)
  }
  const login = await s.page('note', 'Login')
  const page = await s.page(typeAlias, 'Members')
  const rules = () => new PublicAccessRepository(s.db)
  const main = async (at = page) => (await rules().ruleOf(at))?.memberGroups ?? null
  const set = async (names: string[], workspace?: string, who: Harness = s.admin) => {
    const had = (await rules().ruleOf(page)) !== null
    const done = await s.call(
      who,
      had ? 'PUT' : 'POST',
      `${V1}/document/${page}/public-access`,
      {
        memberUserNames: [],
        memberGroupNames: names,
        loginDocument: { id: login },
        errorDocument: { id: login },
      },
      workspace,
    )
    expect(done.status, await done.clone().text()).toBeLessThan(300)
  }
  await set(['Subscribers'])
  const inWorkspace = async (workspace: string) =>
    (
      (await (
        await s.ok(
          await s.call(
            s.people.editor,
            'GET',
            `${V1}/document/${page}/public-access`,
            undefined,
            workspace,
          ),
        )
      ).json()) as { groups: Array<{ name: string }> }
    ).groups.map((g) => g.name)
  const rename = async (from: string, to: string) =>
    s.ok(await s.call(s.admin, 'PUT', `${V1}/member-group/${groups.get(from)}`, { name: to }))
  const listing = async (workspace: string) =>
    (await s.people.editor.json<Record<string, unknown>>(`${WORKSPACES}/${workspace}/publish`)) as {
      conflicts: unknown[]
    } & Record<string, unknown>
  return { s, page, set, main, inWorkspace, rename, listing }
}

const schedule = (s: Site, key: string, at: Date, more: object = {}) =>
  s.call(s.admin, 'POST', `${WORKSPACES}/${key}/publish`, { at: at.toISOString(), ...more })

describe(`a member group renamed while workspaces are open (${dialectUnderTest}, story 850)`, () => {
  test('access set in one follows, and publishes with no conflict; one that set none changes nothing', async () => {
    const { s, page, set, main, inWorkspace, rename, listing } = await ruled()
    const more = await s.workspace('More', [])
    await set(['Subscribers', 'Gold'], more, s.people.editor)
    const other = await s.workspace('Other', [[page, 'Members reworded']])
    const before = { more: await listing(more), other: await listing(other) }

    await rename('Subscribers', 'Readers')
    expect(await main()).toEqual(['Readers'])
    expect((await inWorkspace(more)).sort()).toEqual(['Gold', 'Readers'])
    const named = (value: unknown) => JSON.stringify(value).replaceAll('Subscribers', 'Readers')
    expect((await listing(more)).conflicts).toEqual([])
    expect(named(await listing(other))).toBe(named(before.other))
    expect(before.more.conflicts).toEqual([])

    await s.ok(await s.merge(s.admin, other))
    expect(await main()).toEqual(['Readers'])
    await s.ok(await s.merge(s.admin, more))
    expect(await main()).toEqual(['Gold', 'Readers'])
  })

  test('one approved and waiting is published on its approval', async () => {
    const { s, page, set, main, rename } = await ruled('policy')
    const key = await s.workspace('Gold too', [[page, 'Members reworded']])
    await set(['Subscribers', 'Gold'], key, s.people.editor)
    await s.send(key)
    await s.approve(s.people.legal, key, { hold: true })
    expect((await s.viewOf(key)).approvedAt).not.toBeNull()

    await rename('Subscribers', 'Readers')
    expect((await s.viewOf(key)).approvedAt).not.toBeNull()
    await s.ok(await s.merge(s.people.editor, key))
    expect(await main()).toEqual(['Gold', 'Readers'])
  })

  test('one that no longer holds what was approved still doesn’t', async () => {
    const { s, page, set, rename } = await ruled('policy')
    const key = await s.workspace('Changed since', [[page, 'Members reworded']])
    await set(['Subscribers', 'Gold'], key, s.people.editor)
    await s.send(key)
    await s.approve(s.people.legal, key, { hold: true })
    await s.db.q
      .updateTable('workspace_request')
      .set({ approved_holds: 'something else' })
      .where('approved_holds', 'is not', null)
      .execute()
    await rename('Subscribers', 'Readers')
    expect((await s.merge(s.people.editor, key)).status).toBe(409)
  })

  test('scheduled and in a release, each goes live at its time', async () => {
    const { s, set, main, rename } = await ruled()
    const one = await s.workspace('One', [])
    await set(['Subscribers', 'Gold'], one, s.people.editor)
    const at = inHours(2)
    await s.ok(await schedule(s, one, at))
    const memo = await s.page('note', 'Memo')
    const two = await s.workspace('Two', [[memo, 'Memo new']])
    const release = await make(s, s.people.editor, 'Launch', [two])
    const then = inHours(4)
    await s.ok(
      await releaseCall(s, s.people.editor, 'POST', `${release.key}/publish`, {
        at: then.toISOString(),
      }),
    )

    await rename('Subscribers', 'Readers')
    expect((await s.viewOf(one)).goLive).toMatchObject({ state: 'scheduled', reason: null })
    expect((await run(s, after(at))).published).toEqual([one])
    expect(await main()).toEqual(['Gold', 'Readers'])
    await rename('Gold', 'Premium')
    expect((await run(s, after(then))).published).toEqual([release.key])
    expect(await main()).toEqual(['Premium', 'Readers'])
  })

  test('what two scheduled settled about access, a page’s and a folder’s, stays settled', async () => {
    const { s, set, main, rename } = await ruled()
    const made = await s.ok(
      await s.call(s.admin, 'POST', `${V1}/media`, {
        mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Private' }],
      }),
      201,
    )
    const folder = made.headers.get('umb-generated-resource') as string
    const open = async (names: string[], workspace?: string) =>
      s.ok(
        await s.call(
          workspace ? s.people.editor : s.admin,
          'PUT',
          `${API}/media-access/${folder}`,
          {
            rule: {
              publicRead: false,
              groups: names.map((name) => ({ name, read: true, write: false })),
              newRead: null,
              newWrite: null,
            },
          },
          workspace,
        ),
      )
    await open(['Subscribers'])
    const folderGroups = async () =>
      (await new MediaAccessRepository(s.db).byNodeKey(folder))?.groups.map((g) => g.name)
    const one = await s.workspace('One', [])
    await set(['Subscribers', 'Gold'], one, s.people.editor)
    await open(['Subscribers', 'Gold'], one)
    const two = await s.workspace('Two', [])
    await set(['Subscribers', 'Staff'], two, s.people.editor)
    await open(['Subscribers', 'Staff'], two)
    const [at, then] = [inHours(2), inHours(4)]
    await s.ok(await schedule(s, one, at))
    const asked = await schedule(s, two, then)
    expect(asked.status, await asked.clone().text()).toBe(409)
    const { conflicts } = (await asked.json()) as { conflicts: Array<{ id: string }> }
    expect(conflicts).toHaveLength(2)
    await s.ok(
      await schedule(s, two, then, {
        answers: Object.fromEntries(conflicts.map((c) => [c.id, 'mine'])),
      }),
    )

    await rename('Subscribers', 'Readers')
    await rename('Gold', 'Premium')
    expect((await s.viewOf(two)).goLive).toMatchObject({ state: 'scheduled', reason: null })
    expect((await run(s, after(at))).published).toEqual([one])
    expect(await main()).toEqual(['Premium', 'Readers'])
    expect(await folderGroups()).toEqual(['Premium', 'Readers'])
    expect((await run(s, after(then))).published).toEqual([two])
    expect(await main()).toEqual(['Readers', 'Staff'])
    expect(await folderGroups()).toEqual(['Readers', 'Staff'])
  })

  test('a page turned down stays turned down until it is changed', async () => {
    const { s, page, set, rename } = await ruled('policy')
    const key = await s.workspace('Turned down', [[page, 'Members reworded']])
    await set(['Subscribers', 'Gold'], key, s.people.editor)
    await s.send(key)
    await s.ok(
      await s.remote(s.people.legal, 'POST', `approvals/workspaces/${key}/mark`, {
        item: 'Members',
        mark: 'rejected',
        note: 'No',
      }),
    )
    await rename('Subscribers', 'Readers')
    const refused = await s.remote(
      s.people.legal,
      'POST',
      `approvals/workspaces/${key}/approve`,
      {},
    )
    expect(refused.status, await refused.clone().text()).toBeGreaterThanOrEqual(400)
  })

  test('undoing a change made before it gives the page back to the group by its new name', async () => {
    const { s, set, main, rename } = await ruled()
    const key = await s.workspace('Gold only', [])
    await set(['Gold'], key, s.people.editor)
    await s.ok(await s.merge(s.admin, key))
    expect(await main()).toEqual(['Gold'])
    await rename('Subscribers', 'Readers')
    await rename('Gold', 'Premium')
    const [change] = await s.db.q
      .selectFrom('content_transfer_run')
      .select('id')
      .where('name', '=', 'Gold only')
      .execute()
    await undone(s.admin, String(change?.id))
    expect(await main()).toEqual(['Readers'])
  })
})
