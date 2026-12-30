/**
 * Story 1147: a workspace's change is there under one id from when the workspace is opened to after
 * it is undone, and says how it stands, to whoever may open the workspace. docs/changes.md.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, V1 } from './support/harness.ts'
import { make, releaseCall } from './support/releases.ts'
import { edited, type TwoCopies, twoCopies } from './support/two-copies.ts'
import { closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'
import { closeSites as closeOthers, workspaceSite } from './support/workspace-site.ts'

setDefaultTimeout(60_000)
const pairs: TwoCopies[] = []
afterEach(async () => {
  while (pairs.length > 0) await pairs.pop()?.close()
  await closeSites()
}, 30_000)
closeOthers()

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const AT = '2090-01-02T09:00:00.000Z'

interface Said {
  id: string
  key: string
  state: string
}
interface Listed extends Said {
  kind: string
  name: string | null
  workspace?: { key: string; name: string }
  goLive?: { at: string }
}
interface Shown extends Listed {
  pageChanges: Array<{ key: string; name: string | null; action: string; kind: string }>
  files: Array<{ path: string }>
}

const changeOf = async (who: Harness, workspace: string) =>
  (await who.json<{ change?: Said }>(`${WORKSPACES}/${workspace}`)).change
const inList = async (who: Harness, workspace: string) =>
  (await who.json<{ items: Array<{ key: string; change?: Said }> }>(WORKSPACES)).items.find(
    ({ key }) => key === workspace,
  )?.change
const shown = (who: Harness, id: string) => who.json<Shown>(`${CHANGES}/${id}`)
const listed = async (who: Harness, state?: string) =>
  (await who.json<{ items: Listed[] }>(`${CHANGES}${state ? `?state=${state}` : ''}`)).items
const names = async (who: Harness, state?: string) => (await listed(who, state)).map((c) => c.name)
const publish = async (s: Site, key: string, body: object = {}) =>
  s.ok(await s.merge(s.people.editor, key, body))

describe(`a change, from when it is begun (${dialectUnderTest})`, () => {
  test('has one id from open to undone, and says how it stands', async () => {
    const s = await site()
    const { editor } = s.people
    const note = await s.page('note', 'Note')
    const key = await s.workspace('Spring', [[note, 'Note again']])
    const stands = async (state: string) => {
      const said = { id: key, key, state }
      expect(await changeOf(editor, key)).toEqual(said)
      expect(await inList(editor, key)).toEqual(said)
      expect(await shown(editor, key)).toMatchObject({
        ...said,
        name: 'Spring',
        workspace: { key, name: 'Spring' },
        pageChanges: [{ key: note, action: 'update', kind: 'document' }],
      })
      for (const each of ['open', 'scheduled', 'not-published'])
        expect(await names(editor, each)).toEqual(each === state ? ['Spring'] : [])
    }
    await stands('open')
    await publish(s, key, { at: AT })
    await stands('scheduled')
    expect((await listed(editor, 'scheduled'))[0]?.goLive).toEqual({ at: AT })
    await s.db.q
      .updateTable('workspace')
      .set({ go_live_state: 'failed' })
      .where('key', '=', key)
      .execute()
    await stands('not-published')
    await s.ok(await s.call(editor, 'POST', `${WORKSPACES}/${key}/unschedule`, {}))
    await stands('open')
    expect(await names(editor)).not.toContain('Spring')
    await publish(s, key)
    await stands('published')
    expect((await listed(editor)).find((c) => c.id === key)).toMatchObject({
      kind: 'published-workspace',
      state: 'published',
      workspace: { key, name: 'Spring' },
    })
    await s.ok(await s.call(s.admin, 'POST', `${CHANGES}/${key}/revert`, {}))
    await stands('undone')
    expect((await s.call(editor, 'GET', `${CHANGES}?state=undone`)).status).toBe(400)
  })

  test('is there only for who may open its workspace', async () => {
    const s = await site()
    const { editor, other } = s.people
    const note = await s.page('note', 'Note')
    const key = await s.workspace('Quiet', [[note, 'Note again']])
    const closed = async () => {
      const answer = await s.call(other, 'GET', `${CHANGES}/${key}`)
      expect(answer.status).toBe(404)
      expect(await answer.text()).not.toContain('Quiet')
      expect((await s.remote(other, 'GET', `changes/${key}`)).ok).toBe(false)
      for (const state of ['open', 'scheduled']) expect(await names(other, state)).toEqual([])
    }
    await closed()
    await publish(s, key, { at: AT })
    await closed()
    expect(await names(s.admin, 'scheduled')).toEqual(['Quiet'])
    await s.ok(await s.call(editor, 'PATCH', `${WORKSPACES}/${key}`, { visibility: 'editors' }))
    expect(await names(other, 'scheduled')).toEqual(['Quiet'])
    expect(await shown(other, key)).toMatchObject({ state: 'scheduled' })
    await s.ok(await s.call(editor, 'PATCH', `${WORKSPACES}/${key}`, { visibility: 'members' }))
    await s.ok(await s.call(editor, 'POST', `${WORKSPACES}/${key}/unschedule`, {}))
    await publish(s, key)
    const done = await shown(other, key)
    expect(done.state).toBe('published')
    expect(done.workspace).toBeUndefined()
  })

  test('says of what waits only what its reader may open', async () => {
    const s = await workspaceSite()
    const inside = await s.folder('document', 'Inside')
    const outside = await s.folder('document', 'Outside')
    const both = await s.workspace('Both')
    const mine = await s.make('document', 'Also mine', inside, both)
    await s.make('document', 'Theirs', outside, both)
    await s.status(s.h, 'PUT', `${V1}/document/${outside}/move-to-recycle-bin`, {}, both)
    const limited = await s.person('limited', [both], s.startingAt('document', inside))
    const text = await (await limited.call(`${CHANGES}/${both}`)).text()
    expect((JSON.parse(text) as Shown).pageChanges).toMatchObject([
      { key: mine, name: 'Also mine', action: 'create', kind: 'document' },
    ])
    expect(text).not.toContain('Theirs')
    expect(text).not.toContain('Outside')
  })

  for (const how of ['a release', 'one publish'] as const)
    test(`published with others in ${how}, is the change that holds them all`, async () => {
      const s = await site()
      const { editor } = s.people
      const [one, two] = [await s.page('note', 'One'), await s.page('note', 'Two')]
      const first = await s.workspace('First', [[one, 'One again']])
      const second = await s.workspace('Second', [[two, 'Two again']])
      for (const key of [first, second])
        expect(await changeOf(editor, key)).toEqual({ id: key, key, state: 'open' })
      if (how === 'a release') {
        const launch = await make(s, editor, 'Launch', [first, second])
        const to = (path: string, body: object = {}) =>
          releaseCall(s, editor, 'POST', `${launch.key}/${path}`, body)
        await s.ok(await to('publish', { at: AT }))
        for (const key of [first, second])
          expect(await changeOf(editor, key)).toEqual({ id: key, key, state: 'scheduled' })
        expect((await names(editor, 'scheduled')).sort()).toEqual(['First', 'Second'])
        await s.ok(await to('unschedule'))
        await s.ok(await to('publish'))
      } else
        await s.ok(
          await s.call(s.admin, 'POST', `${WORKSPACES}/publish`, { workspaces: [first, second] }),
        )
      const [change] = await listed(editor)
      const id = change?.id as string
      expect([first, second]).not.toContain(id)
      expect(change?.workspace).toBeUndefined()
      for (const key of [first, second]) {
        expect(await changeOf(editor, key)).toEqual({ id, key: id, state: 'published' })
        expect(await shown(editor, key)).toMatchObject({ id, state: 'published' })
      }
      await s.ok(await s.call(s.admin, 'POST', `${CHANGES}/${id}/revert`, {}))
      expect(await changeOf(editor, second)).toMatchObject({ id, state: 'undone' })
    })

  test('staged as it came, keeps the key it had there; opened to work in, is one of its own', async () => {
    const both = await twoCopies('pages')
    pairs.push(both)
    const { first, second } = both
    const worked = async (text: string) => {
      const workspace = await first.opened(first.fresh('Work'))
      await edited(first, 'document', both.key('Item'), { title: text }, { workspace })
      return workspace
    }
    const came = await worked('As it came')
    const taken = await both.takeFrom(`workspaces/${came}/change`, {
      staged: async (workspace) => {
        expect(await changeOf(second.h, workspace)).toEqual({ id: came, key: came, state: 'open' })
        expect(await shown(second.h, came)).toMatchObject({ id: came, state: 'open' })
      },
    })
    expect(taken.conflicts).toEqual([])
    expect(taken.workspace).not.toBe(came)
    const there = taken.workspace as string
    expect(await changeOf(second.h, there)).toEqual({ id: came, key: came, state: 'published' })
    expect(await shown(second.h, there)).toMatchObject({ id: came, state: 'published' })

    // Undone and staged again, the id is of the one undone, so what waits is asked for by its own.
    expect((await second.send('POST', `${CHANGES}/${came}/revert`, {})).ok).toBe(true)
    const again = await both.takeFrom(`workspaces/${came}/change`, {
      staged: async (workspace) => {
        expect(await changeOf(second.h, workspace)).toEqual({
          id: workspace,
          key: came,
          state: 'open',
        })
        expect(await shown(second.h, workspace)).toMatchObject({ key: came, state: 'open' })
        expect(await shown(second.h, came)).toMatchObject({ id: came, state: 'undone' })
      },
    })
    expect(again.conflicts).toEqual([])
    const back = again.workspace as string
    const redone = await changeOf(second.h, back)
    expect(redone).toMatchObject({ key: came, state: 'published' })
    expect(redone?.id).not.toBe(came)
    expect(await shown(second.h, back)).toMatchObject({ id: redone?.id, state: 'published' })

    expect((await second.send('POST', `${CHANGES}/${redone?.id}/revert`, {})).ok).toBe(true)
    const other = await worked('Worked in there')
    const own = await both.takeFrom(`workspaces/${other}/change`, {
      staged: async (workspace) => {
        const opened = await second.send('POST', `${WORKSPACES}/${workspace}/editable`, {})
        expect(opened.status).toBe(200)
        expect(await changeOf(second.h, workspace)).toEqual({
          id: workspace,
          key: workspace,
          state: 'open',
        })
      },
    })
    expect(own.conflicts).toEqual([])
    const mine = own.workspace as string
    expect(await changeOf(second.h, mine)).toEqual({ id: mine, key: mine, state: 'published' })
    expect(await shown(second.h, other)).toMatchObject({ id: mine, state: 'published' })
  })

  test('without a state, the list is what an earlier command line reads', async () => {
    const s = await site()
    const note = await s.page('note', 'Note')
    const key = await s.workspace('Spring', [[note, 'Note again']])
    await s.workspace('Waits', [])
    await publish(s, key)
    for (const path of ['changes?skip=0&take=20', 'changes?take=500', 'changes']) {
      const answer = await s.ok(await s.remote(s.admin, 'GET', path))
      const { items } = (await answer.json()) as { items: Listed[] }
      expect(items.map((c) => c.name)).toContain('Spring')
      expect(items.map((c) => c.name)).not.toContain('Waits')
      expect(items.find((c) => c.name === 'Spring')).toMatchObject({
        id: key,
        kind: path === 'changes?take=500' ? 'merge' : 'published-workspace',
        status: 'applied',
      })
    }
    const waiting = await s.ok(await s.remote(s.admin, 'GET', 'changes?state=open'))
    const { items } = (await waiting.json()) as { items: Listed[] }
    expect(items.map((c) => [c.name, c.state])).toEqual([['Waits', 'open']])
    expect((await s.remote(s.admin, 'GET', 'changes?state=soon')).status).toBe(400)
  })
})
