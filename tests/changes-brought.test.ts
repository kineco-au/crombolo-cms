/**
 * What `workspace pull --from` and `workspace open --from` take from another site's Main waits
 * here to be published, or is published as it is taken with `--publish` (story 1119).
 */
import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { REMOTE_API_PATH } from '@crombolo/server'
import {
  bringChanges,
  changesLacked,
  sayBehind,
  sayLacked,
  sayWaiting,
} from '../packages/cli/src/support/bring-changes.ts'
import { jsonOf, type WorkSite } from '../packages/cli/src/support/work-site.ts'
import { beside, dropBesides } from './support/beside.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  giveAdminsInstallCode,
  type Harness,
  ORIGIN,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { CONFIG } from './support/operation-site.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(90_000)

const open: OperationsSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
afterAll(dropBesides, 120_000)

async function site(name: string) {
  const s = await operationsSite({ config: { ...CONFIG, siteName: name } })
  open.push(s)
  await giveAdminsInstallCode(s.h)
  const as = (who: Harness = s.h, offers = true): WorkSite => {
    const call: WorkSite['call'] = (method, path, body, headers = {}) => {
      const raw = body instanceof Uint8Array
      return s.h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
          method,
          headers: {
            cookie: who.cookie(),
            ...(raw ? {} : { 'content-type': 'application/json' }),
            ...headers,
          },
          ...(body === undefined
            ? {}
            : { body: raw ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }),
        }),
      )
    }
    return {
      kind: 'hosted',
      site: name,
      environment: 'production',
      link: { name, address: `https://${name}`, environment: 'production' },
      where: () => `${name} › production (main)`,
      call,
      json: async (method, path, body) => jsonOf(await call(method, path, body)),
      offers: () => offers,
      close: async () => {},
    }
  }
  const published = async (called: string, parent: string | null = null) => {
    const workspace = await s.opened(called)
    const page = await s.make('document', called, parent, workspace)
    await s.publishing(workspace)
    return page
  }
  const has = async (page: string) => (await s.h.call(`${V1}/document/${page}`)).ok
  const waits = async () =>
    (
      await s.h.server.db.q
        .selectFrom('workspace')
        .select('name')
        .where('state', '=', 'open')
        .where('staged_changes', 'is not', null)
        .execute()
    ).map((row) => String(row.name))
  return { s, as, published, has, waits }
}

async function pair() {
  const here = await site('dev.example')
  const there = await beside(() => site('staging.example'))
  const said: string[] = []
  const io = { say: (line = '') => void said.push(line) } as unknown as Parameters<
    typeof bringChanges
  >[0]
  const brought = async (publish: boolean, as = here.as()) => {
    said.length = 0
    const lacked = await changesLacked(as, there.as())
    sayLacked(io, lacked, 'staging.example')
    const done = await bringChanges(io, as, there.as(), lacked, { publish })
    sayWaiting(io, done.waiting)
    sayBehind(io, done.behind)
    if (done.error) throw done.error
    return done
  }
  // Both hold what the other was set up with.
  await brought(true)
  return { here, there, brought, said: () => said.join('\n') }
}

describe(`changes brought from another site (${dialectUnderTest}, story 1119)`, () => {
  test('they wait to be published, are not taken twice, and go live with --publish', async () => {
    const { here, there, brought, said } = await pair()
    const pages = [await there.published('One'), await there.published('Two')]
    const first = await brought(false)
    expect(first).toMatchObject({ applied: [], stopped: false, conflicts: [] })
    expect(first.waiting.map((w) => w.name)).toEqual(['One', 'Two'])
    expect(said()).toContain('2 change(s) here, waiting to be published:')
    expect(said()).toContain(`"One": crombolo changes publish ${first.waiting[0]?.workspace} --yes`)
    for (const page of pages) expect(await here.has(page)).toBe(false)
    expect(await here.waits()).toEqual(['One', 'Two'])

    expect((await brought(false)).waiting).toEqual(first.waiting)
    expect(said()).toContain('One (here, not published)')
    expect(await here.waits()).toEqual(['One', 'Two'])

    const third = await there.published('Three')
    const live = await brought(true)
    expect(live).toMatchObject({ waiting: [], stopped: false })
    expect(live.applied).toHaveLength(3)
    for (const page of [...pages, third]) expect(await here.has(page)).toBe(true)
    expect(await here.waits()).toEqual([])
    expect((await changesLacked(here.as(), there.as())).changes).toEqual([])
  })

  test('one worked in here since it was taken is published only by itself', async () => {
    const { here, there, brought, said } = await pair()
    const page = await there.published('One')
    const [taken] = (await brought(false)).waiting
    const workspace = taken?.workspace as string
    const opened = await here.s.h.post(`${WORKSPACES}/${workspace}/editable`, {})
    expect(opened.ok, await opened.clone().text()).toBe(true)
    const own = await here.s.make('document', 'Mine', null, workspace)
    const again = await brought(true)
    expect(again).toMatchObject({
      applied: [],
      waiting: [{ name: 'One', workspace, opened: true }],
    })
    expect(said()).toContain(
      `"One", worked in here since: crombolo changes publish ${workspace} --yes`,
    )
    expect(said()).not.toContain('run this again with --publish')
    expect([await here.has(page), await here.has(own)]).toEqual([false, false])
  })

  test('one that needs an earlier one still waiting is taken once that is published', async () => {
    const { here, there, brought, said } = await pair()
    const above = await there.published('Above')
    const below = await there.published('Below', above)
    await there.published('Beside')
    for (const _ of [1, 2]) {
      const first = await brought(false)
      expect(first).toMatchObject({ applied: [], stopped: false, conflicts: [], workspace: null })
      expect(first.waiting.map((w) => w.name)).toEqual(['Above'])
      expect(first.behind.map((c) => c.name)).toEqual(['Below', 'Beside'])
      expect(said()).toContain(
        'not brought yet: "Below" and 1 more after it. It follows what waits here: publish that, then run this again',
      )
      expect(await here.waits()).toEqual(['Above'])
    }
    expect(await here.has(above)).toBe(false)
    const live = await brought(true)
    expect(live).toMatchObject({ waiting: [], stopped: false, conflicts: [] })
    expect([await here.has(above), await here.has(below)]).toEqual([true, true])
  })

  test('a site that publishes what it takes is given it staged, unless asked to publish', async () => {
    const { here, there, brought } = await pair()
    const page = await there.published('One')
    const older = here.as(undefined, false)
    const done = await brought(false, older)
    expect(done.applied).toEqual([])
    expect(done.waiting.map((w) => w.name)).toEqual(['One'])
    expect(await here.has(page)).toBe(false)
  })

  test('someone who may not publish it does not get it published', async () => {
    const { here, there, brought } = await pair()
    const page = await there.published('One')
    const editor = await signInAsGroup(here.s.h, 'editor', 'editor@example.com')
    await expect(brought(true, here.as(editor))).rejects.toThrow()
    expect(await here.has(page)).toBe(false)
  })
})
