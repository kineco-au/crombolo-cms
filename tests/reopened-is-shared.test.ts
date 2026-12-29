/**
 * Story 1072: work reopened by an undo is shared with whoever was in the workspace it was
 * published from, and with nobody who could not open all of it.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { UserGroupRepository, UserRepository, WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { make, releaseCall } from './support/releases.ts'
import { API, closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
afterEach(closeSites)

const share = async (s: Site, key: string, who: Harness | { group: string }) => {
  const asked =
    'group' in who
      ? { path: 'groups', body: { groupKey: (await groupOf(s, who.group)).key } }
      : { path: 'members', body: { userKey: await s.keyOf(who) } }
  await s.ok(
    await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/${asked.path}`, asked.body),
  )
}
const groupOf = async (s: Site, alias: string) => {
  const found = await new UserGroupRepository(s.db).byAlias(alias)
  if (!found) throw new Error(`There is no group ${alias}.`)
  return found
}
const newest = async (s: Site) =>
  (await s.admin.json<{ items: Array<{ id: string }> }>(`${API}/changes?skip=0&take=1`)).items[0]
    ?.id as string

interface Undone {
  workspace: string
  shared: string[]
}
/** The newest change undone by someone, its work reopened. */
const undone = async (s: Site, who: Harness) =>
  (await (
    await s.ok(
      await s.call(who, 'POST', `${API}/changes/${await newest(s)}/revert`, {
        toWorkspace: true,
        name: 'Again',
      }),
    )
  ).json()) as Undone

const opens = async (s: Site, who: Harness, key: string) =>
  (await s.call(who, 'GET', `${WORKSPACES}/${key}`)).status === 200
const stands = async (s: Site, key: string) => {
  const found = await new WorkspaceRepository(s.db).byKey(key)
  if (!found) throw new Error('It was not reopened.')
  return found
}
/** Someone who signs in as an API client does. */
const client = async (s: Site) => {
  const robot = await signInAsGroup(s.admin, 'admin', 'robot@example.com')
  await s.db.q
    .updateTable('user_account')
    .set({ kind: 1 })
    .where('key', '=', await s.keyOf(robot))
    .execute()
  return robot
}

/** One published with another person and a group in it, open for every editor to look at. */
async function published(s: Site) {
  const memo = await s.page('note', 'Memo')
  const key = await s.workspace('Spring', [[memo, 'Memo new']])
  await share(s, key, s.people.other)
  await share(s, key, { group: 'legal' })
  await s.ok(
    await s.call(s.people.editor, 'PATCH', `${WORKSPACES}/${key}`, { visibility: 'editors' }),
  )
  await s.ok(await s.merge(s.people.editor, key))
  return memo
}

describe(`work reopened by an undo (${dialectUnderTest}, story 1072)`, () => {
  test('undone by an administrator, is shared with everyone who had it', async () => {
    const s = await site()
    const memo = await published(s)
    const { workspace, shared } = await undone(s, s.admin)
    const [me, editor, other] = [
      await s.keyOf(s.admin),
      await s.keyOf(s.people.editor),
      await s.keyOf(s.people.other),
    ]
    expect(await stands(s, workspace)).toMatchObject({
      ownerKey: me,
      memberKeys: expect.arrayContaining([editor, other]),
      groupKeys: [(await groupOf(s, 'legal')).key],
      visibility: 'editors',
    })
    for (const who of [s.people.editor, s.people.other, s.people.legal])
      expect(await opens(s, who, workspace)).toBe(true)
    await s.ok(await s.edit(memo, 'Memo later', workspace, s.people.other))
    const said = shared.join(' ')
    for (const name of ['editor@example.com', 'other@example.com', 'the group legal'])
      expect(said).toContain(name)

    const { items } = await s.admin.json<{
      items: Array<{ action: string; entityKey: string | null; detail: string }>
    }>(`${API}/audit?skip=0&take=50`)
    const told = items.filter((i) => i.entityKey === workspace).map((i) => i.detail)
    for (const key of [editor, other]) expect(told).toContain(`Shared with ${key}`)
    expect(told.join(' ')).not.toContain('other@example.com')
  })

  test('undone by its owner, is theirs, and nobody is in it twice', async () => {
    const s = await site()
    await published(s)
    const { workspace } = await undone(s, s.people.editor)
    expect(await stands(s, workspace)).toMatchObject({
      ownerKey: await s.keyOf(s.people.editor),
      memberKeys: [await s.keyOf(s.people.other)],
    })
  })

  test('undone by an API client, belongs to whoever owned it, who can share it', async () => {
    const s = await site()
    await published(s)
    const robot = await client(s)
    const { workspace, shared } = await undone(s, robot)
    const now = await stands(s, workspace)
    expect(now.ownerKey).toBe(await s.keyOf(s.people.editor))
    expect(now.memberKeys).toContain(await s.keyOf(robot))
    expect(shared[0]).toContain('editor@example.com')
    await share(s, workspace, s.people.brand)
    expect(await opens(s, s.people.brand, workspace)).toBe(true)
  })

  test('leaves out who has gone or is disabled, and a group that has', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const key = await s.workspace('Spring', [[memo, 'Memo new']])
    for (const who of [s.people.other, s.people.writer, s.people.brand]) await share(s, key, who)
    await share(s, key, { group: 'legal' })
    await s.ok(await s.merge(s.people.editor, key))
    const users = new UserRepository(s.db)
    await users.delete(await s.keyOf(s.people.other))
    await users.setApproved([await s.keyOf(s.people.writer), await s.keyOf(s.people.editor)], false)
    await new UserGroupRepository(s.db).delete((await groupOf(s, 'legal')).key)
    const brand = await s.keyOf(s.people.brand)
    expect(await stands(s, (await undone(s, s.admin)).workspace)).toMatchObject({
      memberKeys: [brand],
      groupKeys: [],
      visibility: 'members',
    })
  })

  test('its owner gone, undone by an API client, belongs to somebody else who had it', async () => {
    const s = await site()
    await published(s)
    await new UserRepository(s.db).setApproved([await s.keyOf(s.people.editor)], false)
    const { workspace } = await undone(s, await client(s))
    expect((await stands(s, workspace)).ownerKey).toBe(await s.keyOf(s.people.other))
  })

  for (const way of ['together', 'in a release'])
    test(`of several published ${way}, is shared with those in every one`, async () => {
      const s = await site()
      const [memo, news] = [await s.page('note', 'Memo'), await s.page('note', 'News')]
      const sale = await s.workspace('Sale', [[memo, 'Memo new']])
      const spring = await s.workspace('Spring', [[news, 'News new']])
      // In both by themselves, in both by a group and by themselves, and in one alone.
      for (const key of [sale, spring]) await share(s, key, s.people.other)
      await share(s, sale, { group: 'legal' })
      await share(s, spring, s.people.legal)
      await share(s, sale, s.people.writer)
      await share(s, spring, { group: 'brand' })
      if (way === 'together')
        await s.ok(
          await s.call(s.people.editor, 'POST', `${WORKSPACES}/publish`, {
            workspaces: [sale, spring],
          }),
        )
      else {
        const { key } = await make(s, s.people.editor, 'Launch', [sale, spring])
        await s.ok(await releaseCall(s, s.people.editor, 'POST', `${key}/publish`))
      }
      const { workspace, shared } = await undone(s, s.admin)
      const now = await stands(s, workspace)
      const people = [s.people.editor, s.people.other, s.people.legal]
      expect([...now.memberKeys].sort()).toEqual(
        (await Promise.all(people.map((who) => s.keyOf(who)))).sort(),
      )
      expect(now.groupKeys).toEqual([])
      for (const who of [s.people.writer, s.people.brand])
        expect(await opens(s, who, workspace)).toBe(false)
      expect(shared.join(' ')).not.toContain('writer')
    })

  test('of several nobody was in all of, stays with whoever undid it, who is told', async () => {
    const s = await site()
    const [memo, news] = [await s.page('note', 'Memo'), await s.page('note', 'News')]
    const sale = await s.workspace('Sale', [[memo, 'Memo new']])
    const spring = await s.workspace('Spring', [[news, 'News new']])
    await new WorkspaceRepository(s.db).setOwner(
      (await stands(s, spring)).id,
      await s.keyOf(s.people.other),
    )
    await s.ok(
      await s.call(s.admin, 'POST', `${WORKSPACES}/publish`, { workspaces: [sale, spring] }),
    )
    const { workspace, shared } = await undone(s, s.admin)
    expect((await stands(s, workspace)).memberKeys).toEqual([])
    expect(shared).toEqual([expect.stringContaining('nobody was in every workspace')])
  })

  test('says so where the workspaces it held can’t be told any more', async () => {
    const s = await site()
    const [memo, news] = [await s.page('note', 'Memo'), await s.page('note', 'News')]
    const sale = await s.workspace('Sale', [[memo, 'Memo new']])
    const spring = await s.workspace('Spring', [[news, 'News new']])
    await s.ok(
      await s.call(s.people.editor, 'POST', `${WORKSPACES}/publish`, {
        workspaces: [sale, spring],
      }),
    )
    await s.db.q
      .deleteFrom('content_event')
      .where('entity_type', '=', 'Workspace')
      .where('entity_key', '=', spring)
      .execute()
    const { workspace, shared } = await undone(s, s.admin)
    expect((await stands(s, workspace)).memberKeys).toEqual([])
    expect(shared).toEqual([expect.stringContaining('can’t be told')])
  })

  test('a change no workspace held is reopened as it was', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/document/${memo}`))
    const { workspace, shared } = await undone(s, s.admin)
    expect(shared).toEqual([])
    expect(await stands(s, workspace)).toMatchObject({ memberKeys: [], groupKeys: [] })
  })
})
