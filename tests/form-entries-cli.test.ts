/**
 * Story 243: form entries from the command line, in a site folder, as the person signed in:
 * the forms counted, a form's entries listed and written as CSV, and entries deleted by
 * what a field holds across every form, a dry run first; and approved or rejected by id
 * (story 542).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AuditLog, FormEntryRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { ADMIN } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
const KEY = '9c4a7d1e-2243-4b2a-9f31-6d8e2c5a7b40'
const CONTACT = `import { form } from '@crombolo/crombolo/schema'

export const contactUs = form({
  key: '${KEY}',
  name: 'Contact us',
  pages: [
    {
      caption: 'Your details',
      groups: [{ fields: [{ alias: 'email', type: 'email', caption: 'Email address' }] }],
    },
  ],
})
`

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}

describe('form entries in a site folder (story 243)', () => {
  let here: LocalSite
  const run = (...args: string[]) => cli(here, args, { CROMBOLO_CLI_ACCESS: 'sign-in' })

  beforeAll(async () => {
    here = localSite('form-entries-cli')
    writeFiles(here.dir, { 'components/forms/contactUs.form.ts': CONTACT })
    const synced = cli(here, ['types', 'sync'])
    expect(synced.code, synced.err).toBe(0)
    await withSiteDb(here, async (db) => {
      const entries = new FormEntryRepository(db)
      for (const email of ['jo@example.com', 'sam@example.com', 'Jo@Example.com '])
        await entries.create({
          formKey: KEY,
          formAlias: 'contactUs',
          culture: null,
          pageKey: null,
          ipHash: null,
          userAgent: null,
          values: [{ fieldAlias: 'email', values: [email] }],
        })
    })
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('counted, listed, written as CSV, and deleted by what a field holds', async () => {
    const listed = json<{ items: Array<{ alias: string; entries: number | null }> }>(
      cli(here, ['forms', 'list', '-o', 'json']),
    )
    expect(listed.items).toEqual([expect.objectContaining({ alias: 'contactUs', entries: 3 })])

    // Personal data: nobody signed in reads it.
    const nobody = run('forms', 'entries', 'contactUs')
    expect(nobody.code).toBe(ERROR_KINDS.auth.exitCode)
    await keepSignIn(here, await sessionFor(here, ADMIN.username))

    const entries = json<{ total: number }>(run('forms', 'entries', 'contactUs', '-o', 'json'))
    expect(entries.total).toBe(3)
    const file = join(here.dir, 'contact.csv')
    expect(run('forms', 'entries', 'contactUs', '--csv', file).code).toBe(0)
    expect(readFileSync(file, 'utf8').split('\r\n')).toHaveLength(4)

    const dry = json<{ dryRun: boolean; deleted: unknown[] }>(
      run(
        'forms',
        'entries',
        'delete',
        '--all-forms',
        '--where',
        'email=jo@example.com',
        '--dry-run',
        '-o',
        'json',
      ),
    )
    expect(dry).toMatchObject({ dryRun: true })
    expect(dry.deleted).toHaveLength(2)
    // Without a terminal, it asks for --yes rather than deleting.
    const asked = run('forms', 'entries', 'delete', 'contactUs', '--where', 'email=jo@example.com')
    expect(asked.code).toBe(ERROR_KINDS.confirmation_required.exitCode)
    const done = json<{ deleted: unknown[] }>(
      run(
        'forms',
        'entries',
        'delete',
        'contactUs',
        '--where',
        'email=jo@example.com',
        '--yes',
        '-o',
        'json',
      ),
    )
    expect(done.deleted).toHaveLength(2)
    expect(json<{ total: number }>(run('forms', 'entries', 'contactUs', '-o', 'json')).total).toBe(
      1,
    )
    const usage = run('forms', 'entries', 'delete', 'contactUs')
    expect(usage.code).toBe(ERROR_KINDS.usage.exitCode)
  }, 120_000)

  test('approved and rejected by id, each audited, and an id that names nothing refused', async () => {
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
    const ids = await withSiteDb(here, async (db) => {
      const entries = new FormEntryRepository(db)
      const made = []
      for (const email of ['ana@example.com', 'bo@example.com'])
        made.push(
          await entries.create({
            formKey: KEY,
            formAlias: 'contactUs',
            culture: null,
            pageKey: null,
            ipHash: null,
            userAgent: null,
            values: [{ fieldAlias: 'email', values: [email] }],
          }),
        )
      return made.map((entry) => entry.id)
    })
    const [first, second] = ids as [string, string]
    const gone = '11111111-1111-4111-8111-111111111111'

    const approved = json<{ decided: unknown[]; missing: string[] }>(
      run('forms', 'entries', 'approve', '--id', first, '--id', gone, '-o', 'json'),
    )
    expect(approved).toMatchObject({
      decided: [{ id: first, state: 'approved' }],
      missing: [gone],
    })
    const rejected = json<{ decided: unknown[] }>(
      run('forms', 'entries', 'reject', '--id', second, '-o', 'json'),
    )
    expect(rejected.decided).toEqual([{ id: second, state: 'rejected' }])

    const nothing = run('forms', 'entries', 'reject', '--id', gone)
    expect(nothing.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(run('forms', 'entries', 'approve').code).toBe(ERROR_KINDS.usage.exitCode)

    await withSiteDb(here, async (db) => {
      const entries = new FormEntryRepository(db)
      expect((await entries.byId(first))?.state).toBe('approved')
      expect((await entries.byId(second))?.state).toBe('rejected')
      const log = new AuditLog(db)
      const actions = async (key: string) =>
        (await log.query({ entityKey: key }, { skip: 0, take: 10 })).items.map((e) => e.action)
      expect(await actions(first)).toEqual(['Approved form entry'])
      expect(await actions(second)).toEqual(['Rejected form entry'])
    })
  }, 120_000)

  test('the inbox narrowed to a form’s entries, and what is done (story 632)', async () => {
    type Listed = { total: number; items: Array<{ kind: string; key: string; state: string }> }
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
    const inbox = (...args: string[]) => json<Listed>(run('inbox', ...args, '-o', 'json'))

    const all = inbox('--form', 'contactUs', '--show', 'everything')
    expect(all.total).toBeGreaterThan(0)
    expect(all.items.every((item) => item.kind === 'entry')).toBe(true)
    expect(inbox('--kind', 'entry', '--show', 'everything').total).toBe(all.total)
    expect(inbox('--kind', 'comment', '--show', 'everything').total).toBe(0)
    const done = inbox('--show', 'done')
    expect(done.items.map((item) => item.state).sort()).toEqual(['approved', 'rejected'])
    const text = run('inbox', '--show', 'done').out
    expect(text).toContain('Contact us  a form entry')
    expect(text).toContain('ana@example.com')
    expect(text).toContain('(approved)')
    expect(run('inbox', '--show', 'done', '--kind', 'comment').out).toContain('Nothing to show.')

    for (const [args, kind] of [
      [['--form', 'nothing'], 'not_found'],
      [['--form', 'contactUs', '--kind', 'comment'], 'usage'],
      [['--show', 'mine'], 'usage'],
      [['--kind', 'page'], 'usage'],
    ] as const)
      expect(run('inbox', ...args).code, args.join(' ')).toBe(ERROR_KINDS[kind].exitCode)
  }, 120_000)

  test('a site from before the filters says it needs upgrading (story 632)', async () => {
    const old: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: (request): Response =>
        new URL(request.url).pathname === '/.well-known/crombolo-remote'
          ? Response.json({
              protocol: 'crombolo-remote',
              versions: ['1'],
              name: 'Old site',
              api: `http://localhost:${old.port}${REMOTE_API_PATH}`,
              auth: {},
              capabilities: ['inbox', 'form-entries'],
              environments: [{ id: 'production', name: 'production', protected: false }],
            })
          : new Response('Not Found', { status: 404 }),
    })
    try {
      const profiles = join(here.dir, 'old-profiles')
      writeFileSync(profiles, `[old]\nurl = "http://localhost:${old.port}"\n`)
      const proc = Bun.spawn(['bun', BIN, 'inbox', '--show', 'done', '--profile', 'old'], {
        cwd: here.dir,
        stdin: 'ignore',
        stdout: 'ignore',
        stderr: 'pipe',
        env: {
          ...(process.env as Record<string, string>),
          CROMBOLO_PROFILES_FILE: profiles,
          CROMBOLO_TOKEN: 'crombolo_pat_unused',
        },
      })
      const [err, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited])
      expect(code).toBe(ERROR_KINDS.refused.exitCode)
      expect(err).toContain('This site needs a newer crombolo to narrow its inbox')
    } finally {
      old.stop(true)
    }
  }, 60_000)
})
