/** Story 1271: a page published or taken down with those below it, in a workspace, takes the pages the workspace has there. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { hostedContent } from './support/hosted-content.ts'

setDefaultTimeout(60_000)
const API = `${BACKOFFICE}/crombolo/api`

/** Team/(Rota, Away, Kept) in Main, all live; the workspace moved Away to Closed and Came into Team. */
async function site() {
  const s = await hostedContent()
  const make = async (path: string) =>
    (await s.live<{ key: string }>('content-changes/new', { path, type: 'contentPage', sets: [] }))
      .key
  const pages = {
    team: await make('/Team'),
    rota: await make('/Team/Rota'),
    away: await make('/Team/Away'),
    kept: await make('/Team/Kept'),
    closed: await make('/Closed'),
    came: await make('/Came'),
  }
  type Page = keyof typeof pages
  const made = await s.h.post(`${API}/workspaces`, { name: 'Own' })
  const own = ((await made.json()) as { key: string }).key
  const send = (h: Harness, method: string, path: string, body?: unknown) =>
    h.call(path, {
      method,
      headers: { 'content-type': 'application/json', 'crombolo-workspace': own },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await send(s.h, method, path, body)
    expect(answer.status, `${path}: ${await answer.clone().text()}`).toBeLessThan(300)
  }
  const move = (page: Page, to: Page) =>
    ok('PUT', `${V1}/document/${pages[page]}/move`, { target: { id: pages[to] } })
  await move('away', 'closed')
  await move('came', 'team')
  let people = 0
  /** Somebody in the workspace who has only `verbs` at a page: signed in, and with a token. */
  const person = async (page: Page, verbs: string[] = ['Umb.Document.Permissions']) => {
    const alias = `person${++people}`
    const token = await s.person(alias, {
      granular: verbs.map((permission) => ({
        key: pages[page],
        permission,
        context: 'Document' as const,
      })),
    })
    const h = await signInAsGroup(s.h, alias, `${alias}-2@example.com`)
    for (const email of [`${alias}@example.com`, `${alias}-2@example.com`])
      await ok('POST', `${API}/workspaces/${own}/members`, { email })
    return { h, token }
  }
  const down = async (page: Page) =>
    ok('PUT', `${V1}/document/${pages[page]}/unpublish`, { cultures: null })
  /** The pages that are not live in the workspace. */
  const areDown = async () => {
    const out: string[] = []
    for (const [name, key] of Object.entries(pages)) {
      const answer = await send(s.h, 'GET', `${V1}/document/${key}`)
      const { variants } = (await answer.json()) as { variants: Array<{ state: string }> }
      if (!variants[0]?.state.startsWith('Published')) out.push(name)
    }
    return out
  }
  type Said = { pages?: Array<{ name: string; changed: boolean }> }
  const said = async (answer: Response) => {
    const text = await answer.text()
    const { pages = [] } = JSON.parse(text) as Said
    const names = (which: typeof pages) => which.map(({ name }) => name).sort()
    return {
      status: answer.status,
      text,
      pages: names(pages),
      changed: names(pages.filter(({ changed }) => changed)),
    }
  }
  const command =
    (act: 'publish' | 'unpublish') =>
    async (who?: { token: string }, more: Record<string, unknown> = {}) =>
      said(
        await s.ask(
          'POST',
          `content-changes/${act}`,
          { ref: '/Team', descendants: true, workspace: own, ...more },
          who?.token,
        ),
      )
  const app = async (who?: { h: Harness }) =>
    said(
      await send(who?.h ?? s.h, 'POST', `${API}/publishing/unpublish`, {
        page: pages.team,
        below: true,
      }),
    )
  return { ...s, ok, pages, person, down, areDown, app, command }
}
type Site = Awaited<ReturnType<typeof site>>

const HERE = ['Came', 'Kept', 'Rota', 'Team']
const HERE_DOWN = ['team', 'rota', 'kept', 'came']

const WAYS: Array<
  [string, (s: Site, who?: Awaited<ReturnType<Site['person']>>) => ReturnType<Site['app']>]
> = [
  ['the back office', (s, who) => s.app(who)],
  ['the command', (s, who) => s.command('unpublish')(who)],
]

describe(`with the pages below, in a workspace (${dialectUnderTest}, story 1271)`, () => {
  for (const [way, unpublish] of WAYS) {
    test(`taken down by ${way}: those the workspace has there`, async () => {
      const s = await site()
      const done = await unpublish(s)
      expect(done.status).toBe(200)
      expect(done.pages).toEqual(HERE)
      expect(await s.areDown()).toEqual(HERE_DOWN)
      await s.close()
    })

    test(`taken down by ${way}, who may not where one was moved to: it isn’t asked about`, async () => {
      const s = await site()
      const done = await unpublish(s, await s.person('closed'))
      expect(done.status).toBe(200)
      expect(await s.areDown()).toEqual(HERE_DOWN)
      await s.close()
    })

    test(`taken down by ${way}, who may not one that was moved in: nothing is`, async () => {
      const s = await site()
      const done = await unpublish(s, await s.person('came'))
      expect(done.text).not.toContain('Came')
      expect(done.pages).toEqual([])
      expect(await s.areDown()).toEqual([])
      await s.close()
    })

    test(`taken down by ${way}, with one binned in the workspace: the rest are`, async () => {
      const s = await site()
      await s.ok('PUT', `${V1}/document/${s.pages.kept}/move-to-recycle-bin`, {})
      const done = await unpublish(s)
      expect(done.status).toBe(200)
      expect(done.pages).toEqual(['Came', 'Rota', 'Team'])
      await s.close()
    })
  }

  test('taken down by the command, by who may not open one: the rest are named (story 1272)', async () => {
    const s = await site()
    const who = await s.person('kept', ['Umb.Document.Unpublish'])
    for (const more of [{ dryRun: true }, {}]) {
      const done = await s.command('unpublish')(who, more)
      expect([done.status, done.pages]).toEqual([
        200,
        ['A page you may not open', 'Came', 'Rota', 'Team'],
      ])
      expect(done.changed).toEqual(done.pages)
    }
    expect(await s.areDown()).toEqual(HERE_DOWN)
    await s.close()
  })

  test('asked of Main by the command, by who may not open one: refused, and none is named (stories 1119 and 1272)', async () => {
    const s = await site()
    const who = await s.person('rota', [
      'Umb.Document.Update',
      'Umb.Document.Publish',
      'Umb.Document.Unpublish',
    ])
    for (const act of ['publish', 'unpublish'] as const)
      for (const dryRun of [true, false]) {
        const { status, text } = await s.command(act)(who, { workspace: undefined, dryRun })
        expect(status, text).toBeGreaterThanOrEqual(400)
        for (const name of ['Rota', 'Away', 'Kept']) expect(text).not.toContain(name)
      }
  })

  test('published: those the workspace has there, and no other', async () => {
    const s = await site()
    for (const page of ['away', 'came', 'rota', 'team'] as const) await s.down(page)
    const tried = await s.command('publish')(undefined, { dryRun: true })
    expect([tried.status, tried.changed]).toEqual([200, ['Came', 'Rota', 'Team']])
    expect(await s.areDown()).toEqual(['team', 'rota', 'away', 'came'])
    const done = await s.command('publish')()
    expect([done.status, done.pages, done.changed]).toEqual([200, HERE, ['Came', 'Rota', 'Team']])
    expect(await s.areDown()).toEqual(['away'])
    await s.close()
  })

  const LESS: Array<[string, string[]]> = [
    ['nothing', ['Umb.Document.Permissions']],
    ['Publish and not Read', ['Umb.Document.Publish']],
    ['Read and not Publish', ['Umb.Document.Read']],
  ]
  for (const page of ['came', 'kept'] as const)
    for (const [has, verbs] of LESS)
      for (const isDown of [true, false])
        test(`published by who has ${has} at ${page}, ${isDown ? 'down' : 'live'}: refused whole`, async () => {
          const s = await site()
          await s.down('team')
          if (isDown) await s.down(page)
          const before = await s.areDown()
          const who = await s.person(page, verbs)
          for (const more of [{ dryRun: true }, {}]) {
            const done = await s.command('publish')(who, more)
            expect(done.status, done.text).toBe(409)
            expect(done.text).toContain('You may not do that to this page.')
            expect(done.text.toLowerCase()).not.toContain(page)
            expect(await s.areDown()).toEqual(before)
          }
          await s.close()
        })
})
