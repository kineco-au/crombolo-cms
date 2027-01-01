/** Story 1333: the conflicts of a change with no workspace, settled while it is only that. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { UserGroupRepository, WorkspaceFileRepository } from '@crombolo/data'
import { inOne } from './support/change-only.ts'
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

type Side = 'mine' | 'theirs'
const BODY = 'body||'
const TOMORROW = () => new Date(Date.now() + 86_400_000).toISOString()
const on = (key: string, route: string) => `${WORKSPACES}/${key}/${route}`
const said = async (response: Response) =>
  [response.status, ((await response.json()) as { message: string }).message] as const

const planOf = (key: string, who: Harness) =>
  who.json<{
    conflicts: Array<{ key: string; field: string; mine: unknown; theirs: unknown }>
    findings: Array<{ id: string }>
  }>(on(key, 'publish'))
const settle = (s: Site, who: Harness, key: string, page: string, side: Side, field = BODY) =>
  s.call(who, 'POST', on(key, 'conflicts'), { page, answers: { [field]: side } })
const published = async (s: Site, who: Harness, key: string) => {
  const { findings } = await planOf(key, who)
  return s.ok(await s.merge(who, key, { accept: findings.map(({ id }) => id) }))
}
/** Main changes the page itself, as it would by a publish of something else. */
const mainChanges = async (s: Site, page: string, text: string) =>
  s.ok(await s.edit(page, text, undefined, s.admin, true))
const undo = async (s: Site, change: string) => {
  const answer = await s.ok(await s.call(s.admin, 'POST', `${API}/changes/${change}/revert`, {}))
  return ((await answer.json()) as { change: { key: string } }).change.key
}
const latest = async (s: Site) =>
  (await s.admin.json<{ items: Array<{ id: string }> }>(`${API}/changes?take=1`)).items[0]
    ?.id as string

/** A change of two pages, one of which Main has changed since. */
async function met(typeAlias = 'note') {
  const s = await site()
  const [note, beside] = [await s.page(typeAlias, 'Note'), await s.page(typeAlias, 'Beside')]
  const key = await inOne(s, 'Spring', [
    [note, 'Note changed'],
    [beside, 'Beside changed'],
  ])
  await mainChanges(s, note, 'Note of Main')
  return { s, note, beside, key }
}

describe(`conflicts of a change with no workspace (${dialectUnderTest}, story 1333)`, () => {
  test.each([
    ['mine', 'Note changed'],
    ['theirs', 'Note of Main'],
  ] as const)('are settled on it with %s, published so, and undone', async (side, text) => {
    const { s, note, beside, key } = await met()
    const { editor } = s.people
    expect((await planOf(key, editor)).conflicts).toMatchObject([
      { key: note, field: BODY, mine: 'Note changed', theirs: 'Note of Main' },
    ])
    await s.ok(await settle(s, editor, key, note, side))
    expect((await planOf(key, editor)).conflicts).toEqual([])
    expect((await s.viewOf(key)) as unknown).toMatchObject({ changeOnly: true, state: 'open' })

    await published(s, editor, key)
    expect((await s.inMain(note)).body).toBe(text)
    expect((await s.inMain(beside)).body).toBe('Beside changed')

    await published(s, s.admin, await undo(s, await latest(s)))
    expect((await s.inMain(note)).body).toBe('Note of Main')
    expect((await s.inMain(beside)).body).toBe('Beside first')
  })

  test('are settled by anyone who may do all it does, and nobody else', async () => {
    const { s, note, key } = await met()
    expect((await settle(s, s.people.writer, key, note, 'mine')).status).toBe(404)
    await s.ok(await settle(s, s.people.other, key, note, 'mine'))
  })

  test('are not settled by whoever made it once they may not change the page', async () => {
    const { s, note, key } = await met()
    const groups = new UserGroupRepository(s.db)
    const editors = await groups.byAlias('editor')
    if (!editors) throw new Error('no editor group')
    await groups.save({
      ...editors,
      permissions: editors.permissions.filter((p) => p !== 'Umb.Document.Update'),
    })
    expect(await said(await settle(s, s.people.editor, key, note, 'theirs'))).toEqual([
      403,
      'You may not change the page "Note".',
    ])
    expect((await planOf(key, s.admin)).conflicts).toHaveLength(1)
  })

  test('nor a property they may only read', async () => {
    const { s, note, key } = await met()
    const types = await s.admin.json<{ items: Array<{ id: string; name: string }> }>(
      `${V1}/document-type/allowed-at-root?skip=0&take=50`,
    )
    const type = types.items.find((t) => t.name === 'Note')?.id as string
    const { properties } = await s.admin.json<{
      properties: Array<{ id: string; alias: string }>
    }>(`${V1}/document-type/${type}`)
    const groups = await s.admin.json<{ items: Array<{ id: string; alias: string }> }>(
      `${V1}/user-group?skip=0&take=50`,
    )
    const id = groups.items.find((g) => g.alias === 'editor')?.id as string
    const group = await s.admin.json<Record<string, unknown>>(`${V1}/user-group/${id}`)
    await s.ok(
      await s.call(s.admin, 'PUT', `${V1}/user-group/${id}`, {
        ...group,
        permissions: [
          {
            $type: 'DocumentPropertyValuePermissionPresentationModel',
            documentType: { id: type },
            propertyType: { id: properties.find((p) => p.alias === 'body')?.id },
            verbs: ['Umb.Document.PropertyValue.Read'],
          },
        ],
      }),
    )
    const [status, message] = await said(await settle(s, s.people.editor, key, note, 'theirs'))
    expect([status, message]).toEqual([403, expect.stringContaining('(body)')])
  })

  test('are refused while it is scheduled, sent or in a release, saying what to do first', async () => {
    const { s, note, key } = await met('policy')
    const { editor } = s.people
    const refused = async () => said(await settle(s, editor, key, note, 'mine'))

    const held = await s.ok(
      await s.call(s.admin, 'POST', `${API}/releases`, { name: 'May', workspaces: [key] }),
      201,
    )
    const { key: release } = (await held.json()) as { key: string }
    expect(await refused()).toEqual([409, 'It is in the release “May”: take it out first.'])
    await (await s.call(s.admin, 'DELETE', `${API}/releases/${release}`)).text()

    await s.ok(await settle(s, editor, key, note, 'mine'))
    await s.send(key)
    await mainChanges(s, note, 'Note of Main again')
    expect(await refused()).toEqual([409, 'Waiting for approval. Withdraw it to resolve this.'])
    await s.share(key, s.people.other)
    expect(await said(await settle(s, s.people.other, key, note, 'mine'))).toEqual([
      409,
      'Waiting for approval.',
    ])
  })

  test('are refused while it is scheduled', async () => {
    const s = await site()
    const note = await s.page('note', 'Note')
    const key = await inOne(s, 'Spring', [[note, 'Note changed']])
    await s.ok(await s.merge(s.people.editor, key, { at: TOMORROW() }))
    await mainChanges(s, note, 'Note of Main')
    expect(await said(await settle(s, s.people.editor, key, note, 'mine'))).toEqual([
      409,
      'Scheduled. Unschedule it to resolve this.',
    ])
  })

  test.each([
    ['mine', 'Note first'],
    ['theirs', 'Note of Main'],
  ] as const)('of an undo are settled with %s', async (side, text) => {
    const s = await site()
    const [note, beside] = [await s.page('note', 'Note'), await s.page('note', 'Beside')]
    const key = await inOne(s, 'Spring', [
      [note, 'Note changed'],
      [beside, 'Beside changed'],
    ])
    await published(s, s.people.editor, key)
    const waits = await undo(s, await latest(s))
    await mainChanges(s, note, 'Note of Main')
    expect((await planOf(waits, s.admin)).conflicts).toMatchObject([{ key: note, field: BODY }])
    await s.ok(await settle(s, s.admin, waits, note, side))
    await published(s, s.admin, waits)
    expect((await s.inMain(note)).body).toBe(text)
    expect((await s.inMain(beside)).body).toBe('Beside first')
  })

  test('of one that unpublishes a page are settled with either side', async () => {
    for (const side of ['mine', 'theirs'] as const) {
      const s = await site()
      const { editor } = s.people
      const note = await s.page('note', 'Note')
      const { change } = await s.admin.server.inOneStep(
        { name: 'Down', owner: { key: await s.keyOf(editor), name: 'Editor' } },
        async (workspace) => {
          await s.ok(await s.edit(note, 'Note changed', workspace.key))
          await s.ok(
            await s.call(editor, 'PUT', `${V1}/document/${note}/unpublish`, {}, workspace.key),
          )
        },
      )
      const key = change?.key as string
      await mainChanges(s, note, 'Note of Main')
      await s.ok(
        await s.call(s.admin, 'PUT', `${V1}/document/${note}/publish`, {
          publishSchedules: [{ culture: null }],
        }),
      )
      for (const { key: page, field } of (await planOf(key, editor)).conflicts)
        await s.ok(await settle(s, editor, key, page, side, field))
      expect((await planOf(key, editor)).conflicts).toEqual([])
      await published(s, editor, key)
      const now = await s.inMain(note)
      expect([side, now.body]).toEqual([side, side === 'mine' ? 'Note changed' : 'Note of Main'])
      expect(now.state).not.toBe('Published')
    }
  })

  test.each(['mine', 'theirs'] as const)('of a file are settled with %s', async (side) => {
    const s = await site()
    const path = 'components/content-types/note.tsx'
    const text = (said: string) => `export default () => <main>${said}</main>\n`
    const { change } = await s.admin.server.inOneStep(
      { name: 'Look', owner: { key: await s.keyOf(s.admin), name: 'Admin' } },
      (workspace) => new WorkspaceFileRepository(s.db).write(workspace.id, path, text('mine')),
    )
    const key = change?.key as string
    writeFileSync(join(s.root, path), text('theirs'))
    const resolve = (who: Harness) => s.call(who, 'POST', on(key, 'files/resolve'), { path, side })
    expect((await resolve(s.people.editor)).status).toBe(404)
    await s.ok(await resolve(s.admin))
    expect((await s.viewOf(key, s.admin)) as unknown).toMatchObject({ changeOnly: true })
    if (side === 'theirs') return
    await published(s, s.admin, key)
    expect(readFileSync(join(s.root, path), 'utf8')).toBe(text(side))
  })
})
