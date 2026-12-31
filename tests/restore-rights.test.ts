/** Story 1151: the Restore right alone reaches Main, by a change that holds the restore and nothing else. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { systemActor } from '@crombolo/content'
import { DocumentPermissions as D } from '@crombolo/core'
import { NodeRepository, UserGroupRepository, WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
afterEach(closeSites)

type Site = Awaited<ReturnType<typeof site>>
/** Someone in a group like the editors', with these verbs, and those of one page its own. */
async function person(
  s: Site,
  alias: string,
  permissions: readonly string[],
  own: { key: string; verbs: readonly string[] } | undefined = undefined,
): Promise<Harness> {
  const groups = new UserGroupRepository(s.db)
  const like = await groups.byAlias('editor')
  if (!like) throw new Error('There is no editor group.')
  const { id: _, ...editors } = like
  expect(
    await groups.save({
      ...editors,
      key: crypto.randomUUID(),
      alias,
      name: alias,
      permissions: [...permissions],
      granular: (own?.verbs ?? []).map((permission) => ({
        key: own?.key as string,
        permission,
        context: 'Document',
      })),
    } as never),
  ).toBe('saved')
  return signInAsGroup(s.admin, alias)
}
const deleted = async (s: Site, type = 'note', name = 'Note') => {
  const key = await s.page(type, name)
  await s.ok(await s.admin.put(`${V1}/document/${key}/move-to-recycle-bin`, {}))
  return key
}
const WAYS = {
  'the back office': (s: Site, who: Harness, key: string) =>
    s.call(who, 'PUT', `${V1}/recycle-bin/document/${key}/restore`, { target: null }),
  'the command line': (s: Site, who: Harness, key: string) =>
    s.remote(who, 'POST', `recycle-bin/${key}/restore`, {}),
}
const trashed = async (s: Site, key: string) => (await new NodeRepository(s.db).byKey(key))?.trashed
/** Moving pages is what restoring one asks. */
const ONLY = [
  D.Read,
  D.Create,
  D.Update,
  D.Move,
  'Umb.Document.PropertyValue.Read',
  D.PropertyValueWrite,
]
const on = (key: string, sub: string) => `${WORKSPACES}/${key}/${sub}`

const made = async (s: Site, who: Harness, key: string) => {
  const owner = systemActor('Somebody', { user: { id: await s.keyOf(who), name: 'Somebody' } })
  const done = await s.admin.server.restoring(owner, { kind: 'document', key }, { wait: true })
  expect(done.ok, JSON.stringify(done)).toBe(true)
  return (done as { change: { key: string } }).change.key
}

describe(`who may restore (${dialectUnderTest}, story 1151)`, () => {
  for (const [way, restore] of Object.entries(WAYS)) {
    test(`${way}: with the Restore right and no right to publish, and nobody asked`, async () => {
      const s = await site()
      const who = await person(s, 'restorers', ONLY)
      for (const type of ['note', 'policy']) {
        const key = await deleted(s, type, `A ${type}`)
        const answer = await s.ok(await restore(s, who, key))
        expect(await answer.json()).toMatchObject({ change: { name: `Restore A ${type}` } })
        expect(await trashed(s, key)).toBe(false)
        expect((await s.inMain(key)).state).not.toBe('Published')
      }
    })

    test(`${way}: refused without the Restore right, and nothing is made`, async () => {
      const s = await site()
      const who = await person(s, 'others', [D.Read, D.Create, D.Update, D.Publish])
      const key = await deleted(s)
      expect((await restore(s, who, key)).status).toBe(403)
      expect(await trashed(s, key)).toBe(true)
      const all = await new WorkspaceRepository(s.db).all()
      expect(all.filter((w) => w.state === 'open')).toEqual([])
    })

    test(`${way}: a page whose own permission leaves out Move is restored all the same`, async () => {
      const s = await site()
      const key = await deleted(s)
      const who = await person(s, 'restorers', ONLY, {
        key,
        verbs: [D.Read, D.Create],
      })
      await s.ok(await restore(s, who, key))
      expect(await trashed(s, key)).toBe(false)
    })
  }

  test('the change that waits is published with the right, and not without it', async () => {
    const s = await site()
    const who = await person(s, 'restorers', ONLY)
    const key = await deleted(s, 'policy')
    const change = await made(s, who, key)
    await s.ok(await s.merge(who, change))
    expect(await trashed(s, key)).toBe(false)

    const other = await person(s, 'others', [D.Read, D.Create, D.Update, D.Publish])
    const again = await deleted(s)
    const theirs = await made(s, other, again)
    const refused = await s.merge(other, theirs)
    expect(`${refused.status} ${await refused.text()}`).toMatch(/^40[39] .*You may not restore/)
    expect(await trashed(s, again)).toBe(true)
  })

  test('once it holds more, it is asked what any change is', async () => {
    const s = await site()
    const who = await person(s, 'restorers', ONLY)
    const other = await s.page('note', 'Other')
    const key = await deleted(s)
    const change = await made(s, who, key)
    await s.ok(await s.call(who, 'POST', on(change, 'editable'), {}))
    await s.ok(await s.edit(other, 'Other again', change, who))
    const refused = await s.merge(who, change)
    expect(`${refused.status} ${await refused.text()}`).toMatch(/^40[39] .*You can’t publish/)
    expect(await trashed(s, key)).toBe(true)
    expect((await s.inMain(other)).body).toBe('Other first')
  })
})
