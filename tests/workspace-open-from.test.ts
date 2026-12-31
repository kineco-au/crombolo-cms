/**
 * Story 732: a workspace started from another site's Main, between two running sites. What
 * would stop it is asked of both before anything is brought; the workspace and its empty copy
 * there are opened linked; and where the last step fails neither is left, nor half a link.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { LinkedWorkspaceRepository, WorkspaceRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { bringChanges } from '../packages/cli/src/support/bring-changes.ts'
import { exchange, linkAt } from '../packages/cli/src/support/linked-workspaces.ts'
import { mayOpenFrom, openLinked, workspaceName } from '../packages/cli/src/support/open-from.ts'
import { jsonOf, type WorkSite } from '../packages/cli/src/support/work-site.ts'
import { beside, dropBesides } from './support/beside.ts'
import { type Harness, ORIGIN, signedInServer, signInAsGroup } from './support/harness.ts'

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
}, 30_000)
afterAll(dropBesides, 120_000)

async function site(name: string, config: Record<string, unknown> = {}) {
  const h = await signedInServer({
    config: {
      siteName: name,
      workspaces: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
      ...config,
    },
  })
  open.push(h)
  const { capabilities } = (await (
    await h.server.fetch(new Request(`${ORIGIN}/.well-known/crombolo-remote`))
  ).json()) as { capabilities: string[] }
  /** The site as the command line reaches it, for whoever is signed in. */
  const as = (who: Harness = h): WorkSite => {
    const call: WorkSite['call'] = (method, path, body, headers = {}) =>
      h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
          method,
          headers: {
            cookie: who.cookie(),
            ...(body instanceof Uint8Array ? {} : { 'content-type': 'application/json' }),
            ...headers,
          },
          ...(body === undefined
            ? {}
            : {
                body:
                  body instanceof Uint8Array
                    ? (body as Uint8Array<ArrayBuffer>)
                    : JSON.stringify(body),
              }),
        }),
      )
    return {
      kind: 'hosted',
      site: name,
      environment: 'production',
      link: { name, address: `https://${name}`, environment: 'production' },
      where: () => `${name} › production (main)`,
      call,
      json: async (method, path, body) => jsonOf(await call(method, path, body)),
      offers: (capability) => capabilities.includes(capability),
      close: async () => {},
    }
  }
  const workspaces = new WorkspaceRepository(h.server.db)
  /** Every open workspace, by name, and every link kept, ended ones included. */
  const holds = async () => ({
    open: (
      await h.server.db.q
        .selectFrom('workspace')
        .select('name')
        .where('state', '=', 'open')
        .execute()
    )
      .map((w) => String(w.name))
      .sort(),
    links: (await h.server.db.q.selectFrom('linked_workspace').select('workspace_key').execute())
      .length,
  })
  return { h, as, workspaces, holds, links: new LinkedWorkspaceRepository(h.server.db) }
}
type Site = Awaited<ReturnType<typeof site>>

const pair = async (config: Record<string, unknown> = {}) => ({
  here: await site('dev.example'),
  there: await beside(() => site('staging.example', config)),
})
const FROM = { profile: 'staging', env: 'production' }
const SITES = { here: {}, there: FROM }
const EMPTY = { open: [], links: 0 }

const refusal = async (work: Promise<unknown>) =>
  (await work.then(
    () => {
      throw new Error('it was not refused')
    },
    (error: unknown) => error,
  )) as { kind: string; message: string; hint?: string; details?: unknown }

/** A site whose answer to one request is another. */
const answering = (
  one: WorkSite,
  to: (method: string, path: string) => boolean,
  answer: (send: () => Promise<Response>) => Promise<Response>,
): WorkSite => {
  const call: WorkSite['call'] = (method, path, body, headers) => {
    const send = () => one.call(method, path, body, headers)
    return to(method, path) ? answer(send) : send()
  }
  return { ...one, call, json: async (m, path, body) => jsonOf(await call(m, path, body)) }
}

describe('before anything is brought (story 732)', () => {
  test('a name taken at either site, whatever its case, is refused, saying nothing was done', async () => {
    const { here, there } = await pair()
    await there.as().json('POST', 'workspaces', { name: 'Spring' })
    const taken = await refusal(mayOpenFrom(here.as(), there.as(), 'spring', FROM))
    expect(taken.kind).toBe('refused')
    expect(taken.message).toBe(
      'A workspace called "Spring" is open on staging.example already. Nothing was brought or opened.',
    )
    expect(taken.hint).toBe(
      'Choose another name, or work in that one here: crombolo workspace pull "Spring" --from staging --from-env production --yes',
    )
    await here.as().json('POST', 'workspaces', { name: 'Summer' })
    expect((await refusal(mayOpenFrom(here.as(), there.as(), 'SUMMER', FROM))).message).toBe(
      'A workspace called "Summer" is open here already. Nothing was brought or opened.',
    )
    await mayOpenFrom(here.as(), there.as(), 'Autumn', FROM)
    expect(await there.holds()).toEqual({ open: ['Spring'], links: 0 })
    expect(await here.holds()).toEqual({ open: ['Summer'], links: 0 })
  }, 60_000)

  test('no right to stage there, or a site that takes no changes, is refused in its own words', async () => {
    const { here, there } = await pair()
    const writer = await signInAsGroup(there.h, 'writer')
    const refused = await refusal(mayOpenFrom(here.as(), there.as(writer), 'Spring', FROM))
    expect(refused.kind).toBe('auth')
    expect(refused.message).toContain('staging.example › production (main): You may not apply')
    expect(refused.message).toContain('Apply changes')
    expect(refused.message).toEndWith('Nothing was brought or opened.')
    expect(await there.holds()).toEqual(EMPTY)
    expect(await here.holds()).toEqual(EMPTY)
  }, 60_000)

  test('a site that takes only reads says so, rather than that it needs upgrading', async () => {
    const { here, there } = await pair({
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'read',
      },
    })
    const refused = await refusal(mayOpenFrom(here.as(), there.as(), 'Spring', FROM))
    expect(refused.kind).toBe('auth')
    expect(refused.message).toContain('CROMBOLO_REMOTE_ACCESS is read')
  }, 60_000)

  test('a site that links no workspaces is refused, naming the upgrade; so is this site itself', async () => {
    const { here, there } = await pair()
    const older = (one: WorkSite, ...lacks: string[]): WorkSite => ({
      ...one,
      offers: (capability) => !lacks.includes(capability) && one.offers(capability),
    })
    for (const lacks of [['workspace-links'], ['workspace-links', 'changes-named']]) {
      const refused = await refusal(
        mayOpenFrom(here.as(), older(there.as(), ...lacks), 'Spring', FROM),
      )
      expect(refused.kind).toBe('refused')
      expect(refused.message).toBe(
        'staging.example › production (main) needs a newer crombolo to link a workspace to one on another site. Nothing was brought or opened.',
      )
      expect(refused.hint).toBe('staging.example has to be upgraded first.')
    }
    expect((await refusal(mayOpenFrom(here.as(), here.as(), 'Spring', FROM))).message).toContain(
      '--from names this site itself.',
    )
    expect(await there.holds()).toEqual(EMPTY)
  }, 60_000)

  test('a name no workspace may have', () => {
    expect(workspaceName('  Spring sale ')).toBe('Spring sale')
    expect(() => workspaceName(' Main')).toThrow("Main is the site's own workspace")
    expect(() => workspaceName(' ')).toThrow('up to 255 characters')
    expect(() => workspaceName('x'.repeat(256))).toThrow('up to 255 characters')
  })
})

describe('the workspace and its copy there (story 732)', () => {
  const opens = async (here: Site, there: Site) => {
    await mayOpenFrom(here.as(), there.as(), 'Spring', FROM)
    const opened = await openLinked(here.as(), there.as(), 'Spring', [], SITES)
    const [mine, theirs] = [
      await here.workspaces.byKey(opened.key),
      await there.workspaces.byKey(opened.partner),
    ]
    expect(mine).toMatchObject({ name: 'Spring', state: 'open', stagedChanges: null })
    // Open to work in, not a change waiting to be opened.
    expect(theirs).toMatchObject({ name: 'Spring', state: 'open', stagedAsCame: false })
    const even = { revision: 1, toSend: 0, toBring: 0, conflicts: 0, name: 'Spring' }
    expect((await linkAt(here.as(), opened.key))?.link).toMatchObject({
      ...even,
      workspace: opened.partner,
      site: { name: 'staging.example', address: 'https://staging.example' },
    })
    expect((await linkAt(there.as(), opened.partner))?.link).toMatchObject({
      ...even,
      workspace: opened.key,
      site: { name: 'dev.example' },
    })
    return opened
  }

  test('both are empty, linked and level; what is made here then goes to the one there', async () => {
    const { here, there } = await pair()
    const opened = await opens(here, there)
    expect(
      (await there.as().json<{ items: unknown[] }>('GET', `workspaces/${opened.partner}/changes`))
        .items,
    ).toEqual([])
    const again = await exchange(
      { site: here.as(), key: opened.key, name: 'Spring', revision: 1 },
      { site: there.as(), key: opened.partner },
      { check: false, editable: false },
    )
    expect(again).toMatchObject({ status: 200, body: { workspace: opened.partner } })
    expect(await there.workspaces.byKey(opened.partner)).toMatchObject({ stagedAsCame: false })
  }, 60_000)

  test('on a site whose Main takes only merges', async () => {
    const { here, there } = await pair({ mainWorkspaceOnly: true })
    await opens(here, there)
  }, 60_000)

  test('on a site locked against editing, which takes changes only from elsewhere', async () => {
    const { here, there } = await pair({ contentEditing: 'locked' })
    await opens(here, there)
  }, 60_000)
})

describe('the last step failing (story 732)', () => {
  const stages = (method: string, path: string) => method === 'PUT' && path.startsWith('changes?')

  test('the copy there not made, the one here goes too, and what was brought is said', async () => {
    const { here, there } = await pair()
    const failing = answering(there.as(), stages, async () =>
      Response.json({ code: 'x', title: 'The site is restarting' }, { status: 503 }),
    )
    const failed = await refusal(openLinked(here.as(), failing, 'Spring', ['a', 'b'], SITES))
    expect(failed.message).toBe(
      'Brought 2 change(s), but "Spring" was not opened here or on staging.example: The site is restarting.',
    )
    expect(failed.details).toEqual({ applied: ['a', 'b'] })
    expect(await here.holds()).toEqual(EMPTY)
    expect(await there.holds()).toEqual(EMPTY)
  }, 60_000)

  test('its name taken there meanwhile, nothing is left here', async () => {
    const { here, there } = await pair()
    await there.as().json('POST', 'workspaces', { name: 'Spring' })
    const failed = await refusal(openLinked(here.as(), there.as(), 'Spring', [], SITES))
    expect(failed.kind).toBe('refused')
    expect(failed.message).toBe(
      '"Spring" was not opened here or on staging.example: A workspace called "Spring" is open there already.',
    )
    expect(await here.holds()).toEqual(EMPTY)
    expect(await there.holds()).toEqual({ open: ['Spring'], links: 0 })
  }, 60_000)

  test('made there and its answer lost, or not kept here, both go, with their links', async () => {
    const { here, there } = await pair()
    const lost = answering(there.as(), stages, async (send) => {
      await send()
      throw Object.assign(new Error('The connection closed'), { code: 'ECONNRESET' })
    })
    const cut = await refusal(openLinked(here.as(), lost, 'Spring', [], SITES))
    expect(cut.kind).toBe('unavailable')
    expect(cut.message).toStartWith('"Spring" was not opened here or on staging.example')
    expect(await here.holds()).toEqual(EMPTY)
    expect(await there.holds()).toEqual(EMPTY)

    const unkept = answering(
      here.as(),
      (method, path) => method === 'PUT' && path.endsWith('/link'),
      async () => Response.json({ code: 'x', title: 'It was refused' }, { status: 409 }),
    )
    const failed = await refusal(openLinked(unkept, there.as(), 'Spring', [], SITES))
    expect(failed.message).toContain('was not opened here or on staging.example: It was refused.')
    expect(await here.holds()).toEqual(EMPTY)
    expect(await there.holds()).toEqual(EMPTY)
  }, 60_000)

  test('what cannot be discarded is said, with how to finish', async () => {
    const { here, there } = await pair()
    let gone = false
    const away = answering(
      there.as(),
      () => true,
      async (send) => {
        if (!gone) await send()
        gone = true
        throw Object.assign(new Error('unreachable'), { code: 'ECONNREFUSED' })
      },
    )
    const failed = await refusal(openLinked(here.as(), away, 'Spring', ['a'], SITES))
    expect(failed.message).toBe(
      'Brought 1 change(s), but "Spring" could not be opened here and on staging.example: unreachable. An empty one may be left.',
    )
    expect(failed.hint).toBe(
      'See whether it is left there: crombolo workspace list --profile staging --env production',
    )
    expect(await here.holds()).toEqual(EMPTY)
    // Its next push or pull finds the workspace it was linked to gone, and ends the link.
    const [left] = await there.h.server.db.q
      .selectFrom('linked_workspace')
      .select('other_key')
      .execute()
    expect(await linkAt(here.as(), String(left?.other_key))).toMatchObject({
      workspace: null,
      ended: { how: 'discarded' },
    })
  }, 60_000)

  test('a change refused on the way in is a failure, with what came before it said', async () => {
    const { here, there } = await pair()
    const said: string[] = []
    const io = { say: (line = '') => said.push(line) } as unknown as Parameters<
      typeof bringChanges
    >[0]
    const missing = { id: crypto.randomUUID(), key: 'k', kind: 'merge', name: 'Two' }
    const brought = await bringChanges(io, here.as(), there.as(), {
      changes: [missing],
      waiting: new Map(),
    })
    expect(brought).toMatchObject({ applied: [], stopped: true, workspace: null })
    expect(String(brought.error)).toContain('There is no such change here')
  }, 60_000)
})
