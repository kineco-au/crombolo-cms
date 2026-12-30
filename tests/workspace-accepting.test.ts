/**
 * Story 842: what a workspace takes away is accepted by an approver, at any stage and once, by
 * the number of pages it is of as they are then; by its sender where nobody else is asked.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { ContentTypeRepository, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { make, releaseCall } from './support/releases.ts'
import { API, closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

const BODY = 'property-retired:policy.body'

interface Loss {
  id: string
  title: string
  loses?: string
  accepted: { by: { name: string }; note: string | null } | null
  rejected: { by: { name: string }; note: string | null } | null
  mine: string | null
  was: string | null
  undo?: { path?: string; page?: string; name: string }
}
interface Full {
  key: string
  state: string
  rejected: number
  toAccept: Loss[]
  stillToAccept: number
}
interface Pages {
  total: number
  hidden: number
  items: Array<{ name: string; where: string[]; does: string | null; was: string | null }>
}
interface Refusal {
  message?: string
  title?: string
  items?: string[]
  blockers?: string[]
  toAccept?: Loss[]
  asksSender?: boolean
}

const post = (s: Site, who: Harness, path: string, body: unknown = {}) =>
  s.call(who, 'POST', `${WORKSPACES}/${path}`, body)

/** `body` taken from Policy in a workspace, as the type designer saves it. */
async function withoutBody(s: Site, key: string) {
  const type = (await new ContentTypeRepository(s.db).byAlias('policy'))?.key
  const path = `${V1}/document-type/${type}`
  const own = (await (await s.ok(await s.call(s.admin, 'GET', path, undefined, key))).json()) as {
    properties: Array<{ alias: string }>
  }
  await s.ok(
    await s.call(
      s.admin,
      'PUT',
      path,
      { ...own, properties: own.properties.filter((p) => p.alias !== 'body') },
      key,
    ),
  )
}

/**
 * An administrator's workspace that changes Terms and Banner, deletes Cookies and takes `body`
 * from every policy: Legal and Brand are asked, and no workflow covers the type.
 */
async function tidy(s: Site) {
  const terms = await s.page('policy', 'Terms')
  const privacy = await s.page('policy', 'Privacy')
  const cookies = await s.page('policy', 'Cookies')
  const banner = await s.page('notice', 'Banner')
  const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Tidy' }), 201)
  const { key } = (await made.json()) as { key: string }
  await s.ok(await s.edit(terms, 'Terms new', key, s.admin))
  await s.ok(await s.edit(banner, 'Banner new', key, s.admin))
  await s.ok(await s.call(s.admin, 'PUT', `${V1}/document/${cookies}/move-to-recycle-bin`, {}, key))
  await withoutBody(s, key)
  return { key, terms, privacy, cookies, banner }
}

const full = async (s: Site, who: Harness, key: string) =>
  (await (await s.ok(await s.remote(who, 'GET', `approvals/workspaces/${key}`))).json()) as Full

const decide = (s: Site, who: Harness, key: string, verb: string, body: unknown = {}) =>
  s.remote(who, 'POST', `approvals/workspaces/${key}/${verb}`, body)

const refusal = async (response: Response, status = 409) => {
  const said = await response.text()
  expect(response.status, said).toBe(status)
  return JSON.parse(said) as Refusal
}

describe(`what a workspace takes away (${dialectUnderTest}, story 842)`, () => {
  test('is sent without being accepted, and stops an approval until an approver accepts it', async () => {
    const s = await site()
    const { key, terms } = await tidy(s)
    const checked = await s.ok(await post(s, s.admin, `${key}/send`, { check: true }))
    expect(await checked.json()).toMatchObject({
      asksSender: false,
      toAccept: [
        {
          id: BODY,
          title: 'Body removed from Policy',
          loses: '3 pages lose their body, 1 edited, 1 deleted',
          accepted: null,
        },
      ],
    })
    await s.ok(await post(s, s.admin, `${key}/send`), 201)
    const asked = await full(s, s.people.legal, key)
    expect(asked).toMatchObject({ stillToAccept: 1, toAccept: [{ id: BODY, accepted: null }] })

    // As an older command line asks it, saying nothing of what is lost.
    const left = await refusal(await decide(s, s.people.legal, key, 'approve'))
    expect(left.title).toBe('1 still to accept')
    expect(left.items?.join()).toContain(`Accept "${BODY}"`)

    // No workflow covers the type: any approver of the request accepts it.
    const marked = await s.call(
      s.people.legal,
      'POST',
      `${API}/approvals/workspace/${asked.key}/mark`,
      {
        item: BODY,
        mark: 'accepted',
      },
    )
    expect(await (await s.ok(marked)).json()).toMatchObject({
      stillToAccept: 0,
      toAccept: [{ mine: 'accepted', accepted: { by: { name: 'legal@example.com' } } }],
    })
    await s.ok(await decide(s, s.people.legal, key, 'approve'))

    // The other workflow sees who accepted it, and is not asked again.
    expect((await full(s, s.people.brand, key)).toAccept).toMatchObject([
      { mine: null, accepted: { by: { name: 'legal@example.com' } } },
    ])
    expect((await s.approve(s.people.brand, key)).state).toBe('published')
    expect((await s.inMain(terms)).body).toBeUndefined()
  })

  test('an approver sees how many pages a deleted template drew, and how many are live (story 837)', async () => {
    const s = await site()
    const terms = await s.page('policy', 'Terms')
    await s.page('policy', 'Privacy')
    const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Tidy' }), 201)
    const { key } = (await made.json()) as { key: string }
    await s.ok(await s.edit(terms, 'Terms new', key, s.admin))
    const workspace = await new WorkspaceRepository(s.db).byKey(key)
    const path = 'components/content-types/policy.tsx'
    await new WorkspaceFileRepository(s.db).write(workspace?.id as number, path, null)
    await s.ok(await post(s, s.admin, `${key}/send`), 201)
    const asked = await full(s, s.people.legal, key)
    expect(asked).toMatchObject({
      stillToAccept: 1,
      toAccept: [
        { id: `file-removed:${path}`, loses: '2 pages lose their template, 2 live, 1 edited' },
      ],
    })
    const own = await s.people.legal.json<{ toAccept: Loss[] }>(
      `${API}/approvals/workspace/${asked.key}`,
    )
    expect(own.toAccept[0]?.loses).toBe('2 pages lose their template, 2 live, 1 edited')
    // One more page drawn by it is asked about again.
    await s.ok(
      await decide(s, s.people.legal, key, 'mark', {
        item: `file-removed:${path}`,
        mark: 'accepted',
      }),
    )
    await s.page('policy', 'Returns')
    expect((await full(s, s.people.legal, key)).toAccept).toMatchObject([
      { accepted: null, was: '2 pages' },
    ])
  })

  test('the pages it is of are listed, those the workspace changes first', async () => {
    aboutMain('1123')
    const s = await site()
    const { key } = await tidy(s)
    const never = await s.call(s.admin, 'POST', `${V1}/document`, {
      documentType: { id: (await new ContentTypeRepository(s.db).byAlias('policy'))?.key },
      template: null,
      parent: null,
      values: [{ alias: 'body', culture: null, segment: null, value: 'Draft' }],
      variants: [{ culture: null, segment: null, name: 'Drafted' }],
    })
    await s.ok(never, 201)
    const said = [
      ['Terms', 'edited', null],
      ['Cookies', 'deleted', null],
      ['Privacy', null, null],
      ['Drafted', null, 'never-published'],
    ]
    const rows = (pages: Pages) => pages.items.map((p) => [p.name, p.does, p.was])
    const listed = (query: string) => `losing?item=${encodeURIComponent(BODY)}${query}`
    const own = await s.admin.json<Pages>(`${WORKSPACES}/${key}/${listed('')}`)
    expect(own).toMatchObject({ total: 4, hidden: 0 })
    expect(rows(own)).toEqual(said as never)
    expect(
      rows(await s.admin.json<Pages>(`${WORKSPACES}/${key}/${listed('&skip=1&take=1')}`)),
    ).toEqual([said[1]] as never)

    await s.ok(await post(s, s.admin, `${key}/send`), 201)
    const request = (await full(s, s.people.legal, key)).key
    const theirs = await s.people.legal.json<Pages>(
      `${API}/approvals/workspace/${request}/${listed('')}`,
    )
    expect(rows(theirs)).toEqual(said as never)
    const remote = await s.ok(
      await s.remote(s.people.legal, 'GET', `approvals/workspaces/${key}/${listed('')}`),
    )
    expect(rows((await remote.json()) as Pages)).toEqual(said as never)
    // Someone who neither works in it nor approves it.
    expect(
      (await s.remote(s.people.other, 'GET', `approvals/workspaces/${key}/${listed('')}`)).status,
    ).toBe(403)
    expect(
      (await s.remote(s.people.legal, 'GET', `approvals/workspaces/${key}/losing?item=nothing`))
        .status,
    ).toBe(404)
  })

  test('a count that has grown is accepted again; one that has not stands', async () => {
    const s = await site()
    const { key } = await tidy(s)
    await s.ok(await post(s, s.admin, `${key}/send`), 201)
    await s.ok(await decide(s, s.people.legal, key, 'approve', { accept: [BODY] }))
    await s.page('policy', 'Returns')
    const grown = await full(s, s.people.brand, key)
    expect(grown).toMatchObject({
      stillToAccept: 1,
      toAccept: [
        {
          accepted: null,
          was: '3 pages',
          loses: '4 pages lose their body, 1 edited, 1 deleted',
        },
      ],
    })
    expect((await refusal(await decide(s, s.people.brand, key, 'approve'))).title).toBe(
      '1 still to accept',
    )
    // By its kind, as by its id.
    const done = await s.approve(s.people.brand, key, { accept: ['property-retired'] })
    expect(done.state).toBe('published')
  })

  test('rejected, it blocks the approval of whoever rejected it until they take that back', async () => {
    const s = await site()
    const { key } = await tidy(s)
    await s.ok(await post(s, s.admin, `${key}/send`), 201)
    const mark = (who: Harness, item: string, mark: string | null, note?: string) =>
      decide(s, who, key, 'mark', { item, mark, ...(note ? { note } : {}) })
    await s.ok(await mark(s.people.legal, 'Body removed from Policy', 'rejected', 'Still shown'))
    expect(await full(s, s.people.legal, key)).toMatchObject({
      state: 'waiting',
      rejected: 1,
      toAccept: [{ mine: 'rejected', rejected: { note: 'Still shown' } }],
    })
    expect((await refusal(await decide(s, s.people.legal, key, 'approve'))).title).toBe(
      '1 rejected: the whole workspace goes back',
    )
    // Brand accepts it for its own approval; Legal's rejection stands until Legal takes it back.
    await s.ok(await decide(s, s.people.brand, key, 'approve', { accept: [BODY] }))
    await refusal(await decide(s, s.people.legal, key, 'approve'))
    await s.ok(await mark(s.people.legal, BODY, null))
    expect((await s.approve(s.people.legal, key)).state).toBe('published')
  })

  test('sent back, its sender sees who said what, and undoes the change to the type', async () => {
    const s = await site()
    const { key } = await tidy(s)
    await s.ok(await post(s, s.admin, `${key}/send`), 201)
    await s.ok(await decide(s, s.people.legal, key, 'mark', { item: BODY, mark: 'rejected' }))
    await s.ok(await decide(s, s.people.legal, key, 'send-back', { note: 'Nearly' }))
    const { past } = await s.admin.json<{
      past: Array<{ state: string; standing: { toAccept: Loss[] } }>
    }>(`${WORKSPACES}/${key}/request`)
    expect(past[0]).toMatchObject({
      state: 'sent-back',
      standing: { toAccept: [{ id: BODY, rejected: { by: { name: 'legal@example.com' } } }] },
    })
    // Sent again as it is, the rejection is still there.
    await s.ok(await post(s, s.admin, `${key}/send`), 201)
    expect((await full(s, s.people.legal, key)).toAccept[0]?.rejected).not.toBeNull()
    await s.ok(await post(s, s.admin, `${key}/withdraw`))

    const before = await s.ok(await post(s, s.admin, `${key}/send`, { check: true }))
    const [lost] = ((await before.json()) as { toAccept: Loss[] }).toAccept
    const undo = lost?.undo
    expect(undo).toEqual({ path: 'components/content-types/policy.type.ts', name: 'Policy' })
    await s.ok(
      await s.call(s.admin, 'DELETE', `${WORKSPACES}/${key}/changes`, {
        path: undo?.path,
      }),
    )
    const checked = await s.ok(await post(s, s.admin, `${key}/send`, { check: true }))
    expect(await checked.json()).toMatchObject({ toAccept: [] })
  })

  test('accepted by its sender, it stands and its approvers are shown it', async () => {
    const s = await site()
    const { key } = await tidy(s)
    await s.ok(await post(s, s.admin, `${key}/send`, { accept: ['property-retired'] }), 201)
    const shown = await full(s, s.people.legal, key)
    expect(shown.stillToAccept).toBe(0)
    expect(shown.toAccept[0]?.accepted?.by.name).toBeTruthy()
    await s.ok(await decide(s, s.people.legal, key, 'approve'))
    // It stands for as many pages as it was of.
    await s.page('policy', 'Returns')
    expect((await full(s, s.people.brand, key)).toAccept[0]).toMatchObject({ was: '3 pages' })
    await refusal(await decide(s, s.people.brand, key, 'approve'))
  })

  test('with every workflow skipped, its sender accepts it, the deleted pages among them', async () => {
    const s = await site()
    const { key } = await tidy(s)
    const skip = ['legalReview', 'brandReview']
    const asked = await refusal(await post(s, s.admin, `${key}/send`, { check: true, skip }))
    expect(asked.message).toBe('2 still to accept')
    expect(asked.asksSender).toBe(true)
    expect(asked.toAccept?.map((l) => l.title).sort()).toEqual([
      'Body removed from Policy',
      'Cookies deleted',
    ])
    await refusal(await post(s, s.admin, `${key}/send`, { skip, accept: [BODY] }))
    const sent = await s.ok(
      await post(s, s.admin, `${key}/send`, { skip, accept: [BODY, 'page-deleted'] }),
      201,
    )
    expect(await sent.json()).toMatchObject({ state: 'published' })
  })

  test('at a set time it goes live on what was accepted, and not where more would go', async () => {
    const s = await site()
    const run = async (more: boolean) => {
      const at = new Date(Date.now() + 3 * 3600_000)
      await s.ok(await post(s, s.admin, `${key}/send`, { at: at.toISOString() }), 201)
      await s.ok(await decide(s, s.people.legal, key, 'approve', { accept: [BODY] }))
      await s.ok(await decide(s, s.people.brand, key, 'approve'))
      if (more) await s.page('policy', 'Returns')
      return s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    }
    const { key } = await tidy(s)
    const stopped = await run(true)
    expect(stopped.published).toEqual([])
    expect(stopped.failed).toHaveLength(1)
    expect((await s.viewOf(key, s.admin)).goLive?.state).toBe('not-published')
    await s.ok(await post(s, s.admin, `${key}/reopen`))
    expect((await run(false)).published).toEqual([key])
  })

  test('scheduled with no approval, it stops the same way', async () => {
    const s = await site()
    await s.page('policy', 'Terms')
    const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Type' }), 201)
    const { key } = (await made.json()) as { key: string }
    await withoutBody(s, key)
    const at = new Date(Date.now() + 3 * 3600_000)
    const schedule = (accept: string[]) =>
      post(s, s.admin, `${key}/publish`, { at: at.toISOString(), accept })
    await refusal(await schedule([]))
    await s.ok(await schedule(['property-retired']))
    await s.page('policy', 'Returns')
    await s.admin.server.runScheduledWorkspaces(new Date(Date.now() + 6 * 60_000))
    expect((await s.viewOf(key, s.admin)).goLive?.state).toBe('cannot-publish')
    const run = await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    expect(run.published).toEqual([])
  })

  test('published in a release on what was accepted, and refused where more would go', async () => {
    const s = await site()
    const { key } = await tidy(s)
    await s.ok(await post(s, s.admin, `${key}/send`, { hold: true }), 201)
    await s.ok(await decide(s, s.people.legal, key, 'approve', { accept: [BODY] }))
    await s.ok(await decide(s, s.people.brand, key, 'approve'))
    const release = await make(s, s.admin, 'January launch', [key])
    const returns = await s.page('policy', 'Returns')
    const publish = () => releaseCall(s, s.admin, 'POST', `${release.key}/publish`, {})
    expect((await publish()).status).toBe(409)
    await s.ok(await s.call(s.admin, 'DELETE', `${V1}/document/${returns}`))
    await s.ok(await publish())
  })

  test('published without approval, whoever does it accepts what nobody has', async () => {
    const s = await site()
    const { key } = await tidy(s)
    await s.ok(await post(s, s.admin, `${key}/send`), 201)
    const without = (accept: string[]) =>
      post(s, s.admin, `${key}/without-approval`, { reason: 'Recall', accept })
    const left = await refusal(await without([]))
    expect(left.message).toBe('2 still to accept')
    await s.ok(await without([BODY, 'page-deleted']))
  })
})
