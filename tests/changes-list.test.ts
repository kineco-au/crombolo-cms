/**
 * Story 1149: what a list of changes says of each, waiting, scheduled and published: what it does,
 * whose it is and how it stands, and of one its reader may not open nothing else. docs/changes.md.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { ListedRow } from '../packages/server/src/releases-list.ts'
import { inOne, staged } from './support/change-only.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { API, closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'
import { closeSites as closeOthers, workspaceSite } from './support/workspace-site.ts'

setDefaultTimeout(60_000)
afterEach(closeSites, 30_000)
closeOthers()

const AT = '2090-01-02T09:00:00.000Z'

interface Row {
  id?: string
  name?: string | null
  does: string
  owner: { key: string; name: string } | null
  stands: string
  state: string
  workspaceKey?: string | null
  changeOnly?: true
  goLive?: { at: string }
  asked?: { at: string }
}
interface Page {
  total: number
  items: Row[]
}
interface Shown extends Row {
  pageChanges: Array<{ name: string; did: string; path: string[]; forGood?: true }>
}

const list = (who: Harness, query = '') => who.json<Page>(`${API}/changes${query}`)
const shown = (who: Harness, id: string) => who.json<Shown>(`${API}/changes/${id}`)
const coming = async (who: Harness) =>
  (await who.json<{ items: ListedRow[] }>(`${API}/releases/coming-up`)).items
const said = (rows: Row[]) => rows.map((r) => [r.name, r.does, r.stands])

const made = async (s: Site, name: string, workspace: string) => {
  const { items } = await s.admin.json<{ items: Array<{ id: string; name: string }> }>(
    `${V1}/document-type/allowed-at-root?skip=0&take=20`,
  )
  await s.ok(
    await s.call(
      s.people.editor,
      'POST',
      `${V1}/document`,
      {
        documentType: { id: items.find((t) => t.name === 'Note')?.id },
        template: null,
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    ),
    201,
  )
}
const put = async (s: Site, page: string, route: string, workspace: string, body: unknown = {}) =>
  s.ok(await s.call(s.people.editor, 'PUT', `${V1}/document/${page}/${route}`, body, workspace))

describe(`what each change does (${dialectUnderTest}, story 1149)`, () => {
  test('is said while it waits, once it is published and once it is undone', async () => {
    const s = await site()
    const { editor } = s.people
    const [one, two, three, gone] = [
      await s.page('note', 'One'),
      await s.page('note', 'Two'),
      await s.page('note', 'Three'),
      await s.page('note', 'Gone'),
    ]
    const says = async (name: string, does: string, after = does) => {
      const key = await s.workspace(name, [])
      return {
        key,
        async published() {
          expect((await list(editor, '?state=open')).items[0]).toMatchObject({
            name,
            does,
            stands: 'open',
            owner: { name: 'editor@example.com' },
          })
          const { findings } = await editor.json<{ findings: Array<{ id: string }> }>(
            `${WORKSPACES}/${key}/publish`,
          )
          await s.ok(await s.merge(editor, key, { accept: findings.map((f) => f.id) }))
          expect((await list(editor, '?take=1')).items[0]).toMatchObject({
            name,
            does: after,
            stands: 'published',
            owner: { name: 'editor@example.com' },
          })
        },
      }
    }
    const spring = await says('Spring', '2 pages edited, 1 new')
    await s.ok(await s.edit(one, 'One again', spring.key))
    await s.ok(await s.edit(two, 'Two again', spring.key))
    await made(s, 'Four', spring.key)
    await spring.published()

    const down = await says('Down', '1 page unpublished')
    await put(s, three, 'unpublish', down.key)
    await down.published()

    const tidy = await says('Tidy', '1 page deleted')
    await put(s, gone, 'move-to-recycle-bin', tidy.key)
    await tidy.published()
    const { id } = (await list(editor, '?take=1')).items[0] as { id: string }
    const undone = await s.ok(await s.call(s.admin, 'POST', `${API}/changes/${id}/revert`, {}))
    const { revertId } = (await undone.json()) as { revertId: string }
    const { items } = await list(editor, '?take=2')
    expect(items.map((c) => [c.id, c.does, c.stands])).toEqual([
      [revertId, '1 page restored', 'published'],
      [id, '1 page deleted', 'undone'],
    ])
  })

  test('is said with how it stands: waiting for approval, scheduled, and from another site', async () => {
    const s = await site()
    const { editor } = s.people
    const [note, policy] = [await s.page('note', 'Note'), await s.page('policy', 'Policy')]
    const sent = await inOne(s, 'Terms', [[policy, 'Terms again']])
    await s.send(sent, { at: AT })
    await staged(s, 'Brought', [[note, 'Note there']])
    const timed = await inOne(s, 'Later', [[note, 'Note later']])
    await s.ok(await s.merge(editor, timed, { at: AT }))
    expect(said((await list(editor, '?state=open')).items)).toEqual([
      ['Brought', '1 page edited', 'staged'],
      ['Terms', '1 page edited', 'waiting'],
    ])
    expect((await list(editor, '?state=open')).items[1]?.asked).toEqual({ at: AT })
    expect(said((await list(editor, '?state=scheduled')).items)).toEqual([
      ['Later', '1 page edited', 'scheduled'],
    ])
    await s.ok(await s.edit(note, 'Changed in Main', undefined, s.admin, true))
    await s.admin.server.runScheduledWorkspaces(new Date(Date.now() + 5 * 60_000))
    expect((await list(editor, '?state=scheduled')).items[0]?.stands).toBe('cannot-publish')
  })

  test('is listed in pages, with how many there are', async () => {
    const s = await site()
    const { total } = await list(s.people.editor)
    for (const name of ['A', 'B', 'C']) {
      const key = await s.workspace(name, [[await s.page('note', name), `${name} again`]])
      await s.ok(await s.merge(s.people.editor, key))
    }
    const first = await list(s.people.editor, '?skip=0&take=2')
    const next = await list(s.people.editor, '?skip=2&take=2')
    expect(first.total).toBeGreaterThanOrEqual(total + 3)
    expect(first.items).toHaveLength(2)
    expect(first.items.map((c) => c.id)).not.toContain(next.items[0]?.id)
  })
})

describe(`one its reader may not open (${dialectUnderTest}, story 1149)`, () => {
  test('is listed with whose it is, what it does and its time, where that is asked', async () => {
    const s = await site()
    const { editor, other } = s.people
    const [one, two] = [await s.page('note', 'One'), await s.page('note', 'Two')]
    await s.workspace('Secret plans', [[one, 'One again']])
    const timed = await s.workspace('Hidden date', [[two, 'Two again']])
    await s.ok(await s.merge(editor, timed, { at: AT }))
    expect((await list(other, '?state=open')).items).toEqual([])
    const owner = { key: await s.keyOf(editor), name: 'editor@example.com' }
    expect((await list(other, '?state=open&others=true')).items).toEqual([
      { state: 'open', stands: 'open', does: '1 page edited', owner },
    ])
    expect((await list(other, '?state=scheduled&others=true')).items).toEqual([
      {
        state: 'scheduled',
        stands: 'scheduled',
        does: '1 page edited',
        owner,
        goLive: { at: AT },
      },
    ])
    expect((await list(editor, '?state=open&others=true')).items[0]?.name).toBe('Secret plans')
  })

  test('counts only what they may open, and is not there where that is nothing', async () => {
    const s = await workspaceSite()
    const inside = await s.folder('document', 'Inside')
    const outside = await s.folder('document', 'Outside')
    const both = await s.workspace('Both')
    await s.make('document', 'Mine', inside, both)
    await s.make('document', 'Theirs', outside, both)
    const away = await s.workspace('Away')
    await s.make('document', 'Far', outside, away)
    const limited = await s.person('limited', [], s.startingAt('document', inside))
    const { items, total } = await limited.json<Page>(`${API}/changes?state=open&others=true`)
    expect([total, items.map((r) => r.does)]).toEqual([1, ['1 page new']])
  })
})

describe(`a change’s page (${dialectUnderTest}, story 1149)`, () => {
  test('says of each item what is done to it and where it is', async () => {
    const s = await workspaceSite()
    const home = await s.make('document', 'Home', null)
    const services = await s.make('document', 'Services', home)
    const prices = await s.make('document', 'Prices', services)
    const files = await s.make('media', 'Documents', null)
    const key = await s.workspace('Winter')
    await s.make('document', 'Storage', services, key)
    await s.make('media', 'List', files, key)
    await s.status(s.h, 'PUT', `${V1}/document/${prices}/unpublish`, {}, key)
    const waits = await shown(s.h, key)
    const rows = (one: Shown) =>
      one.pageChanges
        .map(({ name, did, path }) => [name, did, path.join('/')])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    const does = [
      ['List', 'new', 'Documents'],
      ['Prices', 'unpublished', 'Home/Services'],
      ['Storage', 'new', 'Home/Services'],
    ]
    expect(rows(waits)).toEqual(does)
    expect(waits.does).toBe('1 page new, 1 unpublished, 1 media item new')
    const { findings } = await s.h.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${key}/publish`,
    )
    expect(
      await s.status(s.h, 'POST', `${WORKSPACES}/${key}/publish`, {
        accept: findings.map((f) => f.id),
      }),
    ).toBe(200)
    expect(rows(await shown(s.h, key))).toEqual(does)
  })

  test('says which it deleted permanently, and which are in the recycle bin', async () => {
    const s = await workspaceSite()
    const [binned, gone] = [
      await s.make('document', 'Binned', null),
      await s.make('document', 'Gone', null),
    ]
    const key = await s.workspace('Tidy')
    await s.status(s.h, 'PUT', `${V1}/document/${binned}/move-to-recycle-bin`, {}, key)
    const { findings } = await s.h.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${key}/publish`,
    )
    expect(
      await s.status(s.h, 'POST', `${WORKSPACES}/${key}/publish`, {
        accept: findings.map((f) => f.id),
      }),
    ).toBe(200)
    const tidied = await shown(s.h, key)
    expect(tidied.does).toBe('1 page deleted')
    expect(tidied.pageChanges).toMatchObject([{ name: 'Binned', did: 'deleted', trashed: true }])
    expect(tidied.pageChanges[0]).not.toHaveProperty('forGood')

    // Only Main's recycle bin deletes permanently.
    for (const [method, path] of [
      ['PUT', `document/${gone}/move-to-recycle-bin`],
      ['DELETE', `recycle-bin/document/${gone}`],
    ] as const)
      expect(await s.status(s.h, method, `${V1}/${path}`)).toBeLessThan(300)
    const { items } = await s.h.json<Page>(`${API}/changes?take=1`)
    const { pageChanges } = await shown(s.h, items[0]?.id as string)
    expect(pageChanges.find((p) => p.name === 'Gone')).toMatchObject({
      did: 'deleted',
      forGood: true,
    })
  })
})

describe(`a change from another site (${dialectUnderTest}, story 1149)`, () => {
  test('has its conflicts answered while it is only a change, by whoever may apply it', async () => {
    const s = await site()
    const note = await s.page('note', 'Note')
    const key = await staged(s, 'Brought', [[note, 'Note there']])
    await s.ok(await s.edit(note, 'Note here', undefined, s.admin, true))
    const answer = (who: Harness, side: string) =>
      s.call(who, 'POST', `${WORKSPACES}/${key}/conflicts`, {
        page: note,
        answers: { 'body||': side },
      })
    expect((await answer(s.people.other, 'mine')).status).toBe(404)
    expect((await answer(s.people.editor, 'mine')).status).toBe(403)
    await s.ok(await answer(s.admin, 'mine'))
    expect((await s.viewOf(key, s.admin)) as unknown).toMatchObject({
      staged: true,
      changeOnly: true,
    })
    await s.ok(await s.merge(s.admin, key))
    expect((await s.inMain(note)).body).toBe('Note there')
  })
})

describe(`what is scheduled (${dialectUnderTest}, story 1149)`, () => {
  test('says what each does, and has one waiting for approval with a time asked for', async () => {
    const s = await site()
    const { editor, other } = s.people
    const [note, policy, free] = [
      await s.page('note', 'Note'),
      await s.page('policy', 'Policy'),
      await s.page('policy', 'Free'),
    ]
    const menu = await s.workspace('Menu', [[note, 'Note again']])
    await s.ok(await s.merge(editor, menu, { at: AT }))
    const terms = await s.workspace('Terms', [[policy, 'Policy again']])
    await s.send(terms, { at: '2090-01-01T09:00:00.000Z' })
    const none = await s.workspace('Whenever', [[free, 'Free again']])
    await s.send(none)
    const rows = await coming(editor)
    expect(rows.map((r) => [r.name, r.does, r.state, r.goLive?.at])).toEqual([
      ['Terms', '1 page edited', 'for-approval', '2090-01-01T09:00:00.000Z'],
      ['Menu', '1 page edited', 'scheduled', AT],
    ])
    expect(rows[0]).toMatchObject({ key: terms, mayPublish: false, mayUnschedule: false })
    expect((await coming(other)).map((r) => [r.key, r.name, r.owner, r.does])).toEqual([
      [undefined, undefined, 'editor@example.com', '1 page edited'],
      [undefined, undefined, 'editor@example.com', '1 page edited'],
    ])
    await s.approve(s.people.legal, terms)
    expect((await coming(editor)).map((r) => r.state)).toEqual(['scheduled', 'scheduled'])
  })
})
