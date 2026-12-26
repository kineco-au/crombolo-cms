/**
 * Story 852: `crombolo seo show`, `set` and `unset` on a hosted site: the same answers, refusals
 * and exit codes as in a site's own folder; who may, a CI job included, and whom the audit log
 * names; what goes into a workspace, and what is saved at once; a locked site, and an old one.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CliTokenPermissions, RemotePermissions } from '@crombolo/core'
import {
  AuditLog,
  RemoteTrustRepository,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { GITHUB_ISSUER, REMOTE_API_PATH, readSeoSettings } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandBeside } from './support/command.ts'
import { createPage, treeSite, writeTreeSchema, writeTreeSite } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signInAsGroup } from './support/harness.ts'
import { type LocalSite, localSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(180_000)

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const SITE = 'Riverside'

type Run = { code: number; out: string; err: string }

/** The command line without a profile's settings of its own. */
const beside = (dir: string, args: string[], env: Record<string, string | undefined>) =>
  commandBeside(args, { cwd: dir, env: { ...process.env, ...env } })

const REVIEW = `import { workflow } from '@crombolo/crombolo/schema'

export const settings = workflow({
  name: 'Settings review',
  appliesTo: { kinds: ['settings'] },
  stages: [{ alias: 'review', approvers: ['editor'] }],
})
`

async function hosted(
  config: Record<string, unknown> = {},
  access = 'content',
  files: Record<string, string> = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = writeFiles(writeTreeSite(), files)
  const site = await treeSite({
    root,
    config: {
      siteDir: root,
      workspaces: true,
      cliTokens: true,
      siteName: SITE,
      seo: { titleSuffix: ' | Configured' },
      remote: {
        enabled: true,
        access,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
      ...config,
    } as never,
  })
  const listening = Bun.serve({ port: 0, fetch: (request) => site.h.server.fetch(request) })
  const dir = mkdtempSync(join(process.cwd(), 'output', 'seo-hosted-'))
  writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
  cleanup.push(async () => {
    await listening.stop(true)
    await site.close()
    rmSync(root, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  })
  const { db } = site.h.server
  const tokenFor = async (h: Harness) => {
    const made = await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'seo' })
    expect(made.status, await made.clone().text()).toBeLessThan(300)
    return ((await made.json()) as { token: string }).token
  }
  const token = await tokenFor(site.h)
  const runAs = (as: string, ...args: string[]): Promise<Run> =>
    beside(dir, [...args, '--profile', 'prod'], {
      CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
      CROMBOLO_TOKEN: as,
    })
  const run = (...args: string[]) => runAs(token, ...args)
  const ok = async (...args: string[]) => {
    const done = await run(...args)
    expect(done.code, `${args.join(' ')}: ${done.out}${done.err}`).toBe(0)
    return done
  }
  const refused = async (args: string[], kind: keyof typeof ERROR_KINDS, ...says: string[]) => {
    const done = await run(...args)
    expect(done.code, `${args.join(' ')}: ${done.out}${done.err}`).toBe(ERROR_KINDS[kind].exitCode)
    for (const words of says) expect(done.err).toContain(words)
    return done
  }
  const main = async () =>
    (await readSeoSettings(db, { siteName: SITE, seo: {} } as never)).overrides
  const saves = async () =>
    (await new AuditLog(db).page({}, { limit: 100 })).items.filter(
      (entry) => entry.entityType === 'SeoSettings',
    )
  const workspaces = async () =>
    (await new WorkspaceRepository(db).all())
      .filter((w) => w.state === 'open')
      .map((w) => w.name)
      .sort()
  return { site, db, dir, run, runAs, ok, refused, main, saves, workspaces, tokenFor, token }
}

/** What each sequence of commands says, whichever site it is run on. */
const plain = (run: Run) => ({
  code: run.code,
  out: run.out
    .replace(/^.* › (production|local) /m, 'here › ')
    .replace(/"where": ".* › (production|local) /, '"where": "here › ')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<key>'),
  err: run.err.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<key>'),
})

const missing = randomUUID()
const COMMANDS = (robots: string): string[][] => [
  ['seo', 'show'],
  ['seo', 'show', '-o', 'json'],
  ['seo', 'set', 'site-name', 'Harbour'],
  ['seo', 'set', 'titleSuffix', ' | Saved', '-o', 'json'],
  ['seo', 'set', 'INDEXABLE', 'off'],
  ['seo', 'set', 'sitemap', 'no', '-o', 'json'],
  ['seo', 'set', 'notFoundPage', '/Home/Missing'],
  ['seo', 'set', 'holding-page', '/Home', '-o', 'json'],
  ['seo', 'set', 'defaultImage', '/Logos'],
  ['seo', 'show'],
  ['seo', 'set', 'defaultImage', '/images/elsewhere.png'],
  ['seo', 'set', 'robotsTxt', '--file', robots],
  ['seo', 'show', '-o', 'json'],
  ['seo', 'unset', 'titleSuffix'],
  ['seo', 'unset', 'titleSuffix'],
  ['seo', 'unset', 'titleSuffix', '-o', 'json'],
  // Refused.
  ['seo', 'set', 'indexable', 'maybe'],
  ['seo', 'set', 'favicon', 'x.ico'],
  ['seo', 'set', 'siteName'],
  ['seo', 'set', 'siteName', 'x', '--file', robots],
  ['seo', 'set', 'notFoundPage', '/Nowhere'],
  ['seo', 'set', 'notFoundPage', '/Nowhere', '-o', 'json'],
  ['seo', 'set', 'notFoundPage', missing],
  ['seo', 'set', 'defaultImage', 'Nowhere.png'],
  ['seo', 'set', 'siteName', 'x', '--reason', 'launch'],
  ['seo', 'set', 'siteName', 'x', '--workspace', missing],
  ['seo', 'set', 'siteName', '', '--workspace', ' '],
  // In a workspace, opened if there is none.
  ['seo', 'set', 'notFoundPage', '/Nowhere', '--workspace', 'Rebrand'],
  ['seo', 'set', 'siteName', 'Quay', '--workspace', 'Rebrand'],
  ['seo', 'set', 'titleSuffix', ' | Quay', '--workspace', 'rebrand', '-o', 'json'],
  ['seo', 'unset', 'siteName', '--workspace', 'Rebrand'],
  ['seo', 'unset', 'siteName', '--workspace', 'Rebrand'],
  ['seo', 'set', 'siteName', 'Pier', '--workspace', 'main'],
  // The site's own is saved at once, whatever workspace is named.
  ['seo', 'set', 'sitemap', 'on', '--workspace', 'Never opened'],
  ['seo', 'show', '-o', 'json'],
]

describe(`crombolo seo on a hosted site (${dialectUnderTest})`, () => {
  test('answers and refuses as it does in a site’s own folder', async () => {
    const { site, run, workspaces, saves } = await hosted()
    const home = await createPage(site, 'Home')
    await createPage(site, 'Missing', home)
    const files = mkdtempSync(join(process.cwd(), 'output', 'seo-robots-'))
    cleanup.push(() => rmSync(files, { recursive: true, force: true }))
    const robots = join(files, 'robots.txt')
    writeFileSync(robots, 'User-agent: *\nDisallow: /drafts\n')

    const here: LocalSite = localSite('seo-beside')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    writeTreeSchema(here.dir)
    writeFileSync(
      join(here.dir, 'crombolo.config.ts'),
      `export default { workspaces: true, siteName: '${SITE}', seo: { titleSuffix: ' | Configured' } }\n`,
    )
    const folder = (...args: string[]) => beside(here.dir, args, here.env())
    const made = async (...args: string[]) => {
      const done = await folder(...args)
      expect(done.code, `${args.join(' ')}: ${done.err}`).toBe(0)
    }
    await made('types', 'sync')
    await made('content', 'new', '/Home', '--type', 'contentPage')
    await made('content', 'new', '/Home/Missing', '--type', 'contentPage')
    await made('media', 'folder', 'new', '/Logos')
    expect((await run('media', 'folder', 'new', '/Logos')).code).toBe(0)

    const alike = async (commands: string[][]) => {
      for (const args of commands) {
        const [there, own] = [await run(...args), await folder(...args)]
        expect(plain(there), args.join(' ')).toEqual(plain(own))
        if (there.code === 0) expect(there.out).toContain('prod › production ')
      }
    }
    await alike(COMMANDS(robots))
    expect(await workspaces()).toEqual(['Rebrand'])
    expect((await saves())[0]).toMatchObject({ entityKey: 'sitemap', source: 'request' })

    // What a scheduled workspace changes is held in Main, and the workspace takes no more.
    await alike([['seo', 'set', 'titleSuffix', ' | Autumn', '--workspace', 'Autumn']])
    const at = ['workspace', 'publish', 'Autumn', '--at', '2098-01-04T09:00:00Z']
    const published = await run(...at)
    expect(published.code, published.err).toBe(0)
    await made(...at)
    await alike([
      ['seo', 'set', 'siteName', 'Late', '--workspace', 'Autumn'],
      ['seo', 'set', 'titleSuffix', ' | Now'],
      ['seo', 'set', 'titleSuffix', ' | Now', '-o', 'json'],
      ['seo', 'set', 'titleSuffix', ' | Now', '--accept', 'scheduled'],
    ])
  })

  test('a change says where it was made, and names the person in the audit log there', async () => {
    const { ok, saves, main, site } = await hosted()
    const said = await ok('seo', 'set', 'siteName', 'Harbour', '--env', 'production')
    expect(said.out).toContain('prod › production (main)')
    expect((await main()).siteName).toBe('Harbour')
    const [entry] = await saves()
    expect(entry).toMatchObject({
      category: 'settings',
      action: 'Save',
      entityKey: 'siteName',
      source: 'request',
    })
    expect(entry?.userKey).toBeTruthy()
    // The server it was made on uses it at once.
    const shown = await site.h.json<{ effective: { siteName: string } }>(
      `${BACKOFFICE}/crombolo/api/seo/settings`,
    )
    expect(shown.effective.siteName).toBe('Harbour')
    // Nothing to remove is nothing to record.
    await ok('seo', 'unset', 'titleSuffix')
    expect(await saves()).toHaveLength(1)
    // A page by its key there, named by its path in the answer.
    const home = await createPage(site, 'Home')
    expect((await ok('seo', 'set', 'notFoundPage', home)).out).toContain(`/Home (${home})`)
    // The answer to show names the site too.
    expect((await ok('seo', 'show', '-o', 'json')).out).toContain('"where": "prod › production')
  })

  test('needs Settings there, of a person or a CI job’s group', async () => {
    const { site, db, runAs, tokenFor, saves, main } = await hosted()
    const kit = await signInAsGroup(site.h, 'writer', 'kit@example.com')
    const groups = new UserGroupRepository(db)
    const copied = await groups.byAlias('writer')
    if (!copied) throw new Error('There is no writer group.')
    await groups.save({
      ...copied,
      permissions: [...copied.permissions, CliTokenPermissions.Create],
    })
    const writer = await tokenFor(kit)
    for (const args of [
      ['seo', 'show'],
      ['seo', 'set', 'siteName', 'Kit'],
      ['seo', 'unset', 'siteName'],
    ]) {
      const refused = await runAs(writer, ...args)
      expect(refused.code, args.join(' ') + refused.err).toBe(ERROR_KINDS.refused.exitCode)
      expect(refused.err).toContain(
        `\`crombolo ${args[0]} ${args[1]}\` needs the Settings section, which your groups don't give you.`,
      )
    }

    const key = randomUUID()
    await groups.save({
      ...copied,
      key,
      alias: 'deploys',
      name: 'Deploys',
      sections: ['settings'],
    } as never)
    const rules = new RemoteTrustRepository(db)
    const ci = async (name: string, of: string[]) => {
      const rule = await rules.create(
        {
          name,
          issuer: GITHUB_ISSUER,
          repository: 'acme/site',
          refKind: 'branch',
          refValue: name,
          permissions: [RemotePermissions.Pull],
          groups: of,
        },
        null,
      )
      const issued = await rules.issue(
        rule,
        { issuer: GITHUB_ISSUER, jti: randomUUID(), claims: { repository: 'acme/site' } },
        600,
      )
      return issued?.token as string
    }
    const none = await runAs(await ci('none', []), 'seo', 'set', 'siteName', 'CI')
    expect(none.code).toBe(ERROR_KINDS.refused.exitCode)
    const deploys = await ci('main', [key])
    const saved = await runAs(deploys, 'seo', 'set', 'siteName', 'CI')
    expect(saved.code, saved.err).toBe(0)
    expect((await main()).siteName).toBe('CI')
    expect((await saves())[0]).toMatchObject({ entityKey: 'siteName', userName: 'CI: main' })
    // It sees no pages, so what is there instead is not named to it; nor does it open a workspace.
    await createPage(site, 'Secret')
    const nowhere = await runAs(deploys, 'seo', 'set', 'notFoundPage', '/Nowhere')
    expect(nowhere.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(nowhere.err).not.toContain('Secret')
    const opening = await runAs(deploys, 'seo', 'set', 'siteName', 'x', '--workspace', 'New')
    expect(opening.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(opening.err).toContain('Workspaces are for people who look after content.')
  })

  test('where Main takes changes only from a workspace, what travels goes into one', async () => {
    const { ok, refused, main, workspaces, saves } = await hosted({ mainWorkspaceOnly: true })
    await refused(
      ['seo', 'set', 'siteName', 'Harbour'],
      'refused',
      'Main takes changes only from a workspace',
      'Add --workspace <name>',
      'Nothing was changed.',
    )
    expect(await main()).toEqual({})
    const held = await ok('seo', 'set', 'siteName', 'Harbour', '--workspace', 'Rename')
    expect(held.out).toContain('prod › production › workspace Rename')
    expect(held.out).toContain('siteName      "Harbour"')
    expect(held.err).toContain('In the workspace "Rename"')
    expect(await workspaces()).toEqual(['Rename'])
    expect((await saves())[0]).toMatchObject({
      entityKey: 'siteName',
      detail: expect.stringContaining('Rename'),
    })
    expect(await main()).toEqual({})
    // The site's own is saved at once.
    expect((await ok('seo', 'set', 'indexable', 'off')).out).toContain('(main)')
    await ok('seo', 'set', 'robotsTxt', 'User-agent: *')
    expect(await main()).toEqual({ indexable: false, robotsTxt: 'User-agent: *' })
  })

  test('a workflow covering settings refuses it in Main, unless an administrator gives a reason', async () => {
    const { db, ok, refused, main } = await hosted({}, 'content', {
      'components/workflows/settings.ts': REVIEW,
    })
    await refused(['seo', 'set', 'siteName', 'x'], 'refused', 'Settings review covers "SEO"')
    await refused(
      ['seo', 'set', 'siteName', 'x', '--without-approval'],
      'refused',
      'cannot be skipped',
    )
    expect(await main()).toEqual({})
    await ok('seo', 'set', 'siteName', 'Ny café', '--without-approval', '--reason', 'Åbning i dag')
    expect((await main()).siteName).toBe('Ny café')
    const [entry] = (await new AuditLog(db).page({}, { limit: 100 })).items.filter(
      (e) => e.action === 'Without approval',
    )
    expect(entry?.detail).toContain('Åbning i dag')
    await ok('seo', 'set', 'sitemap', 'off')
  })

  test('a site whose content is locked refuses what travels, and takes the rest', async () => {
    const { ok, refused, main } = await hosted({
      contentEditing: 'locked',
      contentEditedAt: 'https://edit.example.test/crombolo',
    })
    for (const args of [
      ['seo', 'set', 'siteName', 'Harbour'],
      ['seo', 'set', 'siteName', 'Harbour', '--workspace', 'Rename'],
      ['seo', 'unset', 'siteName'],
    ])
      await refused(args, 'refused', 'edited at https://edit.example.test/crombolo')
    await ok('seo', 'set', 'indexable', 'off')
    expect(await main()).toEqual({ indexable: false })
  })

  test('a site that takes only pulls shows them and refuses a change', async () => {
    const { ok, refused, main } = await hosted({}, 'read')
    await ok('seo', 'show')
    await refused(['seo', 'set', 'indexable', 'off'], 'refused', 'its search settings')
    expect(await main()).toEqual({})
  })

  test('a site too old says it needs a newer crombolo, and nothing is sent to it', async () => {
    const asked: string[] = []
    const old: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: (request): Response => {
        const { pathname } = new URL(request.url)
        asked.push(pathname)
        return pathname === '/.well-known/crombolo-remote'
          ? Response.json({
              protocol: 'crombolo-remote',
              versions: ['1'],
              name: 'Old site',
              api: `http://localhost:${old.port}${REMOTE_API_PATH}`,
              auth: {},
              capabilities: ['synonyms', 'webhooks', 'workspaces'],
              environments: [{ id: 'production', name: 'production', protected: false }],
            })
          : new Response('Not Found', { status: 404 })
      },
    })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'seo-old-'))
    cleanup.push(() => {
      old.stop(true)
      rmSync(dir, { recursive: true, force: true })
    })
    writeFileSync(join(dir, 'profiles'), `[old]\nurl = "http://localhost:${old.port}"\n`)
    for (const args of [
      ['seo', 'show'],
      ['seo', 'set', 'siteName', 'x', '--workspace', 'Rename'],
      ['seo', 'unset', 'siteName'],
    ]) {
      const run = await beside(dir, [...args, '--profile', 'old'], {
        CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
        CROMBOLO_TOKEN: 'crombolo_pat_unused',
      })
      expect(run.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(run.err).toContain('This site needs a newer crombolo for its search settings.')
    }
    expect(new Set(asked)).toEqual(new Set(['/.well-known/crombolo-remote']))
  })

  test('the route takes one value, as text or null', async () => {
    const { site, token } = await hosted()
    const put = (field: string, body: unknown) =>
      site.h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/seo-settings/${field}`, {
          method: 'PUT',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      )
    for (const [field, body] of [
      ['siteName', {}],
      ['siteName', { value: 3 }],
      ['favicon', { value: 'x' }],
    ] as const) {
      const answer = await put(field, body)
      expect(answer.status).toBe(400)
      expect(answer.headers.get('content-type')).toContain('application/problem+json')
      expect(((await answer.json()) as { code: string }).code).toBe('usage')
    }
  })
})
