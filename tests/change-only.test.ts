/**
 * Story 1148: what is done in one step makes a change with no workspace: in no list of workspaces,
 * published, scheduled, sent and discarded as one, and made a workspace when asked. docs/changes.md.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { UserGroupRepository, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { CHANGE_READ_ONLY, NOT_A_WORKSPACE } from '../packages/server/src/workspaces.ts'
import { inOne, type Pages, staged } from './support/change-only.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import {
  API,
  closeSites,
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

const TOMORROW = () => new Date(Date.now() + 86_400_000).toISOString()

interface Row {
  key: string
  name: string
  changeOnly?: boolean
}
const listed = async (who: Harness) => (await who.json<{ items: Row[] }>(WORKSPACES)).items.slice(1)
const said = async (response: Response) =>
  [response.status, ((await response.json()) as { message: string }).message] as const
const on = (key: string, route: string) => `${WORKSPACES}/${key}/${route}`

describe(`a change staged from another site (${dialectUnderTest})`, () => {
  test('is marked as only a change, and takes no name from a workspace', async () => {
    const s = await site()
    const { editor } = s.people
    const note = await s.page('note', 'Note')
    const key = await staged(s, 'Spring', [[note, 'Note again']])
    const work = await s.workspace('Work', [])
    expect((await listed(editor)).map((w) => [w.key, w.changeOnly === true])).toEqual([
      [work, false],
      [key, true],
    ])
    const opened = await s.ok(
      await s.call(editor, 'POST', WORKSPACES, { name: 'Spring', free: true }),
      201,
    )
    expect(((await opened.json()) as Row).name).toBe('Spring')
    await s.ok(await s.call(editor, 'PATCH', `${WORKSPACES}/${work}`, { name: 'spring 2' }))
  })

  test('is given a name of its own once it is a workspace to work in', async () => {
    const s = await site()
    const note = await s.page('note', 'Note')
    const key = await staged(s, 'Spring', [[note, 'Note again']])
    await s.workspace('Spring', [])
    const edited = await s.ok(await s.call(s.admin, 'POST', on(key, 'editable'), {}))
    expect(await edited.json()).toMatchObject({ key, name: 'Spring 2', changeOnly: false })
  })

  test('is applied and rejected by someone else only with Apply changes', async () => {
    const s = await site()
    const note = await s.page('note', 'Note')
    const key = await staged(s, 'Spring', [[note, 'Note again']])
    expect((await s.merge(s.people.other, key)).status).toBe(404)
    expect((await s.call(s.people.other, 'DELETE', `${WORKSPACES}/${key}`)).status).toBe(404)
    await s.ok(await s.merge(s.admin, key))
    expect((await s.inMain(note)).body).toBe('Note again')
  })

  test('is still published by its name as the command line of 0.117.0 asks', async () => {
    const s = await site()
    const note = await s.page('note', 'Note')
    await staged(s, 'Spring', [[note, 'Note again']])
    const read = await s.ok(await s.remote(s.admin, 'GET', 'workspaces'))
    const { items } = (await read.json()) as { items: Array<Row & { state: string }> }
    const named = items.filter((w) => w.state === 'open' && w.name.toLowerCase() === 'spring')
    expect(named).toHaveLength(1)
    await s.ok(await s.remote(s.admin, 'GET', `workspaces/${named[0]?.key}/publish`))
    await s.ok(await s.remote(s.admin, 'POST', `workspaces/${named[0]?.key}/publish`, {}))
    expect((await s.inMain(note)).body).toBe('Note again')
  })
})

describe(`a change made here in one step (${dialectUnderTest})`, () => {
  test('names itself as asked, is read only, and holds nothing of a workspace’s own', async () => {
    const s = await site()
    const { editor } = s.people
    const note = await s.page('note', 'Note')
    const spring = await s.workspace('Spring', [])
    const key = await inOne(s, 'Spring', [[note, 'Note again']])
    const again = await inOne(s, 'Spring', [[note, 'Note once more']])
    expect((await listed(editor)).map((w) => [w.key, w.name, w.changeOnly])).toEqual([
      [spring, 'Spring', false],
      [again, 'Spring', true],
      [key, 'Spring', true],
    ])
    const edited = await s.edit(note, 'Note edited', key)
    expect([edited.status, ((await edited.json()) as { detail: string }).detail]).toEqual([
      409,
      CHANGE_READ_ONLY,
    ])
    expect(
      await said(await s.call(editor, 'PATCH', `${WORKSPACES}/${key}`, { colour: '#aabbcc' })),
    ).toEqual([409, NOT_A_WORKSPACE])
    await s.ok(await s.call(editor, 'PATCH', `${WORKSPACES}/${again}`, { name: 'Spring' }))
    expect(
      await said(
        await s.call(editor, 'POST', on(key, 'members'), {
          userKey: await s.keyOf(s.people.other),
        }),
      ),
    ).toEqual([409, NOT_A_WORKSPACE])
    const comment = await editor.call(`${API}/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify({ page: note, text: 'Look' }),
    })
    expect(await said(comment)).toEqual([409, NOT_A_WORKSPACE])
    const { items } = await editor.json<{ items: Array<Record<string, unknown>> }>(
      `${API}/changes?state=open`,
    )
    const row = items.find((item) => item.workspaceKey === key)
    expect(row).toMatchObject({ name: 'Spring', changeOnly: true, state: 'open' })
    expect(row).not.toHaveProperty('workspace')
  })

  test('leaves nothing where the work is refused, throws or changes nothing', async () => {
    const s = await site()
    const { editor } = s.people
    const note = await s.page('note', 'Note')
    const owner = { key: await s.keyOf(editor), name: 'Editor' }
    const step = s.admin.server.inOneStep
    const change = (workspace: { key: string }) => s.edit(note, 'Note again', workspace.key)
    const events = async () =>
      (
        await s.db.q
          .selectFrom('content_event')
          .select('kind')
          .where('entity_type', '=', 'Workspace')
          .execute()
      ).length
    const before = await events()

    expect(await step({ name: 'Empty', owner }, async () => 'none')).toEqual({ value: 'none' })
    expect(
      await step({ name: 'Refused', owner }, async (w) => (await change(w)).status, {
        refused: (status) => status === 200,
      }),
    ).toEqual({ value: 200 })
    await expect(
      step({ name: 'Thrown', owner }, async (w) => {
        await change(w)
        throw new Error('stopped')
      }),
    ).rejects.toThrow('stopped')
    expect(await listed(editor)).toEqual([])
    expect(await events()).toBe(before)
    expect((await s.inMain(note)).body).toBe('Note first')
  })

  test('is not marked until all of its step is in it', async () => {
    const s = await site()
    const note = await s.page('note', 'Note')
    const during: Array<boolean | undefined> = []
    const { change } = await s.admin.server.inOneStep(
      { name: 'Spring', owner: { key: await s.keyOf(s.people.editor), name: 'Editor' } },
      async (workspace) => {
        await s.ok(await s.edit(note, 'Note again', workspace.key))
        during.push((await new WorkspaceRepository(s.db).byKey(workspace.key))?.changeOnly)
      },
    )
    expect([...during, change?.changeOnly]).toEqual([false, true])
  })

  test('is one of a caller’s transaction, and goes with it', async () => {
    const s = await site()
    const owner = { key: await s.keyOf(s.people.editor), name: 'Editor' }
    await expect(
      s.db.transaction(async (tx) => {
        const { change } = await s.admin.server.inOneStep(
          { name: 'Spring', owner },
          async (workspace) => {
            await new WorkspaceFileRepository(tx).write(workspace.id, 'css/site.css', 'main {}')
          },
          { within: tx },
        )
        expect(change?.changeOnly).toBe(true)
        throw new Error('undone')
      }),
    ).rejects.toThrow('undone')
    expect(await listed(s.people.editor)).toEqual([])
  })

  test('is published, and no longer waits', async () => {
    const s = await site()
    const note = await s.page('note', 'Note')
    const key = await inOne(s, 'Spring', [[note, 'Note again']])
    await s.ok(await s.merge(s.people.editor, key))
    expect((await s.inMain(note)).body).toBe('Note again')
    const { items } = await s.people.editor.json<{ items: Array<Record<string, unknown>> }>(
      `${API}/changes?take=1`,
    )
    expect(items[0]).toMatchObject({ name: 'Spring', state: 'published' })
    expect(items[0]).not.toHaveProperty('workspace')
  })

  test('is scheduled and has its time taken off, by the change it is', async () => {
    const s = await site()
    const note = await s.page('note', 'Note')
    const key = await inOne(s, 'Spring', [[note, 'Note again']])
    const at = TOMORROW()
    await s.ok(await s.merge(s.people.editor, key, { at }))
    expect(await said(await s.call(s.people.editor, 'POST', on(key, 'editable'), {}))).toEqual([
      409,
      'It is scheduled: take its time off first.',
    ])
    const opened = await s.ok(await s.call(s.people.editor, 'POST', on(key, 'unschedule'), {}))
    expect(await opened.json()).toMatchObject({ changeOnly: true })
    await s.ok(await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}`), 204)
    expect(await listed(s.people.editor)).toEqual([])
    expect((await s.inMain(note)).body).toBe('Note first')
  })

  test('is sent, withdrawn, and published by its approval', async () => {
    const s = await site()
    const policy = await s.page('policy', 'Policy')
    const key = await inOne(s, 'Terms', [[policy, 'Policy again']])
    expect((await s.merge(s.people.editor, key)).status).toBe(409)
    await s.send(key)
    expect(await said(await s.call(s.people.editor, 'POST', on(key, 'editable'), {}))).toEqual([
      409,
      'It is waiting for approval: withdraw its request first.',
    ])
    await s.ok(await s.call(s.people.editor, 'POST', on(key, 'withdraw'), {}))
    expect((await s.viewOf(key)) as unknown as Row).toMatchObject({ sent: false, changeOnly: true })
    await s.send(key)
    await s.approve(s.people.legal, key)
    expect((await s.inMain(policy)).body).toBe('Policy again')
  })

  test('its time missed, or its page gone, says so and can still be discarded', async () => {
    const s = await site()
    const { editor } = s.people
    const [late, gone] = [await s.page('note', 'Late'), await s.page('note', 'Gone')]
    const at = new Date(Date.now() + 3_600_000)
    const [one, two] = [
      await inOne(s, 'Late', [[late, 'Late again']]),
      await inOne(s, 'Gone', [[gone, 'Gone again']]),
    ]
    for (const key of [one, two]) await s.ok(await s.merge(editor, key, { at: at.toISOString() }))
    for (const [method, path] of [
      ['PUT', `document/${gone}/move-to-recycle-bin`],
      ['DELETE', `recycle-bin/document/${gone}`],
    ] as const)
      await s.ok(
        await s.admin.call(`${V1}/${path}`, {
          method,
          headers: { 'crombolo-accept': 'scheduled' },
        }),
      )
    const done = await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 2 * 3_600_000))
    expect(done.published).toEqual([])
    const states = await editor.json<{ items: Array<{ workspaceKey: string; state: string }> }>(
      `${API}/changes?state=not-published`,
    )
    expect(states.items).toHaveLength(2)
    for (const key of [one, two]) {
      expect((await s.viewOf(key)) as unknown as { goLive: object }).toMatchObject({
        goLive: { state: 'not-published', reason: expect.any(String) },
      })
      await s.ok(await s.call(editor, 'POST', on(key, 'unschedule'), {}))
      await s.ok(await s.call(editor, 'DELETE', `${WORKSPACES}/${key}`), 204)
    }
    expect(await listed(editor)).toEqual([])
  })

  test('is handed over when whoever made it leaves', async () => {
    const s = await site()
    const { editor, other } = s.people
    const note = await s.page('note', 'Note')
    const key = await inOne(s, 'Spring', [[note, 'Note again']])
    const disable = (headers: Record<string, string> = {}) =>
      s.keyOf(editor).then((id) =>
        s.admin.call(`${V1}/user/disable`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify({ userIds: [{ id }] }),
        }),
      )
    const asked = await disable()
    expect([asked.status, await asked.text()]).toEqual([409, expect.stringContaining(key)])
    await s.ok(await disable({ 'crombolo-new-owner': await s.keyOf(other) }))
    expect(await other.json(`${WORKSPACES}/${key}`)).toMatchObject({
      ownerKey: await s.keyOf(other),
      changeOnly: true,
    })
    await s.ok(await s.merge(other, key))
    expect((await s.inMain(note)).body).toBe('Note again')
  })

  test('is held by a release, which has to let it go before it is edited', async () => {
    const s = await site()
    const { admin } = s
    const note = await s.page('note', 'Note')
    const key = await inOne(s, 'Spring', [[note, 'Note again']], admin)
    const made = await s.ok(
      await s.call(admin, 'POST', `${API}/releases`, { name: 'May', workspaces: [key] }),
      201,
    )
    const { key: release } = (await made.json()) as { key: string }
    expect(await said(await s.call(admin, 'POST', on(key, 'editable'), {}))).toEqual([
      409,
      'It is in the release “May”: take it out first.',
    ])
    await s.ok(await s.call(admin, 'POST', `${API}/releases/${release}/publish`, {}))
    expect((await s.inMain(note)).body).toBe('Note again')
  })

  test('is made a workspace to go on in, and is one from then on', async () => {
    const s = await site()
    const { editor, other } = s.people
    const note = await s.page('note', 'Note')
    await s.workspace('Spring', [])
    const key = await inOne(s, 'Spring', [[note, 'Note again']])
    const answered = await s.ok(await s.call(other, 'POST', on(key, 'editable'), {}))
    expect(await answered.json()).toMatchObject({
      key,
      name: 'Spring 2',
      changeOnly: false,
      memberKeys: [await s.keyOf(other)],
      ownerKey: await s.keyOf(editor),
    })
    await s.ok(await s.edit(note, 'Note by another', key, other))
    expect(await said(await s.call(editor, 'POST', on(key, 'editable'), {}))).toEqual([
      409,
      'It is a workspace to work in already.',
    ])
    await s.ok(await s.call(editor, 'DELETE', on(key, `changes/${note}`)), 204)
    expect((await listed(editor)).find((w) => w.key === key)?.changeOnly).toBe(false)
  })
})

describe(`who may act on a change with no workspace (${dialectUnderTest})`, () => {
  const acts = async (s: Site, who: Harness, make: () => Promise<string>) => {
    const out: Record<string, number> = {}
    const each = async (name: string, run: (key: string) => Promise<Response>, first?: string) => {
      const key = await make()
      if (first) await s.ok(await s.merge(s.people.editor, key, { at: TOMORROW() }))
      const answers = [
        await run(key),
        await s.call(s.admin, 'POST', on(key, 'unschedule'), {}),
        await s.call(s.admin, 'DELETE', `${WORKSPACES}/${key}`),
      ]
      for (const answer of answers) await answer.text()
      out[name] = (answers[0] as Response).status
    }
    await each('publish', (key) => s.merge(who, key))
    await each('schedule', (key) => s.merge(who, key, { at: TOMORROW() }))
    await each('unschedule', (key) => s.call(who, 'POST', on(key, 'unschedule'), {}), 'timed')
    await each('edit', (key) => s.call(who, 'POST', on(key, 'editable'), {}))
    await each('discard', (key) => s.call(who, 'DELETE', `${WORKSPACES}/${key}`))
    await each('read', (key) => who.call(on(key, 'changes')))
    return out
  }

  test('anyone who may do all it does, in the back office and by the remote API', async () => {
    const s = await site()
    const { other } = s.people
    const note = await s.page('note', 'Note')
    let n = 0
    const make = () => inOne(s, 'Spring', [[note, `Note ${++n}`]])
    expect(await acts(s, other, make)).toEqual({
      publish: 200,
      schedule: 200,
      unschedule: 200,
      edit: 200,
      discard: 204,
      read: 200,
    })
    const key = await make()
    expect((await listed(other)).map((w) => w.key)).toContain(key)
    await s.ok(await s.remote(other, 'POST', `workspaces/${key}/publish`, {}))
    expect((await s.inMain(note)).body).toBe(`Note ${n}`)
  })

  test('nobody who may do only part of it, who is told no more than an item says', async () => {
    const s = await site()
    const { writer } = s.people
    const note = await s.page('note', 'Note')
    const make = () => inOne(s, 'Spring', [[note, 'Note again']])
    expect(await acts(s, writer, make)).toEqual({
      publish: 404,
      schedule: 404,
      unschedule: 404,
      edit: 404,
      discard: 404,
      read: 404,
    })
    expect(await listed(writer)).toEqual([])
    await s.ok(await s.merge(s.people.editor, await make(), { at: TOMORROW() }))
    await make()
    const { changes, items, mine } = await writer.json<{
      changes: Array<Record<string, unknown>>
      items: unknown[]
      mine: unknown[]
    }>(`${WORKSPACES}/touched/${note}`)
    expect([items, mine]).toEqual([[], []])
    for (const one of changes) {
      expect(Object.keys(one).sort()).toEqual(
        [
          'at',
          'does',
          'mine',
          'owner',
          'stands',
          'state',
          ...(one.goLive ? ['goLive'] : []),
        ].sort(),
      )
      expect(one).toMatchObject({ mine: false, does: 'edited' })
    }
    expect(changes.map((one) => one.goLive !== undefined).sort()).toEqual([false, true])
    const waiting = await writer.json<{ items: unknown[] }>(`${API}/changes?state=open`)
    expect(waiting.items).toEqual([])
  })

  test('by the right to each item it holds, as it stands when they act', async () => {
    const s = await site()
    const { other } = s.people
    const pages: Pages = [
      [await s.page('note', 'One'), 'One again'],
      [await s.page('note', 'Two'), 'Two again'],
    ]
    const key = await inOne(s, 'Both', pages)
    expect((await other.call(on(key, 'changes'))).status).toBe(200)
    const groups = new UserGroupRepository(s.db)
    const editors = await groups.byAlias('editor')
    expect(
      await groups.save({
        ...(editors as NonNullable<typeof editors>),
        permissions: (editors?.permissions ?? []).filter((p) => p !== 'Umb.Document.Publish'),
      }),
    ).toBe('saved')
    expect((await other.call(on(key, 'changes'))).status).toBe(404)
    expect((await s.merge(other, key)).status).toBe(404)
  })
})
