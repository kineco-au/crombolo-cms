/**
 * Story 856: *Releases* says who makes, renames, deletes, publishes and schedules a release, on
 * every route, and stops nobody adding a workspace to one or taking it out.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { UserGroupRepository } from '@crombolo/data'
import { permissionsFor } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signInAsGroup } from './support/harness.ts'
import { cli, keepSignIn, localSite, serveSite, sessionFor } from './support/local-site.ts'
import { make, releaseCall, show } from './support/releases.ts'
import { closeSites, type Site, site } from './support/waiting-workspaces.ts'

afterEach(closeSites)

setDefaultTimeout(60_000)

const NEEDS = "This needs the Releases section, which your groups don't give you."
const AT = '2090-03-01T09:00:00.000Z'

/** Someone in a group as another is but for whether it holds *Releases*, in the editor's workspaces. */
async function like(s: Site, from: string, releases: boolean, ...workspaces: string[]) {
  const groups = new UserGroupRepository(s.db)
  const group = (await groups.byAlias(from)) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  const alias = `${from}${releases ? 'With' : 'Without'}`
  expect(
    await groups.save({
      ...group,
      key: crypto.randomUUID(),
      alias,
      name: alias,
      sections: [
        ...group.sections.filter((section) => section !== 'releases'),
        ...(releases ? (['releases'] as const) : []),
      ],
    }),
  ).toBe('saved')
  const who = await signInAsGroup(s.admin, alias)
  for (const one of workspaces) await s.share(one, who)
  return who
}

const without = (s: Site, ...workspaces: string[]) => like(s, 'editor', false, ...workspaces)

const drop = async (s: Site, alias: string, section: string) => {
  const groups = new UserGroupRepository(s.db)
  const group = (await groups.byAlias(alias)) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  expect(
    await groups.save({ ...group, sections: group.sections.filter((one) => one !== section) }),
  ).toBe('saved')
}

const refused = async (response: Response) => {
  const said = await response.text()
  expect(response.status, said).toBe(403)
  expect(said).toContain(NEEDS)
}

describe(`who has a release made, published and scheduled (${dialectUnderTest}, story 856)`, () => {
  test('nobody without Releases, in the back office or from another copy', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const news = await s.page('note', 'News')
    const sale = await s.workspace('Sale', [[memo, 'Memo new']])
    const spring = await s.workspace('Spring', [[news, 'News new']])
    const who = await without(s, sale, spring)
    const ready = await make(s, s.people.editor, 'January launch', [sale])
    const timed = await make(s, s.people.editor, 'Spring launch', [spring])
    await s.ok(await releaseCall(s, s.people.editor, 'POST', `${timed.key}/publish`, { at: AT }))
    const asks: Array<[string, string, unknown?]> = [
      ['POST', '', { name: 'Theirs' }],
      ['POST', '', { name: 'Theirs', workspaces: [sale] }],
      ['POST', '', { name: 'Theirs', check: true }],
      ['PATCH', ready.key, { name: 'Theirs' }],
      ['DELETE', ready.key],
      ['POST', `${ready.key}/publish`, {}],
      ['POST', `${ready.key}/publish`, { rehearse: true }],
      ['POST', `${ready.key}/publish`, { at: AT }],
      ['POST', `${ready.key}/publish`, { at: AT, rehearse: true }],
      ['POST', `${timed.key}/publish`, { at: '2090-04-01T09:00:00.000Z' }],
      ['POST', `${timed.key}/unschedule`, {}],
    ]
    for (const [method, path, body] of asks) {
      await refused(await releaseCall(s, who, method, path, body))
      await refused(await s.remote(who, method, path ? `releases/${path}` : 'releases', body))
    }
    expect(await show(s, s.people.editor, ready.key)).toMatchObject({
      name: 'January launch',
      state: 'ready',
      mayPublish: true,
    })
    expect((await show(s, s.people.editor, timed.key)).goLive).toMatchObject({ at: AT })
    expect((await s.inMain(memo)).body).toBe('Memo first')

    // Nor are they offered it.
    expect((await show(s, who, ready.key)).mayPublish).toBe(false)
    expect((await show(s, who, timed.key)).goLive?.mayUnschedule).toBe(false)
    const list = async (by: Harness) =>
      (await (await releaseCall(s, by, 'GET', '')).json()) as { mayMake: boolean }
    expect([(await list(who)).mayMake, (await list(s.people.editor)).mayMake]).toEqual([
      false,
      true,
    ])
    const { items } = (await (await releaseCall(s, who, 'GET', 'coming-up')).json()) as {
      items: Array<{ mayPublish: boolean; mayUnschedule: boolean }>
    }
    expect(items.map((one) => [one.mayPublish, one.mayUnschedule])).toEqual([
      [false, false],
      [false, false],
    ])
  })

  test('without it a workspace is still added, taken out, published and scheduled alone', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const sale = await s.workspace('Sale', [[memo, 'Memo new']])
    const who = await without(s, sale)
    const mayRelease = async () => (await s.viewOf(sale, who)) as unknown as { mayRelease: boolean }
    // Offered only where there is one to put it in.
    expect((await mayRelease()).mayRelease).toBe(false)
    const { key } = await make(s, s.people.editor, 'January launch')
    expect((await mayRelease()).mayRelease).toBe(true)
    await s.ok(await releaseCall(s, who, 'POST', 'check', { workspaces: [sale] }))
    await s.ok(await releaseCall(s, who, 'POST', `${key}/workspaces`, { workspaces: [sale] }))
    expect((await show(s, who, key)).workspaces).toMatchObject([{ key: sale, mayTakeOut: true }])
    await s.ok(await releaseCall(s, who, 'DELETE', `${key}/workspaces/${sale}`))
    await s.ok(await s.merge(who, sale, { at: AT }))
    await s.ok(await s.merge(who, sale))
    expect((await s.inMain(memo)).body).toBe('Memo new')
  })

  test('with it alone, nobody publishes or schedules what they may not', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const sale = await s.workspace('Sale', [[memo, 'Memo new']])
    const { key } = await make(s, s.people.editor, 'January launch', [sale])
    const writer = await like(s, 'writer', true, sale)
    for (const who of [writer, s.people.other])
      for (const body of [{}, { at: AT }]) {
        const response = await releaseCall(s, who, 'POST', `${key}/publish`, body)
        const said = await response.text()
        expect(response.status, said).toBe(403)
        expect(said).not.toContain(NEEDS)
      }
    const { key: empty } = await make(s, writer, 'Theirs')
    await s.ok(await releaseCall(s, writer, 'PATCH', empty, { name: 'Still theirs' }))
    await s.ok(await releaseCall(s, writer, 'DELETE', empty), 204)
  })

  test('an administrator does all of it, whatever their group holds', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const sale = await s.workspace('Sale', [[memo, 'Memo new']])
    await drop(s, 'admin', 'releases')
    const { key } = await make(s, s.admin, 'January launch', [sale])
    await s.ok(await releaseCall(s, s.admin, 'POST', `${key}/publish`, { at: AT }))
    await s.ok(await releaseCall(s, s.admin, 'POST', `${key}/unschedule`))
    await s.ok(await releaseCall(s, s.admin, 'POST', `${key}/publish`))
  })

  test('one scheduled goes live at its time, its scheduler without Releases since', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const sale = await s.workspace('Sale', [[memo, 'Memo new']])
    const { key } = await make(s, s.people.editor, 'January launch', [sale])
    const at = new Date(Date.now() + 3600_000)
    await s.ok(
      await releaseCall(s, s.people.editor, 'POST', `${key}/publish`, { at: at.toISOString() }),
    )
    await drop(s, 'editor', 'releases')
    await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() - 60_000))
    expect((await show(s, s.admin, key)).state).toBe('scheduled')
    const done = await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    expect(done.published).toEqual([key])
    expect((await s.inMain(memo)).body).toBe('Memo new')
  })

  test('a new site gives it to Administrators and Editors', async () => {
    const s = await site()
    const groups = new UserGroupRepository(s.db)
    const holds = async (alias: string) =>
      (await groups.byAlias(alias))?.sections.includes('releases')
    expect(
      await Promise.all(['admin', 'editor', 'writer', 'translator'].map((one) => holds(one))),
    ).toEqual([true, true, false, false])
  })
})

test('no permission lets an extension reach a release, as itself or for someone (story 856)', () => {
  const one = `crombolo/api/releases/${crypto.randomUUID()}`
  for (const [method, path] of [
    ['GET', 'crombolo/api/releases'],
    ['POST', 'crombolo/api/releases'],
    ['PATCH', one],
    ['DELETE', one],
    ['POST', `${one}/publish`],
    ['POST', `${one}/unschedule`],
  ] as const)
    expect(permissionsFor(method, path)).toEqual([])
})

test('the command line asks for it in the site’s own folder too (story 856)', async () => {
  const local = localSite('releases-permission')
  try {
    const h = await serveSite(local, {}, {}, { eachPublished: true })
    try {
      for (const alias of ['writer', 'editor'])
        await signInAsGroup(h, alias, `${alias}@example.com`)
    } finally {
      await h.db.close()
    }
    const run = (...args: string[]) => cli(local, args, { CROMBOLO_CLI_ACCESS: 'sign-in' })
    await keepSignIn(local, await sessionFor(local, 'editor@example.com'))
    const made = run('release', 'new', 'January launch')
    expect(made.code, made.out + made.err).toBe(0)
    await keepSignIn(local, await sessionFor(local, 'writer@example.com'))
    for (const args of [
      ['new', 'Theirs'],
      ['new', 'Theirs', '--dry-run'],
      ['rename', 'January launch', 'Theirs'],
      ['delete', 'January launch', '--dry-run'],
      ['publish', 'January launch', '--yes'],
      ['unschedule', 'January launch'],
    ]) {
      const done = run('release', ...args)
      expect(done.code, done.out + done.err).toBe(ERROR_KINDS.auth.exitCode)
      expect(done.err).toContain(NEEDS)
    }
    expect(run('release', 'show', 'January launch').code).toBe(0)
  } finally {
    rmSync(local.dir, { recursive: true, force: true })
  }
}, 180_000)
