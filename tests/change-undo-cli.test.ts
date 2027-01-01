/**
 * Story 833 from the command line: `crombolo revert` in a site's folder and on a hosted site
 * with --profile, as someone who may publish what a change holds and someone who may not, and
 * the undo put in a workspace.
 */

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CliTokenPermissions, DocumentPermissions } from '@crombolo/core'
import { UserGroupRepository } from '@crombolo/data'
import { bootstrapDatabase } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { aboutMain } from './support/about-main.ts'
import { createPage, treeOps, treeSite, writeTreeSchema } from './support/content-tree.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import {
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
} from './support/local-site.ts'
import { cliLive, commandBesideLive } from './support/published.ts'
import { publishedAs } from './support/undone.ts'

const PLUGIN = `${BACKOFFICE}/crombolo/api`
const EDITOR = 'editor@example.com'
const WRITER = 'writer@example.com'
const NO_DELETE = 'nodelete@example.com'

type Run = { code: number | null; out: string; err: string }
interface Reverted {
  reverted: boolean
  undoWorkspace: string | null
  items: Array<{ name: string; becomes: string }>
  notBack: Array<{ name: string; what: string }>
  drafts: Array<{ key: string; name: string }>
}

const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}

const titleOf = async (h: Harness, key: string) =>
  (
    await h.json<{ values: Array<{ alias: string; value: unknown }> }>(`${V1}/document/${key}`)
  ).values.find((v) => v.alias === 'title')?.value

/** An editor who may publish and unpublish, and not delete. */
async function signInNoDelete(h: Harness): Promise<Harness> {
  const groups = new UserGroupRepository(h.server.db)
  const editor = (await groups.byAlias('editor')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  await groups.save({
    ...editor,
    key: crypto.randomUUID(),
    alias: 'nodelete',
    name: 'nodelete',
    permissions: [
      ...editor.permissions.filter((p) => p !== DocumentPermissions.Delete),
      CliTokenPermissions.Create,
    ],
  })
  return signInAsGroup(h, 'nodelete', NO_DELETE)
}

const stateOf = async (h: Harness, key: string) =>
  (await h.json<{ variants: Array<{ state: string }> }>(`${V1}/document/${key}`)).variants[0]?.state

/** Dutch added in Main, with a dictionary word in it: the change's id. */
async function addsDutch(h: Harness): Promise<string> {
  const language = { isDefault: false, isMandatory: false, fallbackIsoCode: null }
  const made = await h.post(`${V1}/language`, { isoCode: 'nl-NL', name: 'Dutch', ...language })
  expect(made.status, await made.clone().text()).toBeLessThan(300)
  const word = await h.post(`${V1}/dictionary`, {
    name: 'Hello',
    parent: null,
    translations: [{ isoCode: 'nl-NL', translation: 'Hallo' }],
  })
  expect(word.status, await word.clone().text()).toBeLessThan(300)
  const { items } = await h.json<{ items: Array<{ id: string }> }>(`${PLUGIN}/changes`)
  for (const { id } of items) {
    const { files } = await h.json<{ files: Array<{ path: string }> }>(`${PLUGIN}/changes/${id}`)
    if (files.some((f) => f.path === 'schema/languages.ts')) return id
  }
  throw new Error('No change added it')
}

/** Undone from the command line, and published: what goes is named, then accepted (story 900). */
async function dutchUndone(run: (...args: string[]) => Run | Promise<Run>, change: string) {
  const said = await run('revert', change)
  expect(said.out).toMatch(/Dutch\s+removed/)
  const done = json<Reverted>(await run('revert', change, '--yes', '-o', 'json'))
  const refused = await run('changes', 'publish', done.undoWorkspace as string, '--yes')
  expect(refused.code, refused.out).not.toBe(0)
  expect(`${refused.out}${refused.err}`).toContain('language-values-dropped:nl-NL')
  const lossy = ['language-values-dropped', 'language-removed', 'dictionary-item-removed']
  const published = await run(
    ...['changes', 'publish', done.undoWorkspace as string, '--yes'],
    ...lossy.flatMap((kind) => ['--accept-lossy', kind]),
  )
  expect(published.code, `${published.out}${published.err}`).toBe(0)
}

const isoCodes = async (h: Harness) =>
  (await h.json<{ items: Array<{ isoCode: string }> }>(`${V1}/language`)).items.map(
    (l) => l.isoCode,
  )

/**
 * The page retitled in a workspace of the administrator's and published, with a draft it had and
 * a page made where asked: the change's id.
 */
async function published(
  h: Harness,
  home: string,
  name: string,
  title: string,
  more: { draft?: string; makes?: string } = {},
): Promise<string> {
  const send = async (method: string, path: string, body: unknown, workspace?: string) => {
    const done = await h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify(body),
    })
    expect(done.status, await done.clone().text()).toBeLessThan(300)
    return done
  }
  const { key } = (await (await send('POST', `${PLUGIN}/workspaces`, { name })).json()) as {
    key: string
  }
  const titled = (value: string, called = 'Home') => ({
    template: null,
    values: [{ alias: 'title', culture: null, segment: null, value }],
    variants: [{ culture: null, segment: null, name: called }],
  })
  if (more.draft) await send('PUT', `${V1}/document/${home}`, titled(more.draft))
  await send('PUT', `${V1}/document/${home}`, titled(title), key)
  if (more.makes) {
    const { documentType } = await h.json<{ documentType: { id: string } }>(
      `${V1}/document/${home}`,
    )
    await send(
      'POST',
      `${V1}/document`,
      { ...titled(more.makes, more.makes), documentType, parent: { id: home } },
      key,
    )
  }
  const plan = await h.json<{ findings?: Array<{ id: string }> }>(
    `${PLUGIN}/workspaces/${key}/publish`,
  )
  await send('POST', `${PLUGIN}/workspaces/${key}/publish`, {
    accept: (plan.findings ?? []).map((f) => f.id),
  })
  const { items } = await h.json<{ items: Array<{ id: string; workspaceKey: string }> }>(
    `${PLUGIN}/changes`,
  )
  return items.find((c) => c.workspaceKey === key)?.id as string
}

const SIGN_IN = { CROMBOLO_CLI_ACCESS: 'sign-in' }

describe('crombolo revert in a site folder', () => {
  let here: LocalSite
  let home = ''
  let change = ''
  const served = async <T>(use: (h: Harness) => Promise<T>) => {
    const h = await serveSite(here, { workspaces: true }, {}, { eachPublished: true })
    try {
      return await use(h)
    } finally {
      await h.db.close()
    }
  }
  const run = (...args: string[]) => cliLive(here, args, SIGN_IN)

  beforeAll(async () => {
    here = localSite('change-undo-cli')
    writeTreeSchema(here.dir)
    await (await bootstrapDatabase(here.config)).db.close()
    expect(cliLive(here, ['types', 'sync']).code).toBe(0)
    // Live, so changing it needs Publish, which a writer has not.
    expect(
      cliLive(here, ['content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Welcome'])
        .code,
    ).toBe(0)
    expect(cliLive(here, ['content', 'publish', '/Home']).code).toBe(0)
    await served(async (h) => {
      await signInAsGroup(h, 'editor', EDITOR)
      await signInAsGroup(h, 'writer', WRITER)
      home = (await h.json<{ items: Array<{ id: string }> }>(`${V1}/tree/document/root?take=10`))
        .items[0]?.id as string
      change = await published(h, home, 'Spring sale', 'Sale on')
    })
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('someone who may not publish it is refused, and told what they lack', async () => {
    await keepSignIn(here, await sessionFor(here, WRITER))
    for (const args of [['--yes'], ['--in-workspace', '--yes'], []]) {
      const refused = run('revert', change, ...args)
      expect(refused.code, refused.out).toBe(ERROR_KINDS.auth.exitCode)
      expect(refused.err).toContain('You may not make every change it holds')
      expect(refused.err).toContain('Home')
    }
    expect(await served((h) => titleOf(h, home))).toBe('Sale on')
  }, 120_000)

  test('someone who may sees what it would do, puts it in a workspace, and undoes it', async () => {
    await keepSignIn(here, await sessionFor(here, EDITOR))
    const would = json<Reverted>(run('revert', change, '-o', 'json'))
    expect(would).toMatchObject({
      reverted: false,
      undoWorkspace: null,
      items: [{ name: 'Home', becomes: 'back' }],
    })
    const held = json<Reverted>(run('revert', change, '--in-workspace', '--yes', '-o', 'json'))
    expect(held.reverted).toBe(false)
    expect(held.undoWorkspace).toMatch(/^[0-9a-f-]{36}$/)
    expect(await served((h) => titleOf(h, home))).toBe('Sale on')
    const done = json<Reverted>(
      cliLive(here, ['revert', change, '--yes', '-o', 'json'], {
        ...SIGN_IN,
        CROMBOLO_MCP_AGENT: 'Claude',
      }),
    )
    expect(done).toMatchObject({ reverted: false })
    expect(await served((h) => titleOf(h, home))).toBe('Sale on')
    // Run by an agent, the audit log names it beside the person.
    const logged = await served((h) =>
      h.server.db.q.selectFrom('audit_entry').selectAll().where('action', '=', 'Revert').execute(),
    )
    expect(JSON.stringify(logged.at(-1))).toContain('through Claude, over MCP')
    // Published, then undone itself and carried on with: the work is back (story 1119).
    const publishes = (...args: string[]) => {
      const answer = run(...args)
      expect(answer.code, answer.err).toBe(0)
    }
    publishes('changes', 'publish', done.undoWorkspace as string, '--yes')
    expect(await served((h) => titleOf(h, home))).toBe('Welcome')
    const undo = await served((h) => publishedAs(h, done.undoWorkspace as string))
    const back = json<Reverted>(run('revert', undo, '--yes', '-o', 'json'))
    const { workspace } = json<{ workspace: { name: string } }>(
      run('changes', 'edit', back.undoWorkspace as string, '-o', 'json'),
    )
    publishes('content', 'update', '/Home', '--workspace', workspace.name, '--set', 'title=Longer')
    publishes('workspace', 'publish', workspace.name, '--yes')
    expect(await served((h) => titleOf(h, home))).toBe('Longer')
  }, 120_000)

  test('a change is named by its name too, and one that is not there is refused (story 1343)', async () => {
    const twice: string[] = []
    const mine = await served(async (h) => {
      const one = await published(h, home, 'Autumn hours', 'Autumn')
      for (const title of ['First', 'Second']) twice.push(await published(h, home, 'Twice', title))
      return one
    })
    const last = twice[1] as string
    await keepSignIn(here, await sessionFor(here, EDITOR))
    for (const how of [[], ['--yes']])
      expect(run('revert', crypto.randomUUID(), ...how).code).toBe(ERROR_KINDS.not_found.exitCode)
    // Who may not list the changes is told to give the id, which is enough.
    const unlisted = run('revert', 'Autumn hours')
    expect(unlisted.code, unlisted.out).toBe(ERROR_KINDS.auth.exitCode)
    expect(unlisted.err).toContain('give its id')
    expect(run('revert', mine).code).toBe(0)

    await keepSignIn(here, await sessionFor(here, 'admin@crombolo.local'))
    for (const how of [[], ['--yes']]) {
      for (const none of [crypto.randomUUID(), 'No such hours']) {
        const refused = run('revert', none, ...how)
        expect(refused.code, `${none} ${how}\n${refused.out}${refused.err}`).toBe(
          ERROR_KINDS.not_found.exitCode,
        )
        expect(refused.out).not.toContain('--yes reverts it')
      }
      const both = run('revert', 'Twice', ...how)
      expect(both.code, both.out).toBe(ERROR_KINDS.usage.exitCode)
      for (const id of twice) expect(both.err).toContain(id)
    }
    const undone = json<Reverted>(run('revert', last, '--yes', '-o', 'json'))
    const waiting = run('revert', 'Revert of Twice')
    expect(waiting.err).toContain('This is not published')
    expect(waiting.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(run('changes', 'publish', undone.undoWorkspace as string, '--yes').code).toBe(0)
    expect(await served((h) => titleOf(h, home))).toBe('First')
    const named = json<Reverted>(run('revert', 'revert of twice', '-o', 'json'))
    expect(named.items).toMatchObject([{ name: 'Home', becomes: 'back' }])
    const byName = json<Reverted>(run('revert', 'revert of twice', '--yes', '-o', 'json'))
    expect(byName.undoWorkspace).toMatch(/^[0-9a-f-]{36}$/)
  }, 120_000)

  test('a page it made stays as a draft for someone who may not delete, and what is lost is named', async () => {
    aboutMain('1123')
    const offers = await served(async (h) => {
      await signInNoDelete(h)
      return published(h, home, 'Offers', 'Offers on', { draft: 'Half', makes: 'Offers' })
    })
    await keepSignIn(here, await sessionFor(here, NO_DELETE))
    const asked = json<Reverted>(run('revert', offers, '--in-workspace', '-o', 'json'))
    expect(asked.items).toContainEqual(
      expect.objectContaining({ name: 'Offers', becomes: 'unpublished' }),
    )
    expect(asked.notBack).toEqual([{ name: 'Home', what: 'draft' }])
    const inOne = json<Reverted>(run('revert', offers, '--in-workspace', '--yes', '-o', 'json'))
    expect(inOne).toMatchObject({ reverted: false, notBack: asked.notBack })
    expect(inOne.drafts.map((d) => d.name)).toEqual(['Offers'])
    const said = run('revert', offers, '--yes')
    expect(said.out).toContain('"Offers": unpublished, and stays as a draft')
    expect(said.code, said.err).toBe(0)
    const goes = run('changes', 'publish', inOne.undoWorkspace as string, '--yes')
    expect(goes.code, goes.err).toBe(0)
    const key = inOne.drafts[0]?.key as string
    expect(await served((h) => stateOf(h, key))).toBe('Draft')
  }, 120_000)
})

describe('crombolo revert with --profile', () => {
  const cleanup: Array<() => Promise<void> | void> = []
  afterEach(async () => {
    while (cleanup.length > 0) await cleanup.pop()?.()
  })

  test('the same rule and the same refusal', async () => {
    aboutMain('1123')
    const site = await treeSite({
      config: {
        cliTokens: true,
        workspaces: true,
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
          access: 'all',
        },
      },
    })
    const listening = Bun.serve({ port: 0, fetch: (request) => site.h.server.fetch(request) })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'change-undo-hosted-'))
    cleanup.push(async () => {
      await listening.stop(true)
      await site.close()
      rmSync(dir, { recursive: true, force: true })
    })
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    const as = async (who: Harness) => {
      const made = await who.post(`${PLUGIN}/cli-tokens`, { name: 'undo' })
      expect(made.status, await made.clone().text()).toBeLessThan(300)
      const { token } = (await made.json()) as { token: string }
      return (...args: string[]): Promise<Run> =>
        commandBesideLive([...args, '--profile', 'prod'], {
          cwd: dir,
          env: {
            ...process.env,
            CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
            CROMBOLO_TOKEN: token,
          },
        })
    }
    const groups = new UserGroupRepository(site.h.server.db)
    for (const alias of ['writer', 'editor']) {
      const group = await groups.byAlias(alias)
      if (group)
        await groups.save({
          ...group,
          permissions: [...new Set([...group.permissions, CliTokenPermissions.Create])],
        })
    }
    const home = await createPage(site, 'Home')
    await treeOps(site).publish(home)
    const was = await titleOf(site.h, home)
    const change = await published(site.h, home, 'Spring sale', 'Sale on')
    const writer = await as(await signInAsGroup(site.h, 'writer', WRITER))
    const editor = await as(await signInAsGroup(site.h, 'editor', EDITOR))

    // By its name, and one that is not there, there too (story 1343).
    const named = json<Reverted>(await (await as(site.h))('revert', 'Spring sale', '-o', 'json'))
    expect(named.items).toMatchObject([{ name: 'Home', becomes: 'back' }])
    for (const how of [[], ['--yes']])
      expect((await editor('revert', crypto.randomUUID(), ...how)).code, String(how)).toBe(
        ERROR_KINDS.not_found.exitCode,
      )

    const refused = await writer('revert', change, '--yes')
    expect(refused.code, refused.out).toBe(ERROR_KINDS.auth.exitCode)
    expect(refused.err).toContain('You may not make every change it holds')
    expect(await titleOf(site.h, home)).toBe('Sale on')

    const held = json<Reverted>(
      await editor('revert', change, '--in-workspace', '--yes', '-o', 'json'),
    )
    expect(held).toMatchObject({ reverted: false })
    expect(await titleOf(site.h, home)).toBe('Sale on')
    const goes = await editor('changes', 'publish', held.undoWorkspace as string, '--yes')
    expect(goes.code, goes.err).toBe(0)
    expect(await titleOf(site.h, home)).toBe(was)

    const admin = await as(site.h)
    await dutchUndone(admin, await addsDutch(site.h))
    expect(await isoCodes(site.h)).not.toContain('nl-NL')

    const limited = await as(await signInNoDelete(site.h))
    const offers = await published(site.h, home, 'Offers', 'Offers on', {
      draft: 'Half',
      makes: 'Offers',
    })
    const asked = json<Reverted>(await limited('revert', offers, '--in-workspace', '-o', 'json'))
    expect(asked.items).toContainEqual(
      expect.objectContaining({ name: 'Offers', becomes: 'unpublished' }),
    )
    expect(asked.notBack).toEqual([{ name: 'Home', what: 'draft' }])
    const inOne = json<Reverted>(
      await limited('revert', offers, '--in-workspace', '--yes', '-o', 'json'),
    )
    expect(inOne).toMatchObject({ reverted: false, notBack: asked.notBack })
    expect(inOne.drafts.map((d) => d.name)).toEqual(['Offers'])
    const said = await limited('changes', 'publish', inOne.undoWorkspace as string, '--yes')
    expect(said.code, said.err).toBe(0)
    expect(await stateOf(site.h, inOne.drafts[0]?.key as string)).toBe('Draft')

    const gone = await editor('revert', change, '--to-workspace', 'Again', '--yes')
    expect(gone.code).toBe(ERROR_KINDS.usage.exitCode)
  }, 120_000)
})
