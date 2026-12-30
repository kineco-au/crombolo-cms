/**
 * Story 816: a page with a public access rule is removed with its rule, and a page another uses
 * as its sign-in or no-access page is not removed, saying which use it: from the tree, the
 * recycle bin, a branch, a selection and a workspace, for whoever may open them.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { NodeRepository } from '@crombolo/data'
import { siteDocumentOperations } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { type AccessSite, accessSite } from './support/access-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, V1 } from './support/harness.ts'

const open: AccessSite[] = []
afterEach(async () => {
  for (const site of open.splice(0)) {
    await site.h.db.close().catch(() => {})
    rmSync(site.root, { recursive: true, force: true })
  }
})

async function site() {
  const s = await accessSite({ workspaces: true, workspacesHost: '{workspace}.preview.test' })
  open.push(s)
  return s
}

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const USED = 'Used as the sign-in or no-access page of "Members". Give that page another first.'

const detail = async (response: Response) => ((await response.json()) as { detail?: string }).detail
const refused = async (response: Response, says: string) => {
  const text = await response.clone().text()
  expect(response.status, text).toBe(409)
  expect(await detail(response)).toBe(says)
}
const done = async (response: Response) =>
  expect(response.status, await response.clone().text()).toBe(200)
const heading = (body: string) => /<h1>([^<]*)<\/h1>/.exec(body)?.[1]

describe(`a restricted page is removed with its rule (${dialectUnderTest}, story 816)`, () => {
  test('from the tree, telling the other servers', async () => {
    const s = await site()
    const before = await s.instructions()
    await done(await s.del(s.members))
    expect(await s.there(s.members)).toBe(false)
    expect(await s.rules()).toEqual([])
    expect((await s.instructions()).slice(before.length)).toContainEqual({ publicAccess: true })
  }, 30_000)

  test('from the recycle bin, and by emptying it', async () => {
    const s = await site()
    await done(await s.trash(s.members))
    expect(await s.rules()).toEqual(['Members'])
    await done(await s.delFromBin(s.members))
    expect(await s.rules()).toEqual([])

    const again = await s.page('Club')
    await s.restrict(again)
    await done(await s.trash(again))
    await done(await s.emptyBin())
    expect(await s.there(again)).toBe(false)
    expect(await s.rules()).toEqual([])
  }, 30_000)

  test('within a branch, its sign-in page in it or not', async () => {
    const s = await site()
    const area = await s.page('Area')
    const inner = await s.page('Inner', area)
    const own = await s.page('Own sign-in', area)
    await s.restrict(inner, { login: own })
    await done(await s.trash(area))
    await done(await s.delFromBin(area))
    expect(await s.rules()).toEqual(['Members'])
    expect(await s.there(inner)).toBe(false)
  }, 30_000)
})

describe(`a page others use to sign in stays (${dialectUnderTest}, story 816)`, () => {
  test('it is neither deleted nor moved to the bin, by itself or in a branch', async () => {
    const s = await site()
    for (const key of [s.login, s.denied]) {
      await refused(await s.trash(key), USED)
      await refused(await s.del(key), USED)
      expect(await s.there(key)).toBe(true)
    }
    const area = await s.page('Area')
    await done(await s.put(`${V1}/document/${s.login}/move`, { target: { id: area } }))
    await refused(await s.trash(area), USED)
    await refused(await s.del(area), USED)
    // It stays private, with its way in.
    expect(heading(await (await s.visit('/members')).text())).toBe('Login')
  }, 30_000)

  test('every page using it is named, once', async () => {
    const s = await site()
    await s.restrict(await s.page('Club'), { login: s.login, denied: s.login })
    await refused(
      await s.trash(s.login),
      'Used as the sign-in or no-access page of "Members" and "Club". Give those pages another first.',
    )
  }, 30_000)

  test('given another, it goes', async () => {
    const s = await site()
    const other = await s.page('Other sign-in')
    await done(await s.put(`${V1}/document/${s.members}/public-access`, s.rule({ login: other })))
    await done(await s.trash(s.login))
  }, 30_000)

  test('with the restricted page in the bin it follows, and is deleted after it or with it', async () => {
    const s = await site()
    const own = await s.page('Bound')
    await s.restrict(own, { login: s.members, denied: s.members })
    await done(await s.trash(own))
    await done(await s.trash(s.members))
    await done(await s.trash(s.login))
    await refused(
      await s.delFromBin(s.login),
      'Used as the sign-in or no-access page of "Members" (in the recycle bin). Delete that page first.',
    )
    await done(await s.emptyBin())
    expect(await s.there(s.login)).toBe(false)
    expect(await s.rules()).toEqual([])
  }, 30_000)

  test('a bin holding a page that one outside it uses is not emptied', async () => {
    const s = await site()
    const other = await s.page('Other')
    await done(await s.trash(other))
    // As a site from before this story may stand: the sign-in page in the bin, its user not.
    await s.binWithoutAsking(s.login)
    await refused(await s.emptyBin(), USED)
    expect(await s.there(other)).toBe(true)
    expect(await s.there(s.login)).toBe(true)
    expect(await s.rules()).toEqual(['Members'])
  }, 30_000)

  test('a restricted page is not restored, or moved out of the bin, before its sign-in page', async () => {
    aboutMain('1119')
    const s = await site()
    await done(await s.trash(s.members))
    await done(await s.trash(s.login))
    const says =
      'The sign-in or no-access page of "Members" is in the recycle bin. Restore it first.'
    await refused(await s.restore(s.members), says)
    await refused(await s.put(`${V1}/document/${s.members}/move`, { target: null }), says)
    expect((await new NodeRepository(s.h.server.db).byKey(s.members))?.trashed).toBe(true)
    await done(await s.restore(s.login))
    await done(await s.restore(s.members))
    expect(await s.rules()).toEqual(['Members'])
  }, 30_000)

  test('a page in the bin is not taken as a sign-in page', async () => {
    const s = await site()
    const other = await s.page('Other')
    await done(await s.trash(other))
    const set = await s.put(`${V1}/document/${s.members}/public-access`, s.rule({ login: other }))
    expect(set.status).toBe(404)
    expect(await s.rules()).toEqual(['Members'])
  }, 30_000)

  test('someone who may not open the page is told there is one, not its name', async () => {
    const s = await site()
    const area = await s.page('Area')
    await done(await s.put(`${V1}/document/${s.login}/move`, { target: { id: area } }))
    const editor = await s.editorOf(area)
    await refused(
      await editor.put(`${V1}/document/${s.login}/move-to-recycle-bin`, {}),
      'Used as the sign-in or no-access page of another page. Give that page another first.',
    )
  }, 30_000)

  test('a selection is one removal, checked in a dry run as it is made', async () => {
    const s = await site()
    const { operations } = await siteDocumentOperations(s.h.server.db, s.h.server.config)
    const by = { kind: 'operator', name: 'the command line', origin: { source: 'cli' } } as const
    const one = await operations.trashMany(by, [s.login], { dryRun: true })
    expect(one).toMatchObject({ ok: false, kind: 'conflict', reason: USED })
    const all = [s.login, s.denied, s.members]
    expect((await operations.trashMany(by, all, { dryRun: true })).ok).toBe(true)
    expect((await operations.trashMany(by, all)).ok).toBe(true)
    // Out of the bin as one, too.
    const back = await operations.moveMany(by, [s.members, s.login, s.denied], null)
    expect(back.ok, JSON.stringify(back)).toBe(true)
    expect(await s.rules()).toEqual(['Members'])
  }, 30_000)
})

describe(`in a workspace (${dialectUnderTest}, story 816)`, () => {
  const opened = async (s: AccessSite, name = 'Work') => {
    const made = await s.send('POST', WORKSPACES, { name })
    expect(made.status).toBe(201)
    return ((await made.json()) as { key: string }).key
  }
  const publish = (s: AccessSite, workspace: string, h: Harness = s.h) =>
    h.post(`${WORKSPACES}/${workspace}/publish`, { accept: ['page-deleted'] })
  const findings = async (s: AccessSite, workspace: string, h: Harness = s.h) =>
    (
      await h.json<{ findings: Array<{ id: string; says: string; blocking?: boolean }> }>(
        `${WORKSPACES}/${workspace}/publish`,
      )
    ).findings
      .filter((f) => f.blocking)
      .map((f) => f.says)

  test('publishing one that deletes a restricted page takes its rule with it', async () => {
    const s = await site()
    for (const [name, remove] of [
      ['Trashed', 'trash'],
      ['Deleted', 'del'],
    ] as const) {
      const page = await s.page(name)
      await s.restrict(page)
      const work = await opened(s, name)
      await done(await s[remove](page, work))
      await done(await publish(s, work))
    }
    // Both at once, the sign-in page first, and one moved out of its branch keeping its rule.
    const area = await s.page('Area')
    const [login, club, staying] = [
      await s.page('Area sign-in', area),
      await s.page('Club'),
      await s.page('Staying', area),
    ]
    await s.restrict(club, { login, denied: login })
    await s.restrict(staying)
    const work = await opened(s, 'Both')
    await done(await s.del(club, work))
    await done(await s.send('PUT', `${V1}/document/${staying}/move`, { target: null }, work))
    await done(await s.del(area, work))
    await done(await publish(s, work))
    // In the bin a page keeps its rule; deleted, it is gone.
    expect(await s.rules()).toEqual(['Members', 'Trashed', 'Staying'])
  }, 60_000)

  test('a page Main or the workspace uses is not removed there', async () => {
    const s = await site()
    const work = await opened(s)
    await refused(await s.trash(s.login, work), USED)
    await refused(await s.del(s.login, work), USED)
    const mine = await s.page('Mine', null, work)
    await s.restrict(s.denied, { login: mine, denied: mine }, work)
    await refused(
      await s.trash(mine, work),
      'Used as the sign-in or no-access page of "Denied". Give that page another first.',
    )
    // Its own rule stands over Main's: with another page there, Main's sign-in page may go.
    await done(
      await s.send(
        'PUT',
        `${V1}/document/${s.members}/public-access`,
        s.rule({ login: mine, denied: mine }),
        work,
      ),
    )
    await done(await s.trash(s.login, work))
    await done(await publish(s, work))
    expect(await s.rules()).toEqual(['Members', 'Denied'])
  }, 60_000)

  test('Main using a page the workspace removes stops its publishing, saying so', async () => {
    const s = await site()
    const page = await s.page('Spare')
    const work = await opened(s)
    await done(await s.trash(page, work))
    await done(await s.put(`${V1}/document/${s.members}/public-access`, s.rule({ login: page })))
    expect(await findings(s, work)).toEqual([USED])
    const stopped = await publish(s, work)
    expect(stopped.status).toBe(409)
    expect(((await stopped.json()) as { blockers: string[] }).blockers).toEqual([USED])
    expect((await new NodeRepository(s.h.server.db).byKey(page))?.trashed).toBe(false)
    await done(await s.put(`${V1}/document/${s.members}/public-access`, s.rule()))
    await done(await publish(s, work))
  }, 60_000)

  test('whoever may not open the page using it is not told its name as they publish', async () => {
    const s = await site()
    const area = await s.page('Area')
    const page = await s.page('Spare', area)
    const editor = await s.editorOf(area)
    const made = await editor.post(WORKSPACES, { name: 'Theirs' })
    expect(made.status, await made.clone().text()).toBe(201)
    const { key: work } = (await made.json()) as { key: string }
    const binned = await editor.call(`${V1}/document/${page}/move-to-recycle-bin`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': work },
      body: '{}',
    })
    await done(binned)
    await done(await s.put(`${V1}/document/${s.members}/public-access`, s.rule({ login: page })))
    const says =
      'Used as the sign-in or no-access page of another page. Give that page another first.'
    const shown = await editor.call(`${WORKSPACES}/${work}/publish`)
    const stopped = await publish(s, work, editor)
    expect(stopped.status).toBe(409)
    for (const text of [await shown.text(), await stopped.text()]) {
      expect(text).toContain(says)
      expect(text).not.toContain('Members')
      expect(text).not.toContain(s.members)
    }
  }, 60_000)

  test('its rule naming a page Main has since removed is said before it is published', async () => {
    const s = await site()
    const page = await s.page('Spare')
    const club = await s.page('Club')
    const work = await opened(s)
    await s.restrict(club, { login: page }, work)
    await done(await s.trash(page))
    expect(await findings(s, work)).toEqual([
      '"Club": who may see it names its sign-in page, which is in the recycle bin in Main.',
    ])
    expect((await publish(s, work)).status).toBe(409)
    await done(await s.delFromBin(page))
    const gone = `"Club": who may see it names its sign-in page (${page}), which Main does not have.`
    expect(await findings(s, work)).toEqual([gone])
    const stopped = await publish(s, work)
    expect(stopped.status).toBe(409)
    expect(((await stopped.json()) as { blockers: string[] }).blockers).toEqual([gone])
    expect(await s.rules()).toEqual(['Members'])
    await s.restrict(club, {}, work, 'PUT')
    await done(await publish(s, work))
    expect(await s.rules()).toEqual(['Members', 'Club'])
  }, 60_000)

  test('the two published together stand as one', async () => {
    const s = await site()
    const club = await s.page('Club')
    const [one, two] = [await opened(s, 'One'), await opened(s, 'Two')]
    const spare = await s.page('Spare')
    await s.restrict(club, { login: spare }, one)
    await done(await s.trash(spare, two))
    const both = await s.send('POST', `${WORKSPACES}/publish`, {
      workspaces: [one, two],
      accept: ['page-deleted'],
    })
    expect(both.status, await both.clone().text()).toBe(409)
    expect(await both.text()).toContain('sign-in or no-access page of')
    expect(await s.rules()).toEqual(['Members'])
  }, 60_000)
})
