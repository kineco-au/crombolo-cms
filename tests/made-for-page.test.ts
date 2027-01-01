/**
 * Story 1118: *Publish…* and *Unpublish…* on a page in Main: one request makes a change with no
 * workspace, named after the page, that takes it down or brings it back (`asChange` of
 * `publishing/unpublish` and `bring-back`), and `GET workspaces/in-main` says which is offered.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { MAIN_MERGE_ONLY_WORDS } from '@crombolo/content'
import { UserGroupRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'
import { askedView, askTo, groupLike, requestsIn } from './support/publish-requests.ts'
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

const DOWN = 'Draft'
const LIVE = 'Published'

interface Answer {
  outcome: string
  reasons?: string[]
  change?: { key: string; name: string }
}
const asks = async (
  s: Site,
  who: Harness,
  action: 'unpublish' | 'bring-back',
  page: string,
  more: Record<string, unknown> = {},
) =>
  (await (
    await s.ok(
      await s.call(who, 'POST', `${API}/publishing/${action}`, { page, asChange: true, ...more }),
    )
  ).json()) as Answer

const waiting = async (who: Harness) =>
  (
    await who.json<{ items: Array<{ workspaceKey: string; name: string; does: string }> }>(
      `${API}/changes?state=open`,
    )
  ).items.map(({ name, does }) => [name, does])

const workspacesOf = async (who: Harness) =>
  (await who.json<{ items: Array<{ name: string; changeOnly?: boolean }> }>(WORKSPACES)).items
    .slice(1)
    .filter((w) => !w.changeOnly)
    .map((w) => w.name)

const offered = async (who: Harness, ...pages: string[]) =>
  (
    await who.json<{
      items: Array<{ key: string; live: boolean; cultures: unknown[]; may: unknown; asks: unknown }>
    }>(`${WORKSPACES}/in-main?${new URLSearchParams(pages.map((page) => ['page', page]))}`)
  ).items

/** All that publishing it asks to be accepted, accepted. */
async function publishes(s: Site, who: Harness, key: string, body: Record<string, unknown> = {}) {
  const { findings } = await who.json<{ findings: Array<{ id: string }> }>(
    `${WORKSPACES}/${key}/publish`,
  )
  return s.ok(await s.merge(who, key, { accept: findings.map(({ id }) => id), ...body }))
}

describe(`a page of Main taken down or put up by a change (${dialectUnderTest})`, () => {
  test('makes one named after the page, and Main is as it was until it is published', async () => {
    const s = await site()
    const { editor } = s.people
    const note = await s.page('note', 'Note')

    const down = await asks(s, editor, 'unpublish', note)
    expect(down).toMatchObject({ outcome: 'done', change: { name: 'Note' } })
    expect(await waiting(editor)).toEqual([['Note', '1 page unpublished']])
    expect(await workspacesOf(editor)).toEqual([])
    expect((await s.inMain(note)).state).toBe(LIVE)
    await publishes(s, editor, down.change?.key as string)
    expect((await s.inMain(note)).state).toBe(DOWN)

    const up = await asks(s, editor, 'bring-back', note)
    expect(up).toMatchObject({ outcome: 'done', change: { name: 'Note' } })
    expect(await waiting(editor)).toEqual([['Note', '1 page brought back']])
    expect((await s.inMain(note)).state).toBe(DOWN)
    await publishes(s, editor, up.change?.key as string)
    expect(await s.inMain(note)).toEqual({ body: 'Note first', state: LIVE })
  })

  test('can be given a time, put up until one, and discarded', async () => {
    const s = await site()
    const { editor } = s.people
    const note = await s.page('note', 'Note')
    const at = (hours: number) => new Date(Date.now() + hours * 3_600_000)
    const first = (await asks(s, editor, 'unpublish', note)).change?.key as string
    await s.ok(await s.call(editor, 'DELETE', `${WORKSPACES}/${first}`), 204)
    expect(await waiting(editor)).toEqual([])

    const down = (await asks(s, editor, 'unpublish', note)).change?.key as string
    await publishes(s, editor, down, { at: at(1).toISOString() })
    expect((await s.inMain(note)).state).toBe(LIVE)
    await s.admin.server.runScheduledWorkspaces(at(1.01))
    expect((await s.inMain(note)).state).toBe(DOWN)

    const up = (await asks(s, editor, 'bring-back', note)).change?.key as string
    await publishes(s, editor, up, { until: at(3).toISOString() })
    expect((await s.inMain(note)).state).toBe(LIVE)
    await s.admin.server.runScheduledWorkspaces(at(3.01))
    expect((await s.inMain(note)).state).toBe(DOWN)
  })

  test('leaves nothing where it is refused, with the reason', async () => {
    const s = await site()
    const { editor, writer } = s.people
    const note = await s.page('note', 'Note')
    const groups = new UserGroupRepository(s.db)
    const writers = await groups.byAlias('writer')
    await groups.save({
      ...(writers as NonNullable<typeof writers>),
      permissions: ['Umb.Document.Read'],
    })
    for (const [who, action, page, reason] of [
      [writer, 'unpublish', note, 'You may not do that to this page.'],
      [editor, 'bring-back', note, 'This page is live already.'],
      [editor, 'unpublish', crypto.randomUUID(), 'There is no such page.'],
    ] as const)
      expect(await asks(s, who, action, page)).toMatchObject({
        outcome: 'refused',
        reasons: [reason],
      })
    await publishes(s, editor, (await asks(s, editor, 'unpublish', note)).change?.key as string)
    expect(await asks(s, editor, 'unpublish', note)).toMatchObject({
      outcome: 'refused',
      reasons: ['This page is not live.'],
    })
    for (const who of [editor, writer]) {
      expect(await waiting(who)).toEqual([])
      expect(await workspacesOf(who)).toEqual([])
    }
    const saves = await s.call(editor, 'POST', `${API}/publishing/publish`, {
      page: note,
      asChange: true,
    })
    expect(saves.status).toBe(400)
  })

  test('a page a workflow covers goes the same way, and is sent for approval', async () => {
    const s = await site()
    const { editor, legal } = s.people
    const policy = await s.page('policy', 'Policy')
    const down = (await asks(s, editor, 'unpublish', policy)).change?.key as string
    await publishes(s, editor, down)
    const key = (await asks(s, editor, 'bring-back', policy)).change?.key as string
    expect((await s.merge(editor, key)).status).toBe(409)
    await s.send(key)
    expect((await s.inMain(policy)).state).toBe(DOWN)
    await s.approve(legal, key)
    expect((await s.inMain(policy)).state).toBe(LIVE)
  })
})

describe(`by someone who may change a page and not publish it (${dialectUnderTest})`, () => {
  test('makes a change they request, which they can’t publish themselves', async () => {
    const s = await site()
    const { editor, writer } = s.people
    const note = await s.page('note', 'Note')
    for (const [action, stood, stands] of [
      ['unpublish', LIVE, DOWN],
      ['bring-back', DOWN, LIVE],
    ] as const) {
      const made = await asks(s, writer, action, note)
      expect(made).toMatchObject({ outcome: 'done', change: { name: 'Note' } })
      const key = made.change?.key as string
      expect((await askedView(key, writer)).mayAsk).toBe(true)
      for (const body of [{}, { at: new Date(Date.now() + 3_600_000).toISOString() }]) {
        const refused = await s.merge(writer, key, body)
        expect(refused.status).toBeGreaterThanOrEqual(400)
        expect(await refused.text()).toContain('may not')
      }
      expect((await s.inMain(note)).state).toBe(stood)
      await s.ok(await askTo(s, key, writer), 201)
      expect((await requestsIn(editor)).map(({ workspace }) => workspace?.key)).toContain(key)
      await publishes(s, editor, key)
      expect((await s.inMain(note)).state).toBe(stands)
    }
  })

  test('without `asChange` is refused in Main and in a workspace, each in its own words', async () => {
    const s = await site()
    const { writer } = s.people
    const note = await s.page('note', 'Note')
    const made = await s.ok(await s.call(writer, 'POST', WORKSPACES, { name: 'Sale' }), 201)
    const { key } = (await made.json()) as { key: string }
    for (const [workspace, reason] of [
      [undefined, MAIN_MERGE_ONLY_WORDS],
      [key, 'You may not do that to this page.'],
    ] as const) {
      const body = { page: note }
      const answer = await s.call(writer, 'POST', `${API}/publishing/unpublish`, body, workspace)
      expect(await answer.json()).toMatchObject({
        outcome: 'refused',
        reasons: [reason],
      })
    }
    expect((await s.inMain(note)).state).toBe(LIVE)
  })

  test('sends it for approval where a workflow covers it', async () => {
    const s = await site()
    const { editor, writer, legal } = s.people
    const policy = await s.page('policy', 'Policy')
    // The workflow approves no taking down, so that is requested.
    const down = (await asks(s, writer, 'unpublish', policy)).change?.key as string
    await s.ok(await askTo(s, down, writer), 201)
    await publishes(s, editor, down)
    const up = (await asks(s, writer, 'bring-back', policy)).change?.key as string
    expect((await askedView(up, writer)).mayAsk).toBe(false)
    await s.ok(await s.call(writer, 'POST', `${WORKSPACES}/${up}/send`, {}), 201)
    await s.approve(legal, up)
    expect((await s.inMain(policy)).state).toBe(LIVE)
  })
})

describe(`which of the two is offered (${dialectUnderTest})`, () => {
  test('by whether the page is live and what the person may do, for several at once', async () => {
    const s = await site()
    const { editor, writer } = s.people
    const [up, down] = [await s.page('note', 'Up'), await s.page('note', 'Down')]
    await publishes(s, editor, (await asks(s, editor, 'unpublish', down)).change?.key as string)
    const all = { unpublish: true, bringBack: true }
    const none = { unpublish: false, bringBack: false }
    expect(await offered(editor, up, down, crypto.randomUUID())).toEqual([
      { key: up, live: true, cultures: [], may: all, asks: none },
      { key: down, live: false, cultures: [], may: all, asks: none },
    ])
    const of = async (who: Harness, page: string) =>
      (await offered(who, page)).map(({ may, asks }) => ({ may, asks }))
    // With a workflow or without one.
    for (const page of [up, await s.page('policy', 'Policy')])
      expect(await of(writer, page)).toEqual([{ may: none, asks: all }])
    await groupLike(s, 'writer', 'Readers', { permissions: ['Umb.Document.Read'] })
    const reader = await signInAsGroup(s.admin, 'readers')
    expect(await of(reader, up)).toEqual([{ may: none, asks: none }])

    const groups = new UserGroupRepository(s.db)
    const editors = await groups.byAlias('editor')
    await groups.save({
      ...(editors as NonNullable<typeof editors>),
      permissions: (editors?.permissions ?? []).filter((p) => p !== 'Umb.Document.Unpublish'),
    })
    expect(await of(editor, up)).toEqual([
      {
        may: { unpublish: false, bringBack: true },
        asks: { unpublish: true, bringBack: false },
      },
    ])
  })

  test('by each language of a page in several, which are named as it is made', async () => {
    const s = await languageSite({ varies: true, workspaces: true })
    try {
      const { h } = s
      const home = await s.page({ [EN]: 'Home', [DA]: 'Hjem' }, { [EN]: 'Welcome', [DA]: 'Hej' })
      const asked = async (action: string, cultures: string[]) => {
        const body = { page: home, asChange: true, cultures }
        const answer = await h.post(`${API}/publishing/${action}`, body)
        return (await answer.json()) as Answer
      }
      const published = async ({ change }: Answer) => {
        const route = `${WORKSPACES}/${change?.key}/publish`
        const { findings } = await h.json<{ findings: Array<{ id: string }> }>(route)
        const answer = await h.post(route, { accept: findings.map(({ id }) => id) })
        expect(answer.status, await answer.clone().text()).toBe(200)
      }
      const cultures = (danish: boolean) => [
        { culture: EN, live: true },
        { culture: DA, live: danish },
      ]
      expect(await offered(h, home)).toMatchObject([{ live: true, cultures: cultures(true) }])
      const down = await asked('unpublish', [DA])
      expect(await waiting(h)).toEqual([[down.change?.name as string, '1 page unpublished']])
      await published(down)
      expect(await offered(h, home)).toMatchObject([{ live: true, cultures: cultures(false) }])
      expect(await asked('unpublish', [DA])).toMatchObject({
        outcome: 'refused',
        reasons: ['This page is not live.'],
      })
      const up = await asked('bring-back', [DA])
      expect((await waiting(h)).map(([, does]) => does)).toEqual(['1 page brought back'])
      await published(up)
      expect(await offered(h, home)).toMatchObject([{ live: true, cultures: cultures(true) }])
    } finally {
      await s.close()
    }
  })

  test('nothing of a page in the recycle bin', async () => {
    const s = await site()
    const note = await s.page('note', 'Note')
    await s.ok(
      await s.admin.call(`${V1}/document/${note}/move-to-recycle-bin`, {
        method: 'PUT',
        headers: { 'crombolo-accept': 'scheduled' },
      }),
    )
    expect(await offered(s.people.editor, note)).toEqual([])
  })
})
